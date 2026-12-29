'use strict';
const express = require('express');
const { publicConfig } = require('../lib/settings');
const { buildContent, resolveWarranty } = require('../lib/content');
const { PRODUCT_SELECT, SOLD_COUNT_SQL, serializeProduct, nextTicketCode } = require('../lib/pricing');
const { DEAL_SELECT, serializePublicDeal, activeDealForProduct, dealCheckoutInfo } = require('../lib/deals');
const { pageParams, pageMeta, escapeLike, nowIso, cleanStr, HttpError, wrap } = require('../lib/util');
const { limiters } = require('../lib/limits');
const { audit } = require('../lib/audit');

const SORTS = {
  default: 'p.is_pinned DESC, p.sort_order ASC, p.id ASC',
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'CAST(p.price_cents * (100 - p.discount_percent) AS INTEGER) ASC, p.id ASC',
  price_desc: 'CAST(p.price_cents * (100 - p.discount_percent) AS INTEGER) DESC, p.id ASC',
  discount: 'p.discount_percent DESC, p.id ASC',
  // Computed inline: the id query below selects only p.id, so the PRODUCT_SELECT alias `sold_count` is not in scope.
  popular: SOLD_COUNT_SQL + ' DESC, p.is_pinned DESC, p.sort_order ASC, p.id ASC',
  name: 'LOWER(p.name) ASC'
};

async function listProductIds(db, { where, params, sort, limit, offset }) {
  const order = SORTS[sort] || SORTS.default;
  const rows = await db.prepare('SELECT p.id FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN subcategories s ON s.id = p.subcategory_id ' + where + ' ORDER BY ' + order + ' LIMIT ? OFFSET ?').all(...params, limit, offset);
  return rows.map((r) => r.id);
}

async function hydrateProducts(db, ids) {
  if (!ids.length) return [];
  const rows = await db.prepare(PRODUCT_SELECT + ' WHERE p.id IN (' + ids.map(() => '?').join(',') + ')').all(...ids);
  const map = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => map.get(id)).filter(Boolean).map((r) => serializeProduct(r));
}

async function auctionRows(db) {
  const rows = await db.prepare(`
    SELECT a.*, (SELECT COUNT(*) FROM bids b WHERE b.auction_id = a.id) AS bid_count,
           (SELECT COALESCE(MAX(b.amount_cents), a.starting_cents) FROM bids b WHERE b.auction_id = a.id) AS top_bid_cents
    FROM auctions a ORDER BY CASE WHEN a.status = 'ACTIVE' THEN 0 ELSE 1 END, a.ends_at ASC
  `).all();
  const now = Date.now();
  return rows.map((a) => {
    const top = a.bid_count ? Math.max(a.current_cents, a.top_bid_cents) : a.starting_cents;
    const ended = a.status !== 'ACTIVE' || new Date(a.ends_at).getTime() <= now;
    return {
      id: a.id, code: a.code, title: a.title, category: a.category, description: a.description, emoji: a.emoji,
      starting_cents: a.starting_cents, current_cents: Math.max(a.current_cents, top), min_increment_cents: a.min_increment_cents,
      next_bid_cents: Math.max(a.current_cents, top) + a.min_increment_cents, ends_at: a.ends_at,
      status: ended ? 'ENDED' : 'ACTIVE', bid_count: a.bid_count
    };
  });
}

function makePublicRouter({ db, settings }) {
  const router = express.Router();
  const settingsApi = settings || { get: async () => '', all: async () => ({}) };

  router.get('/config', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await publicConfig(db));
  }));

  router.get('/wallets', wrap(async (req, res) => {
    const globalMin = parseInt(await settingsApi.get('min_deposit_cents'), 10) || 100;
    const rows = await db.prepare('SELECT network, label, address, min_amount_cents, warning FROM crypto_wallets WHERE active = 1 ORDER BY sort_order ASC, id ASC').all();
    const wallets = rows.map((w) => ({ network: w.network, label: w.label, address: w.address, warning: w.warning, min_amount_cents: Math.max(100, w.min_amount_cents || 100, globalMin) }));
    res.json({ wallets, global_min_cents: globalMin });
  }));

  router.get('/categories', wrap(async (req, res) => {
    const cats = await db.prepare(`
      SELECT c.id, c.name, c.slug,
        (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1 AND p.is_special_only = 0) AS product_count
      FROM categories c ORDER BY c.sort_order ASC, c.name ASC
    `).all();
    const subs = await db.prepare(`
      SELECT s.id, s.category_id, s.name, s.slug,
        (SELECT COUNT(*) FROM products p WHERE p.subcategory_id = s.id AND p.is_active = 1 AND p.is_special_only = 0) AS product_count
      FROM subcategories s ORDER BY s.sort_order ASC, s.name ASC
    `).all();
    res.json({ categories: cats.filter((c) => c.product_count > 0).map((c) => ({ id: c.id, name: c.name, slug: c.slug, product_count: c.product_count, subcategories: subs.filter((s) => s.category_id === c.id && s.product_count > 0).map((s) => ({ id: s.id, name: s.name, slug: s.slug, product_count: s.product_count })) })) });
  }));

  router.get('/products', wrap(async (req, res) => {
    const q = req.query || {};
    const { page, limit, offset } = pageParams(q, 9, 48);
    const where = ['p.is_active = 1', 'p.is_special_only = 0'];
    const params = [];
    const search = cleanStr(q.search, 100);
    if (search) {
      const like = '%' + escapeLike(search) + '%';
      where.push("(p.name ILIKE ? ESCAPE '\\' OR p.short_desc ILIKE ? ESCAPE '\\' OR c.name ILIKE ? ESCAPE '\\' OR s.name ILIKE ? ESCAPE '\\')");
      params.push(like, like, like, like);
    }
    if (q.category && q.category !== 'all') {
      const cat = String(q.category);
      if (/^\d+$/.test(cat)) { where.push('p.category_id = ?'); params.push(Number(cat)); }
      else { where.push('c.slug = ?'); params.push(cat); }
    }
    if (q.subcategory && q.subcategory !== 'all') {
      const sub = String(q.subcategory);
      if (/^\d+$/.test(sub)) { where.push('p.subcategory_id = ?'); params.push(Number(sub)); }
      else { where.push('s.slug = ?'); params.push(sub); }
    }
    if (q.featured === '1') where.push('p.is_featured = 1');
    if (q.on_sale === '1') where.push('p.discount_percent > 0');
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = (await db.prepare('SELECT COUNT(*) AS c FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN subcategories s ON s.id = p.subcategory_id ' + whereSql).get(...params)).c;
    const ids = await listProductIds(db, { where: whereSql, params, sort: String(q.sort || 'default'), limit, offset });
    const products = await hydrateProducts(db, ids);
    res.json({ products, pagination: pageMeta(total, page, limit), filters: { search, category: String(q.category || 'all'), subcategory: String(q.subcategory || 'all'), sort: String(q.sort || 'default') } });
  }));

  router.get('/products/:slug', wrap(async (req, res) => {
    const row = await db.prepare(PRODUCT_SELECT + ' WHERE p.slug = ? AND p.is_active = 1').get(String(req.params.slug));
    if (!row) throw new HttpError(404, 'Product not found.');
    let activeDeal = null;
    if (row.is_special_only) {
      activeDeal = await activeDealForProduct(db, row.id);
      if (!activeDeal || activeDeal.deal_price_cents <= 0 || activeDeal.deal_price_cents > row.price_cents) {
        throw new HttpError(404, 'This special deal is no longer available.');
      }
    }
    const product = serializeProduct(row);
    product.full_desc = row.full_desc;
    product.desc_is_code = !!row.desc_is_code;
    if (activeDeal) product.special_deal = dealCheckoutInfo(row, activeDeal);
    const allSettings = await settingsApi.all();
    product.warranty_info = resolveWarranty({ product: row, content: buildContent(allSettings), settings: allSettings, productName: row.name });
    const relRows = await db.prepare(PRODUCT_SELECT + " WHERE p.is_active = 1 AND p.is_special_only = 0 AND p.id != ? AND (p.category_id = ? OR p.subcategory_id = ?) ORDER BY p.is_pinned DESC, p.sort_order ASC LIMIT 3").all(row.id, row.category_id, row.category_id);
    res.json({ product, related: relRows.map((r) => serializeProduct(r)) });
  }));

  router.get('/deals', wrap(async (req, res) => {
    const rows = await db.prepare(DEAL_SELECT + ' WHERE d.active = 1 AND p.is_active = 1 AND d.deal_price_cents > 0 AND d.deal_price_cents <= p.price_cents ORDER BY d.is_featured DESC, d.sort_order ASC, d.id ASC LIMIT 48').all();
    res.json({ products: rows.map(serializePublicDeal) });
  }));

  router.get('/auctions', wrap(async (req, res) => {
    res.json({ auctions: await auctionRows(db) });
  }));

  router.get('/blog', wrap(async (req, res) => {
    const { page, limit, offset } = pageParams(req.query, 6, 30);
    const search = cleanStr((req.query || {}).search, 80);
    const where = ['published = 1'];
    const params = [];
    if (search) { where.push("(title ILIKE ? ESCAPE '\\' OR excerpt ILIKE ? ESCAPE '\\')"); const l = '%' + escapeLike(search) + '%'; params.push(l, l); }
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = (await db.prepare('SELECT COUNT(*) c FROM blog_posts ' + whereSql).get(...params)).c;
    const posts = await db.prepare('SELECT id, slug, title, author, cover_image, excerpt, show_date, published_at, created_at FROM blog_posts ' + whereSql + ' ORDER BY COALESCE(published_at, created_at) DESC, id DESC LIMIT ? OFFSET ?').all(...params, limit, offset);
    res.json({ posts: posts.map((p) => ({ ...p, show_date: !!p.show_date })), pagination: pageMeta(total, page, limit) });
  }));

  router.get('/blog/:slug', wrap(async (req, res) => {
    const p = await db.prepare('SELECT * FROM blog_posts WHERE slug = ? AND published = 1').get(String(req.params.slug));
    if (!p) throw new HttpError(404, 'Article not found.');
    res.json({ post: { ...p, show_date: !!p.show_date, body_is_code: !!p.body_is_code } });
  }));

  router.get('/pages/:key', wrap(async (req, res) => {
    const key = String(req.params.key || '').toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) throw new HttpError(404, 'Page not found.');
    // Only published rows are public. Drafts stay inside the admin Pages Manager.
    const row = await db.prepare("SELECT slug, title, content, is_html, image_url, updated_at FROM pages WHERE slug = ? AND status = 'PUBLISHED'").get(key);
    if (!row) {
      const titles = { about: 'About Us', contact: 'Contact', terms: 'Terms of Service', privacy: 'Privacy Policy' };
      if (!titles[key]) throw new HttpError(404, 'Page not found.');
      const body = await db.prepare('SELECT value FROM settings WHERE key = ?').get('page_' + key);
      return res.json({ key, title: titles[key], body: body ? body.value : '', is_code: false, image_url: '' });
    }
    res.json({ key: row.slug, title: row.title, body: row.content, is_code: !!row.is_html, image_url: row.image_url || '', updated_at: row.updated_at });
  }));

  router.post('/contact', limiters.contact, wrap(async (req, res) => {
    const email = cleanStr((req.body || {}).email, 190).toLowerCase();
    const subject = cleanStr((req.body || {}).subject, 150);
    const message = cleanStr((req.body || {}).message, 3000);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new HttpError(400, 'Please enter a valid email address.');
    if (subject.length < 3) throw new HttpError(400, 'Subject must be at least 3 characters.');
    if (message.length < 5) throw new HttpError(400, 'Message must be at least 5 characters.');
    const now = nowIso();
    const code = await nextTicketCode(db);
    const user = await db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email);
    const ticketId = (await db.prepare('INSERT INTO tickets (ticket_code, user_id, email, type, status, subject, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(code, user ? user.id : null, email, 'GUEST', 'PROCESSING', subject, now, now)).lastInsertRowid;
    await db.prepare('INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, role, body, read_by_admin, read_by_user, created_at) VALUES (?,?,?,?,?,0,1,?)')
      .run(ticketId, user ? user.id : null, user ? 'Registered User' : 'Guest', 'GUEST', message, now);
    await audit(db, req, 'CONTACT_SUBMIT', { target: code, details: { email, subject }, actor: user ? { id: user.id, email } : { id: null, email } });
    const admins = await db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'").all();
    for (const a of admins) {
      await db.prepare("INSERT INTO notifications (user_id, type, title, body, link, is_read, created_at) VALUES (?,?,?,?,?,0,?)")
        .run(a.id, 'SUPPORT', 'New guest ticket ' + code, subject + ' — ' + email, '/admin/support', now);
    }
    res.status(201).json({ ok: true, ticket_code: code, message: 'Message received. Our support team will reply by email. Your reference is ' + code + '.' });
  }));

  return router;
}

module.exports = { makePublicRouter, auctionRows };

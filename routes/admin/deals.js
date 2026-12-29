'use strict';
const express = require('express');
const { audit } = require('../../lib/audit');
const { productPricing } = require('../../lib/pricing');
const { DEAL_SELECT, serializeAdminDeal } = require('../../lib/deals');
const { validateProductPayload, parseKeyInput, insertProduct } = require('../../lib/products');
const { HttpError, nowIso, cleanStr, parseBool, toCents, money } = require('../../lib/util');

function pick(body, camel, snake) {
  if (body[camel] !== undefined) return body[camel];
  if (body[snake] !== undefined) return body[snake];
  return undefined;
}

function cleanMultiline(v, max) {
  return String(v == null ? '' : v).replace(/\0/g, '').replace(/\r\n?/g, '\n').trim().slice(0, max);
}

function parseSortOrder(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < -100000 || n > 100000) throw new HttpError(400, 'Display order must be a whole number between -100000 and 100000.');
  return n;
}

function parseDealPrice(body, product, fallback) {
  const centsRaw = pick(body, 'dealPriceCents', 'deal_price_cents');
  const priceRaw = pick(body, 'dealPrice', 'deal_price');
  if (centsRaw === undefined && priceRaw === undefined) {
    if (fallback !== undefined) return fallback;
    throw new HttpError(400, 'Enter a promotional price.');
  }
  let cents;
  if (centsRaw !== undefined) {
    const n = Number(centsRaw);
    if (!Number.isInteger(n)) throw new HttpError(400, 'Enter a valid promotional price greater than 0 (max 2 decimals).');
    cents = n;
  } else {
    cents = toCents(priceRaw, { allowZero: false });
  }
  if (!Number.isInteger(cents) || cents <= 0) throw new HttpError(400, 'Enter a valid promotional price greater than 0 (max 2 decimals).');
  if (cents > 100000000) throw new HttpError(400, 'Promotional price is too large.');
  if (cents > product.price_cents) throw new HttpError(400, 'Promotional price cannot exceed the original price of ' + money(product.price_cents) + '.');
  return cents;
}

function makeDealsRouter({ db }) {
  const router = express.Router();

  function listCandidates() {
    const rows = db.prepare(`
      SELECT p.id, p.name, p.slug, p.emoji, p.image_url, p.price_cents, p.discount_percent, p.is_active,
             c.name AS category_name,
             (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') AS stock
      FROM products p
      JOIN categories c ON c.id = p.category_id
      WHERE p.is_special_only = 0 AND NOT EXISTS (SELECT 1 FROM special_deals d WHERE d.product_id = p.id)
      ORDER BY p.name COLLATE NOCASE ASC, p.id ASC
    `).all();
    return rows.map((r) => {
      const pr = productPricing(r.price_cents, r.discount_percent);
      return {
        id: r.id,
        name: r.name,
        slug: r.slug,
        emoji: r.emoji,
        image_url: r.image_url,
        category: r.category_name,
        price_cents: r.price_cents,
        final_cents: pr.final_cents,
        discount_percent: pr.discount_percent,
        is_active: !!r.is_active,
        stock: Number(r.stock) || 0
      };
    });
  }

  function dealRow(id) {
    return db.prepare(DEAL_SELECT + ' WHERE d.id = ?').get(Number(id));
  }

  router.get('/deals', (req, res, next) => {
    try {
      const rows = db.prepare(DEAL_SELECT + ' ORDER BY d.is_featured DESC, d.sort_order ASC, d.id ASC').all();
      res.json({ deals: rows.map(serializeAdminDeal), available_products: listCandidates() });
    } catch (e) { next(e); }
  });

  function createSpecialProduct(body, req) {
    const now = nowIso();
    const dealActive = body.active !== undefined ? (parseBool(body.active) ? 1 : 0) : (body.isActive !== undefined ? (parseBool(body.isActive) ? 1 : 0) : 1);
    const productInput = { ...body, isActive: !!dealActive };
    const create = db.transaction(() => {
      const data = validateProductPayload(db, productInput, null, null);
      data.is_active = dealActive;
      const initialKeys = parseKeyInput(body.initialKeys || body.keys || '');
      const out = insertProduct(db, data, { isSpecialOnly: true, now, initialKeys });
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(out.id);
      const dealPrice = parseDealPrice(body, product, undefined);
      const title = cleanStr(body.title, 160);
      const description = cleanMultiline(body.description, 600);
      const badgeRaw = pick(body, 'discountBadge', 'discount_badge');
      const discountBadge = cleanStr(badgeRaw, 40);
      const isFeatured = parseBool(pick(body, 'isFeatured', 'is_featured')) ? 1 : 0;
      const sortOrder = parseSortOrder(pick(body, 'sortOrder', 'sort_order'), 0);
      const dealId = db.prepare(`INSERT INTO special_deals (product_id, title, description, deal_price_cents, discount_badge, is_featured, sort_order, active, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(out.id, title, description, dealPrice, discountBadge, isFeatured, sortOrder, dealActive, now, now).lastInsertRowid;
      audit(db, req, 'PRODUCT_CREATE', { target: 'PRODUCT:' + out.id, details: { name: data.name, price_cents: data.price_cents, special_only: true, keys_added: out.keys_added } });
      audit(db, req, 'DEAL_CREATE', { target: 'PRODUCT:' + out.id, details: { deal_id: dealId, product_id: out.id, new_product: true, deal_price_cents: dealPrice, active: !!dealActive, is_featured: !!isFeatured } });
      return { dealId, productId: out.id, keys_added: out.keys_added };
    });
    return create();
  }

  router.post('/deals', (req, res, next) => {
    try {
      const body = req.body || {};
      const mode = String(body.mode || body.productMode || '').toLowerCase();
      if (mode === 'new' || mode === 'new_product' || mode === 'create_new' || body.newProduct === true) {
        const out = createSpecialProduct(body, req);
        res.status(201).json({
          deal: serializeAdminDeal(dealRow(out.dealId)),
          product_id: out.productId,
          keys_added: out.keys_added,
          message: 'New Special Deals product created.' + (out.keys_added ? ' ' + out.keys_added + ' key(s) added.' : '')
        });
        return;
      }
      const productId = Number(body.productId !== undefined ? body.productId : body.product_id);
      if (!Number.isInteger(productId) || productId <= 0) throw new HttpError(400, 'Choose a product to add to Special Deals.');
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      if (!product) throw new HttpError(404, 'Product not found.');
      if (product.is_special_only) throw new HttpError(400, 'Special Deals-only products cannot be assigned as existing Marketplace products.');
      if (db.prepare('SELECT id FROM special_deals WHERE product_id = ?').get(productId)) {
        throw new HttpError(409, 'This product is already in Special Deals. Edit the existing deal instead.');
      }
      const dealPrice = parseDealPrice(body, product, undefined);
      const title = cleanStr(body.title, 160);
      const description = cleanMultiline(body.description, 600);
      const badgeRaw = pick(body, 'discountBadge', 'discount_badge');
      const discountBadge = cleanStr(badgeRaw, 40);
      const isFeatured = parseBool(pick(body, 'isFeatured', 'is_featured')) ? 1 : 0;
      const sortOrder = parseSortOrder(pick(body, 'sortOrder', 'sort_order'), 0);
      const active = body.active === undefined ? 1 : (parseBool(body.active) ? 1 : 0);
      const now = nowIso();
      const id = db.prepare(`INSERT INTO special_deals (product_id, title, description, deal_price_cents, discount_badge, is_featured, sort_order, active, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(productId, title, description, dealPrice, discountBadge, isFeatured, sortOrder, active, now, now).lastInsertRowid;
      audit(db, req, 'DEAL_CREATE', { target: 'PRODUCT:' + productId, details: { deal_id: id, product_id: productId, deal_price_cents: dealPrice, active: !!active, is_featured: !!isFeatured } });
      res.status(201).json({ deal: serializeAdminDeal(dealRow(id)), message: 'Product added to Special Deals.' });
    } catch (e) { next(e); }
  });

  function updateDeal(req, res, next) {
    try {
      const id = Number(req.params.id);
      const existing = Number.isInteger(id) && id > 0 ? db.prepare('SELECT * FROM special_deals WHERE id = ?').get(id) : null;
      if (!existing) throw new HttpError(404, 'Special deal not found.');
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(existing.product_id);
      if (!product) throw new HttpError(404, 'The original product for this deal no longer exists.');
      const body = req.body || {};
      const dealPrice = parseDealPrice(body, product, existing.deal_price_cents);
      const title = body.title !== undefined ? cleanStr(body.title, 160) : existing.title;
      const description = body.description !== undefined ? cleanMultiline(body.description, 600) : existing.description;
      const badgeRaw = pick(body, 'discountBadge', 'discount_badge');
      const discountBadge = badgeRaw !== undefined ? cleanStr(badgeRaw, 40) : existing.discount_badge;
      const featuredRaw = pick(body, 'isFeatured', 'is_featured');
      const isFeatured = featuredRaw !== undefined ? (parseBool(featuredRaw) ? 1 : 0) : existing.is_featured;
      const sortRaw = pick(body, 'sortOrder', 'sort_order');
      const sortOrder = sortRaw !== undefined ? parseSortOrder(sortRaw, existing.sort_order) : existing.sort_order;
      const active = body.active !== undefined ? (parseBool(body.active) ? 1 : 0) : existing.active;
      const now = nowIso();
      const updateDealTx = db.transaction(() => {
        db.prepare(`UPDATE special_deals SET title = ?, description = ?, deal_price_cents = ?, discount_badge = ?, is_featured = ?, sort_order = ?, active = ?, updated_at = ? WHERE id = ?`)
          .run(title, description, dealPrice, discountBadge, isFeatured, sortOrder, active, now, id);
        if (product.is_special_only) {
          db.prepare('UPDATE products SET is_active = ?, updated_at = ? WHERE id = ?').run(active ? 1 : 0, now, product.id);
        }
          audit(db, req, 'DEAL_UPDATE', { target: 'PRODUCT:' + existing.product_id, details: { deal_id: id, deal_price_cents: dealPrice, active: !!active, sort_order: sortOrder, is_featured: !!isFeatured } });
      });
      updateDealTx();
      res.json({ deal: serializeAdminDeal(dealRow(id)), message: 'Special deal updated.' });
    } catch (e) { next(e); }
  }

  router.put('/deals/:id', updateDeal);
  router.patch('/deals/:id', updateDeal);

  router.delete('/deals/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = Number.isInteger(id) && id > 0
        ? db.prepare('SELECT d.id, d.product_id, p.name, p.is_special_only FROM special_deals d JOIN products p ON p.id = d.product_id WHERE d.id = ?').get(id)
        : null;
      if (!existing) throw new HttpError(404, 'Special deal not found.');
      let productDeleted = false;
      let hiddenForHistory = false;
      const remove = db.transaction(() => {
        if (existing.is_special_only) {
          const orders = db.prepare('SELECT COUNT(*) c FROM orders WHERE product_id = ?').get(existing.product_id).c;
          const sold = db.prepare("SELECT COUNT(*) c FROM product_keys WHERE product_id = ? AND status = 'SOLD'").get(existing.product_id).c;
          if (orders > 0 || sold > 0) {
            db.prepare('DELETE FROM special_deals WHERE id = ?').run(id);
            db.prepare('UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?').run(nowIso(), existing.product_id);
            hiddenForHistory = true;
            audit(db, req, 'DEAL_DELETE', { target: 'PRODUCT:' + existing.product_id, details: { deal_id: id, product_id: existing.product_id, special_only: true, hidden_for_history: true } });
            return;
          }
          db.prepare('DELETE FROM products WHERE id = ?').run(existing.product_id);
          productDeleted = true;
          audit(db, req, 'DEAL_DELETE', { target: 'PRODUCT:' + existing.product_id, details: { deal_id: id, product_id: existing.product_id, special_only: true, product_deleted: true } });
          audit(db, req, 'PRODUCT_DELETE', { target: 'PRODUCT:' + existing.product_id, details: { name: existing.name, special_only: true } });
          return;
        }
        db.prepare('DELETE FROM special_deals WHERE id = ?').run(id);
        audit(db, req, 'DEAL_DELETE', { target: 'PRODUCT:' + existing.product_id, details: { deal_id: id, product_id: existing.product_id } });
      });
      remove();
      const message = productDeleted
        ? 'Special Deals-only product deleted with its deal, unsold keys and warranty settings.'
        : hiddenForHistory
          ? 'Removed from Special Deals. This Special Deals-only product has order history, so it was hidden from the storefront instead of deleted.'
          : 'Removed from Special Deals. The product remains in Marketplace with its keys and warranty unchanged.';
      res.json({ ok: true, product_id: existing.product_id, product_deleted: productDeleted, hidden_for_history: hiddenForHistory, message });
    } catch (e) { next(e); }
  });

  return router;
}

module.exports = { makeDealsRouter };

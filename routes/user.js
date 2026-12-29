'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const { PRODUCT_SELECT, productPricing, validateCoupon, serializeProduct, nextOrderCode, nextDepositRef, nextTicketCode, notify } = require('../lib/pricing');
const { resolveActiveDeal, activeDealForProduct, dealCheckoutInfo } = require('../lib/deals');
const { audit, auditTx } = require('../lib/audit');
const { limiters } = require('../lib/limits');
const { HttpError, nowIso, cleanStr, escapeLike, toCents, centsFromNumber, pageParams, pageMeta, parseBool, wrap } = require('../lib/util');
const { makeChat } = require('../lib/chat');
const { buildContent, resolveWarranty, warrantyDays } = require('../lib/content');

const MAX_QTY = 20;
const DUPLICATE_TX_MESSAGE = 'This TX ID has already been claimed. Please paste your new deposit transaction ID.';
const UNIQUE_VIOLATION = '23505';

// Server-authoritative unit price. A deal id is only a selector: the price always comes from an active
// special_deals row bound to this product and never from client-supplied amounts. Inactive/mismatched
// or invalid deals fall back to normal Marketplace pricing.
async function resolveCheckoutPricing(db, productRow, dealId) {
  const marketplace = productPricing(productRow.price_cents, productRow.discount_percent);
  const raw = dealId === undefined || dealId === null ? '' : String(dealId).trim();
  const requested = raw !== '';
  let deal = null;
  if (requested) {
    const d = await resolveActiveDeal(db, raw, productRow.id);
    if (d && d.deal_price_cents > 0 && d.deal_price_cents <= productRow.price_cents) deal = dealCheckoutInfo(productRow, d);
  }
  // Special Deals-only products have no Marketplace listing, so their active deal is always the price.
  if (!deal && productRow.is_special_only) {
    const d = await activeDealForProduct(db, productRow.id);
    if (d && d.deal_price_cents > 0 && d.deal_price_cents <= productRow.price_cents) deal = dealCheckoutInfo(productRow, d);
  }
  return {
    requested,
    deal,
    unavailable: requested && !deal,
    unit_cents: deal ? deal.deal_price_cents : marketplace.final_cents,
    marketplace_unit_cents: marketplace.final_cents
  };
}

// Warranty expiry is always counted from the order timestamp, so the stored value and the
// value described to the customer are identical (no clock drift between the two statements).
function addDaysFrom(iso, days) { return new Date(new Date(iso).getTime() + days * 86400000).toISOString(); }

async function serializeOrder(db, row, opts) {
  opts = opts || {};
  const keys = await db.prepare('SELECT id, product_key_id, key_value FROM order_keys WHERE order_id = ? ORDER BY id ASC').all(row.id);
  const product = row.product_id ? await db.prepare('SELECT * FROM products WHERE id = ?').get(row.product_id) : null;
  let all = opts.settingsAll;
  let content = opts.content;
  if (!all) {
    all = {};
    (await db.prepare('SELECT key, value FROM settings').all()).forEach((r) => { all[r.key] = r.value; });
  }
  if (!content) content = buildContent(all);
  let customerName = opts.customerName;
  if (customerName === undefined && row.user_id) {
    const u = await db.prepare('SELECT name FROM users WHERE id = ?').get(row.user_id);
    customerName = u ? u.name : '';
  }
  const warranty_info = resolveWarranty({
    product,
    content,
    settings: all,
    productName: row.product_name,
    purchaseDate: row.created_at,
    warrantyUntil: row.warranty_until,
    customerName: customerName || ''
  });
  return {
    id: row.id, order_code: row.order_code, product_id: row.product_id, product_name: row.product_name, product_slug: row.product_slug,
    qty: row.qty, unit_price_cents: row.unit_price_cents, subtotal_cents: row.subtotal_cents, discount_cents: row.discount_cents,
    total_cents: row.total_cents, coupon_code: row.coupon_code, balance_before_cents: row.balance_before_cents, balance_after_cents: row.balance_after_cents,
    status: row.status, warranty_until: row.warranty_until, warranty_info, created_at: row.created_at, keys: keys.map((k) => ({ id: k.id, key_value: k.key_value }))
  };
}

function serializeDeposit(row) {
  return {
    id: row.id, ref: row.ref, network: row.network, wallet_address: row.wallet_address, amount_cents: row.amount_cents, tx_hash: row.tx_hash,
    status: row.status, admin_note: row.admin_note, created_at: row.created_at, reviewed_at: row.reviewed_at
  };
}

function makeUserRouter({ db, settings }) {
  const router = express.Router();
  const chat = makeChat(db);

  // ---------- Overview ----------
  router.get('/overview', wrap(async (req, res) => {
    const uid = req.user.id;
    const ordersCount = (await db.prepare('SELECT COUNT(*) c FROM orders WHERE user_id = ?').get(uid)).c;
    const spent = (await db.prepare("SELECT COALESCE(SUM(total_cents),0) s FROM orders WHERE user_id = ? AND status = 'COMPLETED'").get(uid)).s;
    const keysCount = (await db.prepare('SELECT COUNT(*) c FROM order_keys ok JOIN orders o ON o.id = ok.order_id WHERE o.user_id = ?').get(uid)).c;
    const deposits = await db.prepare("SELECT COALESCE(SUM(CASE WHEN status='APPROVED' THEN amount_cents ELSE 0 END),0) approved, COALESCE(SUM(CASE WHEN status='PENDING' THEN 1 ELSE 0 END),0) pending_count, COALESCE(SUM(CASE WHEN status='PENDING' THEN amount_cents ELSE 0 END),0) pending_cents FROM deposits WHERE user_id = ?").get(uid);
    const activeBids = (await db.prepare("SELECT COUNT(*) c FROM bids b JOIN auctions a ON a.id = b.auction_id WHERE b.user_id = ? AND a.status = 'ACTIVE' AND a.ends_at > ?").get(uid, nowIso())).c;
    const unread = (await db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND is_read = 0').get(uid)).c;
    const ticketUnread = (await db.prepare("SELECT COUNT(*) c FROM ticket_messages tm JOIN tickets t ON t.id = tm.ticket_id WHERE t.user_id = ? AND tm.role = 'ADMIN' AND tm.read_by_user = 0").get(uid)).c;
    const chatUnread = (await chat.statusUser({ id: uid, role: 'BUYER', status: req.user.status })).unread || 0;
    const supportUnread = ticketUnread + chatUnread;
    const allSettings = await settings.all();
    const contentC = buildContent(allSettings);
    const orderOpts = { settingsAll: allSettings, content: contentC, customerName: req.user.name };
    const recentOrderRows = await db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 3').all(uid);
    const recentOrders = [];
    for (const o of recentOrderRows) recentOrders.push(await serializeOrder(db, o, orderOpts));
    const recentNotifications = await db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 4').all(uid);
    const recentDeposits = (await db.prepare('SELECT * FROM deposits WHERE user_id = ? ORDER BY created_at DESC LIMIT 3').all(uid)).map(serializeDeposit);
    res.json({
      user: req.user,
      stats: { orders_count: ordersCount, total_spent_cents: spent, keys_count: keysCount, approved_deposits_cents: deposits.approved, pending_deposits_count: deposits.pending_count, pending_deposits_cents: deposits.pending_cents, active_bids: activeBids, unread_notifications: unread, support_unread: supportUnread, ticket_unread: ticketUnread, chat_unread: chatUnread },
      recent_orders: recentOrders, recent_notifications: recentNotifications, recent_deposits: recentDeposits
    });
  }));

  // ---------- Orders ----------
  router.get('/orders', wrap(async (req, res) => {
    const uid = req.user.id;
    const { page, limit, offset } = pageParams(req.query, 5, 50);
    const search = cleanStr((req.query || {}).search, 80);
    const where = ['user_id = ?'];
    const params = [uid];
    if (search) {
      const l = '%' + escapeLike(search) + '%';
      where.push("(order_code ILIKE ? ESCAPE '\\' OR product_name ILIKE ? ESCAPE '\\')");
      params.push(l, l);
    }
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = (await db.prepare('SELECT COUNT(*) c FROM orders ' + whereSql).get(...params)).c;
    const rows = await db.prepare('SELECT * FROM orders ' + whereSql + ' ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?').all(...params, limit, offset);
    const allSettings = await settings.all();
    const contentC = buildContent(allSettings);
    const orderOpts = { settingsAll: allSettings, content: contentC, customerName: req.user.name };
    const orders = [];
    for (const o of rows) orders.push(await serializeOrder(db, o, orderOpts));
    res.json({ orders, pagination: pageMeta(total, page, limit) });
  }));

  router.get('/orders/:id', wrap(async (req, res) => {
    const key = String(req.params.id);
    const row = /^\d+$/.test(key)
      ? await db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(Number(key), req.user.id)
      : await db.prepare('SELECT * FROM orders WHERE order_code = ? AND user_id = ?').get(key, req.user.id);
    if (!row) throw new HttpError(404, 'Order not found.');
    const allSettings = await settings.all();
    res.json({ order: await serializeOrder(db, row, { settingsAll: allSettings, content: buildContent(allSettings), customerName: req.user.name }) });
  }));

  router.post('/orders/:id/replacement', wrap(async (req, res) => {
    const row = await db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!row) throw new HttpError(404, 'Order not found.');
    if (row.status === 'REFUNDED') throw new HttpError(400, 'This order was refunded and is no longer covered by warranty.');
    if (row.warranty_until && new Date(row.warranty_until).getTime() < Date.now()) throw new HttpError(400, 'The warranty period for this order has expired.');
    const existing = await db.prepare("SELECT ticket_code FROM tickets WHERE user_id = ? AND subject ILIKE ? AND status IN ('OPEN','PROCESSING')").get(req.user.id, '%' + row.order_code + '%');
    if (existing) return res.json({ ok: true, ticket_code: existing.ticket_code, existing: true, message: 'A replacement request for this order is already open: ' + existing.ticket_code });
    const now = nowIso();
    const code = await nextTicketCode(db);
    const subject = 'Warranty replacement — ' + row.order_code;
    const note = cleanStr((req.body || {}).reason, 1000);
    const tid = (await db.prepare('INSERT INTO tickets (ticket_code, user_id, email, type, status, subject, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(code, req.user.id, req.user.email, 'REGISTERED', 'PROCESSING', subject, now, now)).lastInsertRowid;
    const body = 'Please replace the key(s) for order ' + row.order_code + ' (' + row.product_name + ').' + (note ? '\nReason: ' + note : '');
    await db.prepare("INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, role, body, read_by_admin, read_by_user, created_at) VALUES (?,?,?,?,?,0,1,?)")
      .run(tid, req.user.id, req.user.name, 'BUYER', body, now);
    await audit(db, req, 'REPLACEMENT_REQUEST', { target: row.order_code, details: { ticket_code: code } });
    const admins = await db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'").all();
    for (const a of admins) await notify(db, a.id, 'SUPPORT', 'Warranty replacement request ' + code, req.user.name + ' requested a replacement for ' + row.order_code + '.', '/admin/support');
    res.status(201).json({ ok: true, ticket_code: code, message: 'Replacement request submitted as ticket ' + code + '. Support will review it shortly.' });
  }));

  // ---------- Deposits ----------
  router.get('/deposits', wrap(async (req, res) => {
    const { page, limit, offset } = pageParams(req.query, 5, 50);
    const total = (await db.prepare('SELECT COUNT(*) c FROM deposits WHERE user_id = ?').get(req.user.id)).c;
    const rows = await db.prepare('SELECT * FROM deposits WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?').all(req.user.id, limit, offset);
    res.json({ deposits: rows.map(serializeDeposit), pagination: pageMeta(total, page, limit) });
  }));

  router.post('/deposits', limiters.deposit, wrap(async (req, res) => {
    const body = req.body || {};
    const network = cleanStr(body.network, 40).toUpperCase();
    const wallet = await db.prepare('SELECT * FROM crypto_wallets WHERE network = ? AND active = 1').get(network);
    if (!wallet) throw new HttpError(400, 'Selected network is not available. Please choose another network.');
    const amountCents = typeof body.amount === 'number' ? centsFromNumber(body.amount, { allowZero: false }) : toCents(body.amount, { allowZero: false });
    if (!Number.isFinite(amountCents)) throw new HttpError(400, 'Enter a valid deposit amount (e.g. 25 or 25.00).');
    const globalMin = parseInt(await settings.get('min_deposit_cents'), 10) || 100;
    const minCents = Math.max(100, wallet.min_amount_cents || 0, globalMin);
    if (amountCents < minCents) throw new HttpError(400, 'Minimum deposit for ' + wallet.label + ' is $' + (minCents / 100).toFixed(2) + '.');
    if (amountCents > 100000000) throw new HttpError(400, 'Deposit amount is too large. Contact support for OTC deposits.');
    const txHash = cleanStr(body.txHash, 200);
    if (txHash.length < 10) throw new HttpError(400, 'Please paste the full transaction ID (TXID) from your wallet or exchange.');
    if (!/^[A-Za-z0-9:_+/=.-]{10,200}$/.test(txHash)) throw new HttpError(400, 'TXID contains invalid characters. Paste it exactly as shown in your wallet.');
    const dup = await db.prepare('SELECT 1 FROM deposits WHERE LOWER(TRIM(tx_hash)) = LOWER(TRIM(?))').get(txHash);
    if (dup) return res.status(409).json({ error: DUPLICATE_TX_MESSAGE, code: 'DUPLICATE_TX' });

    const now = nowIso();
    const ref = await nextDepositRef(db);
    let id;
    try {
      id = (await db.prepare("INSERT INTO deposits (ref, user_id, network, wallet_address, amount_cents, tx_hash, status, created_at) VALUES (?,?,?,?,?,?,?,?)")
        .run(ref, req.user.id, network, wallet.address, amountCents, txHash, 'PENDING', now)).lastInsertRowid;
    } catch (e) {
      // The unique index on LOWER(TRIM(tx_hash)) rejects a TXID that a concurrent request just claimed.
      if (e && e.code === UNIQUE_VIOLATION) return res.status(409).json({ error: DUPLICATE_TX_MESSAGE, code: 'DUPLICATE_TX' });
      throw e;
    }
    await audit(db, req, 'DEPOSIT_SUBMIT', { target: ref, details: { network, amount_cents: amountCents } });
    const row = await db.prepare('SELECT * FROM deposits WHERE id = ?').get(id);
    res.status(201).json({ deposit: serializeDeposit(row), message: 'Deposit submitted for manual review.' });
  }));

  // ---------- Bids ----------
  router.get('/bids', wrap(async (req, res) => {
    const rows = await db.prepare(`
      SELECT b.*, a.code AS auction_code, a.title, a.emoji, a.status AS auction_status, a.ends_at, a.min_increment_cents,
        (SELECT COALESCE(MAX(b2.amount_cents), a.starting_cents) FROM bids b2 WHERE b2.auction_id = a.id) AS top_bid_cents
      FROM bids b JOIN auctions a ON a.id = b.auction_id WHERE b.user_id = ? ORDER BY b.created_at DESC LIMIT 100
    `).all(req.user.id);
    const now = Date.now();
    const bids = rows.map((b) => {
      const top = Math.max(b.top_bid_cents || 0, 0);
      const ended = b.auction_status !== 'ACTIVE' || new Date(b.ends_at).getTime() <= now;
      let status = 'ACTIVE';
      if (ended) status = b.amount_cents >= top ? 'WON' : 'LOST';
      else if (b.amount_cents < top) status = 'OUTBID';
      return { id: b.id, auction_id: b.auction_id, auction_code: b.auction_code, title: b.title, emoji: b.emoji, amount_cents: b.amount_cents, top_bid_cents: top, status, ends_at: b.ends_at, created_at: b.created_at };
    });
    res.json({ bids });
  }));

  router.post('/bids', wrap(async (req, res) => {
    const body = req.body || {};
    const auctionId = parseInt(body.auctionId || body.auction_id, 10);
    const amountCents = typeof body.amount === 'number' ? centsFromNumber(body.amount, { allowZero: false }) : toCents(body.amount, { allowZero: false });
    if (!Number.isFinite(auctionId)) throw new HttpError(400, 'Choose an auction to bid on.');
    if (!Number.isFinite(amountCents)) throw new HttpError(400, 'Enter a valid bid amount.');
    const placeBid = db.transaction(async () => {
      // Lock the auction row so two bids cannot read the same current price.
      const auction = await db.prepare('SELECT * FROM auctions WHERE id = ? FOR UPDATE').get(auctionId);
      if (!auction) throw new HttpError(404, 'Auction not found.');
      if (auction.status !== 'ACTIVE' || new Date(auction.ends_at).getTime() <= Date.now()) throw new HttpError(409, 'This auction has ended.');
      const topRow = await db.prepare('SELECT MAX(amount_cents) m FROM bids WHERE auction_id = ?').get(auctionId);
      const current = Math.max(auction.current_cents, topRow.m || 0, auction.starting_cents);
      const minBid = current + auction.min_increment_cents;
      if (amountCents < minBid) throw new HttpError(400, 'Bid must be at least $' + (minBid / 100).toFixed(2) + '.');
      if (amountCents > 100000000) throw new HttpError(400, 'Bid amount is too large.');
      const prevTop = await db.prepare('SELECT user_id, amount_cents FROM bids WHERE auction_id = ? ORDER BY amount_cents DESC, id DESC LIMIT 1').get(auctionId);
      const now = nowIso();
      const info = await db.prepare('INSERT INTO bids (auction_id, user_id, amount_cents, created_at) VALUES (?,?,?,?)').run(auctionId, req.user.id, amountCents, now);
      await db.prepare('UPDATE auctions SET current_cents = ? WHERE id = ?').run(amountCents, auctionId);
      if (prevTop && prevTop.user_id !== req.user.id) {
        await notify(db, prevTop.user_id, 'AUCTION', 'You have been outbid on ' + auction.title, 'A new bid of $' + (amountCents / 100).toFixed(2) + ' was placed. Bid again to stay in the lead.', '/deals#auctions');
      }
      await auditTx(db, req, 'BID_PLACE', { target: auction.code, details: { auction_id: auctionId, amount_cents: amountCents } });
      return { id: info.lastInsertRowid, amount_cents: amountCents, created_at: now, next_bid_cents: amountCents + auction.min_increment_cents };
    });
    const bid = await placeBid();
    res.status(201).json({ bid, message: 'Bid placed: $' + (bid.amount_cents / 100).toFixed(2) + '.' });
  }));

  // ---------- Notifications ----------
  router.get('/notifications', wrap(async (req, res) => {
    const rows = await db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60').all(req.user.id);
    const unread = (await db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id)).c;
    res.json({ notifications: rows.map((n) => ({ ...n, is_read: !!n.is_read })), unread_count: unread });
  }));

  router.post('/notifications/:id/read', wrap(async (req, res) => {
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
    res.json({ ok: true });
  }));

  router.post('/notifications/read-all', wrap(async (req, res) => {
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
    res.json({ ok: true });
  }));

  // ---------- Support ----------
  async function ticketWithMessages(t) {
    const messages = await db.prepare('SELECT id, sender_id, sender_name, role, body, read_by_user, created_at FROM ticket_messages WHERE ticket_id = ? ORDER BY created_at ASC, id ASC').all(t.id);
    return { id: t.id, ticket_code: t.ticket_code, subject: t.subject, status: t.status, type: t.type, email: t.email, created_at: t.created_at, updated_at: t.updated_at, messages: messages.map((m) => ({ ...m, read_by_user: !!m.read_by_user })) };
  }

  router.get('/support/tickets', wrap(async (req, res) => {
    const rows = await db.prepare('SELECT * FROM tickets WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 50').all(req.user.id);
    const tickets = [];
    for (const t of rows) tickets.push(await ticketWithMessages(t));
    res.json({ tickets });
  }));

  router.post('/support/tickets', limiters.contact, wrap(async (req, res) => {
    if (req.user.muted) throw new HttpError(403, 'Your account is muted. You cannot open new support tickets.');
    const subject = cleanStr((req.body || {}).subject, 150);
    const message = cleanStr((req.body || {}).message, 3000);
    if (subject.length < 3) throw new HttpError(400, 'Subject must be at least 3 characters.');
    if (message.length < 5) throw new HttpError(400, 'Message must be at least 5 characters.');
    const now = nowIso();
    const code = await nextTicketCode(db);
    const tid = (await db.prepare("INSERT INTO tickets (ticket_code, user_id, email, type, status, subject, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(code, req.user.id, req.user.email, 'REGISTERED', 'PROCESSING', subject, now, now)).lastInsertRowid;
    await db.prepare("INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, role, body, read_by_admin, read_by_user, created_at) VALUES (?,?,?,?,?,0,1,?)")
      .run(tid, req.user.id, req.user.name, 'BUYER', message, now);
    await audit(db, req, 'TICKET_CREATE', { target: code, details: { subject } });
    for (const a of await db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'").all()) await notify(db, a.id, 'SUPPORT', 'New support ticket ' + code, subject + ' — ' + req.user.email, '/admin/support');
    const t = await db.prepare('SELECT * FROM tickets WHERE id = ?').get(tid);
    res.status(201).json({ ticket: await ticketWithMessages(t), message: 'Ticket ' + code + ' created. Support will reply here.' });
  }));

  router.post('/support/tickets/:id/messages', limiters.contact, wrap(async (req, res) => {
    if (req.user.muted) throw new HttpError(403, 'Your account is muted. You cannot send support messages.');
    const t = await db.prepare('SELECT * FROM tickets WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!t) throw new HttpError(404, 'Ticket not found.');
    if (t.status === 'CLOSED') throw new HttpError(409, 'This ticket is closed. Please open a new ticket.');
    const message = cleanStr((req.body || {}).message, 3000);
    if (message.length < 1) throw new HttpError(400, 'Write a message first.');
    const now = nowIso();
    await db.prepare("INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, role, body, read_by_admin, read_by_user, created_at) VALUES (?,?,?,?,?,0,1,?)")
      .run(t.id, req.user.id, req.user.name, 'BUYER', message, now);
    await db.prepare("UPDATE tickets SET status = 'PROCESSING', updated_at = ? WHERE id = ?").run(now, t.id);
    await audit(db, req, 'TICKET_REPLY', { target: t.ticket_code });
    for (const a of await db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'").all()) await notify(db, a.id, 'SUPPORT', 'New reply on ' + t.ticket_code, req.user.name + ': ' + message.slice(0, 120), '/admin/support');
    const updated = await db.prepare('SELECT * FROM tickets WHERE id = ?').get(t.id);
    res.status(201).json({ ticket: await ticketWithMessages(updated), message: 'Reply sent.' });
  }));

  router.post('/support/tickets/:id/read', wrap(async (req, res) => {
    const t = await db.prepare('SELECT id FROM tickets WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (t) await db.prepare("UPDATE ticket_messages SET read_by_user = 1 WHERE ticket_id = ? AND role = 'ADMIN'").run(t.id);
    res.json({ ok: true });
  }));

  // ---------- Activity ----------
  router.get('/activity', wrap(async (req, res) => {
    const { page, limit, offset } = pageParams(req.query, 8, 50);
    const where = ['actor_id = ?'];
    const params = [req.user.id];
    const action = cleanStr((req.query || {}).action, 60);
    if (action && action !== 'ALL') { where.push('action = ?'); params.push(action); }
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = (await db.prepare('SELECT COUNT(*) c FROM audit_logs ' + whereSql).get(...params)).c;
    const rows = await db.prepare('SELECT id, action, status, target, details, created_at FROM audit_logs ' + whereSql + ' ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?').all(...params, limit, offset);
    const actions = (await db.prepare('SELECT DISTINCT action FROM audit_logs WHERE actor_id = ? ORDER BY action').all(req.user.id)).map((r) => r.action);
    res.json({ activity: rows, actions, pagination: pageMeta(total, page, limit) });
  }));

  // ---------- Coupons & checkout ----------
  router.post('/coupons/validate', limiters.coupon, wrap(async (req, res) => {
    const body = req.body || {};
    const product = await db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').get(Number(body.productId));
    if (!product) throw new HttpError(404, 'Product not found.');
    const qty = Math.max(1, Math.min(MAX_QTY, parseInt(body.qty, 10) || 1));
    const pricing = await resolveCheckoutPricing(db, product, body.dealId !== undefined ? body.dealId : body.deal_id);
    if (product.is_special_only && !pricing.deal) throw new HttpError(404, 'This special deal is no longer available.');
    const unit = pricing.unit_cents;
    const subtotal = unit * qty;
    const result = await validateCoupon(db, { code: body.code, subtotalCents: subtotal, userId: req.user.id });
    if (!result.ok) return res.json({ ok: false, message: result.message, subtotal_cents: subtotal, total_cents: subtotal, discount_cents: 0 });
    res.json({ ok: true, code: result.code, message: result.message, discount_cents: result.discount_cents, subtotal_cents: subtotal, total_cents: Math.max(0, subtotal - result.discount_cents) });
  }));

  router.get('/checkout/:slug', wrap(async (req, res) => {
    const row = await db.prepare(PRODUCT_SELECT + ' WHERE p.slug = ? AND p.is_active = 1').get(String(req.params.slug));
    if (!row) throw new HttpError(404, 'Product not found or no longer available.');
    const product = serializeProduct(row);
    const pricing = await resolveCheckoutPricing(db, row, req.query.deal);
    if (row.is_special_only && !pricing.deal) throw new HttpError(404, 'This special deal is no longer available.');
    const qty = Math.max(1, Math.min(MAX_QTY, parseInt(req.query.qty, 10) || 1));
    const subtotal = pricing.unit_cents * qty;
    let coupon = null, discount = 0, total = subtotal;
    const couponCode = cleanStr(req.query.coupon, 40);
    if (couponCode) {
      const r = await validateCoupon(db, { code: couponCode, subtotalCents: subtotal, userId: req.user.id });
      if (r.ok) { coupon = { code: r.code, discount_cents: r.discount_cents }; discount = r.discount_cents; total = subtotal - discount; }
      else coupon = { code: couponCode, error: r.message };
    }
    res.json({
      product, qty, max_qty: Math.min(MAX_QTY, product.stock), unit_cents: pricing.unit_cents,
      marketplace_unit_cents: pricing.marketplace_unit_cents, subtotal_cents: subtotal,
      deal: pricing.deal, deal_unavailable: pricing.unavailable,
      discount_cents: discount, total_cents: total, coupon, balance_before_cents: req.user.balance_cents,
      balance_after_cents: req.user.balance_cents - total, sufficient: req.user.balance_cents >= total
    });
  }));

  router.post('/checkout', wrap(async (req, res) => {
    const body = req.body || {};
    const slug = cleanStr(body.slug, 120);
    const qty = parseInt(body.qty, 10);
    const couponCode = cleanStr(body.couponCode, 40);
    if (!slug) throw new HttpError(400, 'Product is required.');
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw new HttpError(400, 'Quantity must be between 1 and ' + MAX_QTY + '.');

    const runCheckout = db.transaction(async () => {
      const row = await db.prepare(PRODUCT_SELECT + ' WHERE p.slug = ? AND p.is_active = 1').get(slug);
      if (!row) throw new HttpError(404, 'Product not found or no longer available.');
      const pricing = await resolveCheckoutPricing(db, row, body.dealId !== undefined ? body.dealId : body.deal_id);
      if (row.is_special_only && !pricing.deal) throw new HttpError(404, 'This special deal is no longer available.');
      const unit = pricing.unit_cents;
      const subtotal = unit * qty;
      const now = nowIso();

      // 1. Stock check
      const stock = (await db.prepare("SELECT COUNT(*) c FROM product_keys WHERE product_id = ? AND status = 'UNSOLD'").get(row.id)).c;
      if (stock < qty) throw new HttpError(409, stock === 0 ? 'This product is out of stock.' : 'Only ' + stock + ' unit(s) left in stock. Please reduce the quantity.', { code: 'OUT_OF_STOCK', stock });

      // 2. Coupon re-validation (server-side, inside the same transaction)
      let discount = 0, coupon = null;
      if (couponCode) {
        const cv = await validateCoupon(db, { code: couponCode, subtotalCents: subtotal, userId: req.user.id });
        if (!cv.ok) throw new HttpError(400, cv.message, { code: 'COUPON_INVALID' });
        coupon = cv.coupon; discount = cv.discount_cents;
      }
      const total = Math.max(0, subtotal - discount);

      // 3. Balance check + debit (row lock stops two orders spending the same balance)
      const user = await db.prepare('SELECT * FROM users WHERE id = ? FOR UPDATE').get(req.user.id);
      if (!user) throw new HttpError(401, 'Authentication required.');
      if (user.balance_cents < total) {
        throw new HttpError(400, 'Insufficient wallet balance. You have $' + (user.balance_cents / 100).toFixed(2) + ' but this order needs $' + (total / 100).toFixed(2) + '. Deposit crypto to top up.', { code: 'INSUFFICIENT_FUNDS', balance_cents: user.balance_cents, total_cents: total });
      }
      const balanceBefore = user.balance_cents;
      const balanceAfter = balanceBefore - total;

      // 4. Claim keys atomically (FOR UPDATE locks the rows; the conditional UPDATE is the final guard)
      const keys = await db.prepare("SELECT id, value FROM product_keys WHERE product_id = ? AND status = 'UNSOLD' ORDER BY id ASC LIMIT ? FOR UPDATE").all(row.id, qty);
      if (keys.length < qty) throw new HttpError(409, 'Not enough stock available. Please try again.', { code: 'OUT_OF_STOCK' });

      await db.prepare('UPDATE users SET balance_cents = ?, updated_at = ? WHERE id = ?').run(balanceAfter, now, user.id);

      const orderCode = await nextOrderCode(db);
      const warrantyUntil = addDaysFrom(now, warrantyDays(row.warranty));
      const orderInfo = await db.prepare(`INSERT INTO orders (order_code, user_id, product_id, product_name, product_slug, qty, unit_price_cents, subtotal_cents, discount_cents, total_cents, coupon_code, coupon_id, balance_before_cents, balance_after_cents, status, warranty_until, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(orderCode, user.id, row.id, row.name, row.slug, qty, unit, subtotal, discount, total, coupon ? coupon.code : null, coupon ? coupon.id : null, balanceBefore, balanceAfter, 'COMPLETED', warrantyUntil, now);
      const orderId = orderInfo.lastInsertRowid;

      const markKey = db.prepare("UPDATE product_keys SET status = 'SOLD', order_id = ?, updated_at = ? WHERE id = ? AND status = 'UNSOLD'");
      const insOrderKey = db.prepare('INSERT INTO order_keys (order_id, product_key_id, key_value, created_at) VALUES (?,?,?,?)');
      for (const k of keys) {
        const changed = (await markKey.run(orderId, now, k.id)).changes;
        if (changed !== 1) throw new Error('Key claim conflict'); // rolls back everything
        await insOrderKey.run(orderId, k.id, k.value, now);
      }

      // 5. Coupon usage + per-user redemption
      if (coupon) {
        await db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?').run(coupon.id);
        await db.prepare('INSERT INTO coupon_redemptions (coupon_id, user_id, order_id, discount_cents, created_at) VALUES (?,?,?,?,?)').run(coupon.id, user.id, orderId, discount, now);
      }

      // 6. Notifications + audit inside the transaction
      await notify(db, user.id, 'ORDER', 'Order ' + orderCode + ' delivered', 'Your key(s) for ' + row.name + ' are ready in Purchases & Keys.', '/dashboard?tab=purchases');
      await auditTx(db, req, 'ORDER_COMPLETE', { target: orderCode, details: { product_id: row.id, qty, unit_price_cents: unit, marketplace_unit_cents: pricing.marketplace_unit_cents, deal_id: pricing.deal ? pricing.deal.id : null, subtotal_cents: subtotal, discount_cents: discount, total_cents: total, coupon: coupon ? coupon.code : null, balance_after_cents: balanceAfter } });

      const orderRow = await db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      const allSettings = await settings.all();
      return serializeOrder(db, orderRow, { settingsAll: allSettings, content: buildContent(allSettings), customerName: user.name });
    });

    const order = await runCheckout();
    res.status(201).json({ order, message: 'Order completed. Your keys are ready.' });
  }));

  // ---------- Security ----------
  router.post('/change-password', limiters.login, wrap(async (req, res) => {
    const currentPassword = String((req.body || {}).currentPassword || '');
    const newPassword = String((req.body || {}).newPassword || '');
    const row = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!bcrypt.compareSync(currentPassword, row.password_hash)) throw new HttpError(400, 'Current password is incorrect.');
    if (newPassword.length < 8 || newPassword.length > 128) throw new HttpError(400, 'New password must be between 8 and 128 characters.');
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) throw new HttpError(400, 'New password must include at least one letter and one number.');
    if (newPassword === currentPassword) throw new HttpError(400, 'New password must be different from your current password.');
    await db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(bcrypt.hashSync(newPassword, 10), nowIso(), req.user.id);
    if (req.sessionRow) await db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(req.user.id, req.sessionRow.id);
    await audit(db, req, 'PASSWORD_CHANGE', { target: 'USER:' + req.user.id });
    res.json({ ok: true, message: 'Password updated. Other sessions were signed out.' });
  }));

  router.post('/two-factor', wrap(async (req, res) => {
    const enabled = parseBool((req.body || {}).enabled);
    await db.prepare('UPDATE users SET two_factor = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, nowIso(), req.user.id);
    await audit(db, req, 'TWO_FACTOR_UPDATE', { target: 'USER:' + req.user.id, details: { enabled } });
    res.json({ ok: true, two_factor: enabled, message: enabled ? 'Two-factor authentication enabled.' : 'Two-factor authentication disabled.' });
  }));

  return router;
}

module.exports = { makeUserRouter, serializeOrder, serializeDeposit, DUPLICATE_TX_MESSAGE };

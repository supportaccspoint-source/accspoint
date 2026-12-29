'use strict';
const express = require('express');
const { audit, auditTx } = require('../../lib/audit');
const { notify } = require('../../lib/pricing');
const { HttpError, nowIso, cleanStr, escapeLike, toCents, pageParams, pageMeta, parseBool, wrap } = require('../../lib/util');

async function serializeAdminOrder(db, row) {
  const keys = await db.prepare('SELECT ok.id, ok.product_key_id, ok.key_value, pk.status AS key_status FROM order_keys ok LEFT JOIN product_keys pk ON pk.id = ok.product_key_id WHERE ok.order_id = ? ORDER BY ok.id ASC').all(row.id);
  return {
    id: row.id, order_code: row.order_code, user_id: row.user_id, user_email: row.user_email, user_name: row.user_name,
    product_id: row.product_id, product_name: row.product_name, product_slug: row.product_slug, qty: row.qty,
    unit_price_cents: row.unit_price_cents, subtotal_cents: row.subtotal_cents, discount_cents: row.discount_cents, total_cents: row.total_cents,
    coupon_code: row.coupon_code, balance_before_cents: row.balance_before_cents, balance_after_cents: row.balance_after_cents,
    status: row.status, warranty_until: row.warranty_until, created_at: row.created_at, keys
  };
}

function serializeAdminDeposit(row) {
  return {
    id: row.id, ref: row.ref, user_id: row.user_id, user_email: row.user_email, user_name: row.user_name, network: row.network,
    wallet_address: row.wallet_address, amount_cents: row.amount_cents, tx_hash: row.tx_hash, status: row.status, admin_note: row.admin_note,
    reviewed_by: row.reviewed_by, reviewed_by_email: row.reviewed_by_email || null, reviewed_at: row.reviewed_at, created_at: row.created_at
  };
}

function makeCommerceRouter({ db, settings }) {
  const router = express.Router();

  // ======================= ORDERS =======================
  router.get('/orders', wrap(async (req, res) => {
    const q = req.query || {};
    const { page, limit, offset } = pageParams(q, 10, 100);
    const where = ['1=1'];
    const params = [];
    const search = cleanStr(q.search, 100);
    if (search) {
      const l = '%' + escapeLike(search) + '%';
      where.push("(o.order_code ILIKE ? ESCAPE '\\' OR o.product_name ILIKE ? ESCAPE '\\' OR u.email ILIKE ? ESCAPE '\\' OR u.name ILIKE ? ESCAPE '\\')");
      params.push(l, l, l, l);
    }
    const status = String(q.status || 'ALL').toUpperCase();
    if (['COMPLETED', 'REFUNDED'].includes(status)) { where.push('o.status = ?'); params.push(status); }
    const whereSql = 'WHERE ' + where.join(' AND ');
    const base = 'FROM orders o JOIN users u ON u.id = o.user_id ' + whereSql;
    const total = (await db.prepare('SELECT COUNT(*) c ' + base).get(...params)).c;
    const rows = await db.prepare('SELECT o.*, u.email AS user_email, u.name AS user_name ' + base + ' ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?').all(...params, limit, offset);
    const statusCounts = await db.prepare("SELECT SUM(CASE WHEN status='COMPLETED' THEN 1 ELSE 0 END) completed, SUM(CASE WHEN status='REFUNDED' THEN 1 ELSE 0 END) refunded, COUNT(*) total, COALESCE(SUM(CASE WHEN status='COMPLETED' THEN total_cents ELSE 0 END),0) revenue FROM orders").get();
    const orders = [];
    for (const r of rows) orders.push(await serializeAdminOrder(db, r));
    res.json({ orders, pagination: pageMeta(total, page, limit), stats: statusCounts });
  }));

  router.get('/orders/:id', wrap(async (req, res) => {
    const row = await db.prepare('SELECT o.*, u.email AS user_email, u.name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(Number(req.params.id));
    if (!row) throw new HttpError(404, 'Order not found.');
    res.json({ order: await serializeAdminOrder(db, row) });
  }));

  router.post('/orders/:id/refund', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const note = cleanStr((req.body || {}).note, 300);
    const tx = db.transaction(async () => {
      const row = await db.prepare('SELECT o.*, u.email AS user_email, u.name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ? FOR UPDATE OF o').get(id);
      if (!row) throw new HttpError(404, 'Order not found.');
      if (row.status === 'REFUNDED') throw new HttpError(409, 'This order was already refunded.');
      const now = nowIso();
      const user = await db.prepare('SELECT * FROM users WHERE id = ? FOR UPDATE').get(row.user_id);
      await db.prepare("UPDATE orders SET status = 'REFUNDED' WHERE id = ?").run(id);
      await db.prepare('UPDATE users SET balance_cents = balance_cents + ?, updated_at = ? WHERE id = ?').run(row.total_cents, now, row.user_id);
      await notify(db, row.user_id, 'REFUND', 'Order ' + row.order_code + ' refunded', '$' + (row.total_cents / 100).toFixed(2) + ' was returned to your wallet balance.' + (note ? ' Note: ' + note : ''), '/dashboard?tab=purchases');
      await auditTx(db, req, 'ORDER_REFUND', { target: row.order_code, details: { order_id: id, refunded_cents: row.total_cents, user_email: row.user_email, new_balance_cents: user.balance_cents + row.total_cents, note } });
      return serializeAdminOrder(db, { ...row, status: 'REFUNDED' });
    });
    const order = await tx();
    res.json({ order, message: 'Order refunded. $' + (order.total_cents / 100).toFixed(2) + ' returned to ' + order.user_email + '.' });
  }));

  router.post('/orders/:id/replace', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const body = req.body || {};
    const onlyKeyId = body.orderKeyId ? Number(body.orderKeyId) : null;
    const tx = db.transaction(async () => {
      const row = await db.prepare('SELECT o.*, u.email AS user_email, u.name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(id);
      if (!row) throw new HttpError(404, 'Order not found.');
      if (row.status === 'REFUNDED') throw new HttpError(400, 'Refunded orders cannot have keys replaced.');
      if (!row.product_id) throw new HttpError(409, 'This order is no longer linked to a product, so keys cannot be replaced.');
      let oks = await db.prepare('SELECT * FROM order_keys WHERE order_id = ? ORDER BY id ASC').all(id);
      if (onlyKeyId) oks = oks.filter((k) => k.id === onlyKeyId);
      if (!oks.length) throw new HttpError(404, 'Order key not found.');
      const now = nowIso();
      const replaced = [];
      for (const ok of oks) {
        const newKey = await db.prepare("SELECT id, value FROM product_keys WHERE product_id = ? AND status = 'UNSOLD' ORDER BY id ASC LIMIT 1 FOR UPDATE").get(row.product_id);
        if (!newKey) throw new HttpError(409, 'No UNSOLD replacement stock available for ' + row.product_name + '. Add keys to this product first.');
        if (ok.product_key_id) await db.prepare("UPDATE product_keys SET status = 'HOLD', updated_at = ? WHERE id = ?").run(now, ok.product_key_id);
        await db.prepare("UPDATE product_keys SET status = 'SOLD', order_id = ?, updated_at = ? WHERE id = ?").run(id, now, newKey.id);
        await db.prepare('UPDATE order_keys SET product_key_id = ?, key_value = ? WHERE id = ?').run(newKey.id, newKey.value, ok.id);
        replaced.push({ order_key_id: ok.id, old_product_key_id: ok.product_key_id, new_product_key_id: newKey.id });
      }
      await notify(db, row.user_id, 'ORDER', 'Keys replaced for ' + row.order_code, replaced.length + ' key(s) on your order were replaced. Open Purchases & Keys to copy the new key(s).', '/dashboard?tab=purchases');
      await auditTx(db, req, 'ORDER_REPLACE', { target: row.order_code, details: { order_id: id, replaced } });
      return serializeAdminOrder(db, row);
    });
    const order = await tx();
    res.json({ order, message: 'Replaced ' + (onlyKeyId ? 1 : order.keys.length) + ' key(s). The customer was notified.' });
  }));

  // ======================= DEPOSITS =======================
  const depSelect = 'SELECT d.*, u.email AS user_email, u.name AS user_name, r.email AS reviewed_by_email FROM deposits d JOIN users u ON u.id = d.user_id LEFT JOIN users r ON r.id = d.reviewed_by ';

  router.get('/deposits', wrap(async (req, res) => {
    const q = req.query || {};
    const { page, limit, offset } = pageParams(q, 10, 100);
    const where = ['1=1'];
    const params = [];
    const search = cleanStr(q.search, 100);
    if (search) {
      const l = '%' + escapeLike(search) + '%';
      where.push("(d.ref ILIKE ? ESCAPE '\\' OR d.tx_hash ILIKE ? ESCAPE '\\' OR d.network ILIKE ? ESCAPE '\\' OR u.email ILIKE ? ESCAPE '\\' OR u.name ILIKE ? ESCAPE '\\')");
      params.push(l, l, l, l, l);
    }
    const status = String(q.status || 'ALL').toUpperCase();
    if (['PENDING', 'APPROVED', 'REJECTED'].includes(status)) { where.push('d.status = ?'); params.push(status); }
    const network = cleanStr(q.network, 40).toUpperCase();
    if (network && network !== 'ALL') { where.push('d.network = ?'); params.push(network); }
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = (await db.prepare('SELECT COUNT(*) c FROM deposits d JOIN users u ON u.id = d.user_id ' + whereSql).get(...params)).c;
    const rows = await db.prepare(depSelect + whereSql + " ORDER BY CASE d.status WHEN 'PENDING' THEN 0 ELSE 1 END, d.created_at DESC, d.id DESC LIMIT ? OFFSET ?").all(...params, limit, offset);
    const stats = await db.prepare("SELECT SUM(CASE WHEN status='PENDING' THEN 1 ELSE 0 END) pending_count, COALESCE(SUM(CASE WHEN status='PENDING' THEN amount_cents ELSE 0 END),0) pending_cents, SUM(CASE WHEN status='APPROVED' THEN 1 ELSE 0 END) approved_count, COALESCE(SUM(CASE WHEN status='APPROVED' THEN amount_cents ELSE 0 END),0) approved_cents, SUM(CASE WHEN status='REJECTED' THEN 1 ELSE 0 END) rejected_count FROM deposits").get();
    const wallets = await db.prepare('SELECT network, label FROM crypto_wallets ORDER BY sort_order ASC').all();
    res.json({ deposits: rows.map(serializeAdminDeposit), pagination: pageMeta(total, page, limit), stats, wallets });
  }));

  router.post('/deposits/:id/approve', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const note = cleanStr((req.body || {}).note, 300);
    const tx = db.transaction(async () => {
      const dep = await db.prepare('SELECT * FROM deposits WHERE id = ? FOR UPDATE').get(id);
      if (!dep) throw new HttpError(404, 'Deposit not found.');
      if (dep.status !== 'PENDING') throw new HttpError(409, 'This deposit is already ' + dep.status + ' and cannot be approved again.');
      const user = await db.prepare('SELECT * FROM users WHERE id = ? FOR UPDATE').get(dep.user_id);
      if (!user) throw new HttpError(404, 'Deposit user not found.');
      const now = nowIso();
      const newBalance = user.balance_cents + dep.amount_cents;
      const changed = (await db.prepare("UPDATE deposits SET status = 'APPROVED', reviewed_by = ?, reviewed_at = ?, admin_note = ? WHERE id = ? AND status = 'PENDING'").run(req.user.id, now, note || dep.admin_note || null, id)).changes;
      if (changed !== 1) throw new HttpError(409, 'This deposit was already reviewed.');
      await db.prepare('UPDATE users SET balance_cents = ?, updated_at = ? WHERE id = ?').run(newBalance, now, user.id);
      await notify(db, user.id, 'DEPOSIT', 'Deposit ' + dep.ref + ' approved', '$' + (dep.amount_cents / 100).toFixed(2) + ' was credited to your wallet via ' + dep.network + '.', '/dashboard?tab=deposits');
      await auditTx(db, req, 'DEPOSIT_APPROVE', { target: dep.ref, details: { deposit_id: id, user_id: user.id, user_email: user.email, amount_cents: dep.amount_cents, network: dep.network, new_balance_cents: newBalance } });
      const row = await db.prepare(depSelect + 'WHERE d.id = ?').get(id);
      return { deposit: serializeAdminDeposit(row), new_balance_cents: newBalance };
    });
    const out = await tx();
    res.json({ ...out, message: 'Deposit ' + out.deposit.ref + ' approved and $' + (out.deposit.amount_cents / 100).toFixed(2) + ' credited to ' + out.deposit.user_email + '.' });
  }));

  router.post('/deposits/:id/reject', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const note = cleanStr((req.body || {}).note, 500);
    if (note.length < 3) throw new HttpError(400, 'Add a short note explaining why this deposit was rejected.');
    const tx = db.transaction(async () => {
      const dep = await db.prepare('SELECT * FROM deposits WHERE id = ? FOR UPDATE').get(id);
      if (!dep) throw new HttpError(404, 'Deposit not found.');
      if (dep.status !== 'PENDING') throw new HttpError(409, 'This deposit is already ' + dep.status + ' and cannot be rejected.');
      const now = nowIso();
      const changed = (await db.prepare("UPDATE deposits SET status = 'REJECTED', reviewed_by = ?, reviewed_at = ?, admin_note = ? WHERE id = ? AND status = 'PENDING'").run(req.user.id, now, note, id)).changes;
      if (changed !== 1) throw new HttpError(409, 'This deposit was already reviewed.');
      await notify(db, dep.user_id, 'DEPOSIT', 'Deposit ' + dep.ref + ' rejected', 'Reason: ' + note + ' Contact support if you believe this is a mistake.', '/dashboard?tab=deposits');
      await auditTx(db, req, 'DEPOSIT_REJECT', { target: dep.ref, details: { deposit_id: id, amount_cents: dep.amount_cents, network: dep.network, note } });
      const row = await db.prepare(depSelect + 'WHERE d.id = ?').get(id);
      return serializeAdminDeposit(row);
    });
    const deposit = await tx();
    res.json({ deposit, message: 'Deposit ' + deposit.ref + ' rejected. The user was notified.' });
  }));

  // ======================= WALLETS =======================
  async function dumpWallet(row) {
    const pending = (await db.prepare("SELECT COUNT(*) c FROM deposits WHERE network = ? AND status = 'PENDING'").get(row.network)).c;
    return { id: row.id, network: row.network, label: row.label, address: row.address, min_amount_cents: row.min_amount_cents, warning: row.warning, active: !!row.active, sort_order: row.sort_order, created_at: row.created_at, updated_at: row.updated_at, pending_deposits: pending };
  }
  async function allWallets() {
    const rows = await db.prepare('SELECT * FROM crypto_wallets ORDER BY sort_order ASC, id ASC').all();
    const out = [];
    for (const r of rows) out.push(await dumpWallet(r));
    return out;
  }

  router.get('/wallets', wrap(async (req, res) => {
    const s = await settings.all();
    res.json({ wallets: await allWallets(), fallbacks: { trc20: s.trc20_fallback_address, bep20: s.bep20_fallback_address, min_deposit_cents: parseInt(s.min_deposit_cents, 10) || 100 } });
  }));

  async function walletPayload(body, existingId) {
    const network = cleanStr(body.network, 30).toUpperCase().replace(/[^A-Z0-9_]/g, '');
    if (!/^[A-Z0-9_]{2,24}$/.test(network)) throw new HttpError(400, 'Network code must be 2–24 characters (A–Z, 0–9, underscore), e.g. USDT_TRC20.');
    const clash = existingId
      ? await db.prepare('SELECT 1 FROM crypto_wallets WHERE network = ? AND id != ?').get(network, existingId)
      : await db.prepare('SELECT 1 FROM crypto_wallets WHERE network = ?').get(network);
    if (clash) throw new HttpError(409, 'A wallet with network code ' + network + ' already exists.');
    const label = cleanStr(body.label, 80);
    if (label.length < 2) throw new HttpError(400, 'Wallet label must be at least 2 characters.');
    const address = cleanStr(body.address, 200);
    if (address.length < 4) throw new HttpError(400, 'Wallet address is required.');
    if (/\s/.test(address)) throw new HttpError(400, 'Wallet address cannot contain spaces.');
    const warning = cleanStr(body.warning, 300);
    let minCents;
    if (body.min_amount !== undefined) minCents = toCents(body.min_amount, { allowZero: false });
    else if (body.min_amount_cents !== undefined) minCents = parseInt(body.min_amount_cents, 10);
    else minCents = 100;
    if (!Number.isFinite(minCents) || minCents < 100) throw new HttpError(400, 'Minimum deposit must be at least $1.00.');
    if (minCents > 100000000) throw new HttpError(400, 'Minimum deposit is too large.');
    return { network, label, address, warning, min_amount_cents: minCents, active: body.active === undefined ? 1 : (parseBool(body.active) ? 1 : 0) };
  }

  router.post('/wallets', wrap(async (req, res) => {
    const data = await walletPayload(req.body || {}, null);
    const now = nowIso();
    const sort = (await db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 n FROM crypto_wallets').get()).n;
    const info = await db.prepare('INSERT INTO crypto_wallets (network, label, address, min_amount_cents, warning, active, sort_order, created_at, updated_at) VALUES (@network,@label,@address,@min_amount_cents,@warning,@active,@sort_order,@created_at,@updated_at)').run({ ...data, sort_order: sort, created_at: now, updated_at: now });
    await audit(db, req, 'WALLET_CREATE', { target: data.network, details: { label: data.label, min_amount_cents: data.min_amount_cents, active: !!data.active } });
    res.status(201).json({ wallet: await dumpWallet(await db.prepare('SELECT * FROM crypto_wallets WHERE id = ?').get(info.lastInsertRowid)), wallets: await allWallets(), message: 'Wallet ' + data.network + ' added.' });
  }));

  router.put('/wallets/:id', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.prepare('SELECT * FROM crypto_wallets WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Wallet not found.');
    const data = await walletPayload(req.body || {}, id);
    await db.prepare('UPDATE crypto_wallets SET network=@network, label=@label, address=@address, min_amount_cents=@min_amount_cents, warning=@warning, active=@active, updated_at=@updated_at WHERE id=@id').run({ ...data, updated_at: nowIso(), id });
    await audit(db, req, 'WALLET_UPDATE', { target: data.network, details: { label: data.label, min_amount_cents: data.min_amount_cents, active: !!data.active } });
    res.json({ wallets: await allWallets(), message: 'Wallet ' + data.network + ' updated.' });
  }));

  router.delete('/wallets/:id', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.prepare('SELECT * FROM crypto_wallets WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Wallet not found.');
    const pending = (await db.prepare("SELECT COUNT(*) c FROM deposits WHERE network = ? AND status = 'PENDING'").get(existing.network)).c;
    if (pending > 0) throw new HttpError(409, 'Cannot delete ' + existing.network + ': ' + pending + ' pending deposit(s) use this network. Resolve them first.');
    await db.prepare('DELETE FROM crypto_wallets WHERE id = ?').run(id);
    await audit(db, req, 'WALLET_DELETE', { target: existing.network, details: { label: existing.label } });
    res.json({ wallets: await allWallets(), message: 'Wallet ' + existing.network + ' deleted.' });
  }));

  // ======================= COUPONS =======================
  function dumpCoupon(c) {
    return { id: c.id, code: c.code, type: c.type, value: c.value, min_order_cents: c.min_order_cents, max_uses: c.max_uses, per_user_limit: c.per_user_limit, max_discount_cents: c.max_discount_cents, used_count: c.used_count, active: !!c.active, expires_at: c.expires_at, created_at: c.created_at };
  }

  router.get('/coupons', wrap(async (req, res) => {
    const q = req.query || {};
    const { page, limit, offset } = pageParams(q, 10, 100);
    const where = ['1=1'];
    const params = [];
    const search = cleanStr(q.search, 60);
    if (search) { where.push("code ILIKE ? ESCAPE '\\'"); params.push('%' + escapeLike(search.toUpperCase()) + '%'); }
    if (q.status === 'active') where.push('active = 1');
    else if (q.status === 'paused') where.push('active = 0');
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = (await db.prepare('SELECT COUNT(*) c FROM coupons ' + whereSql).get(...params)).c;
    const rows = await db.prepare('SELECT * FROM coupons ' + whereSql + ' ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?').all(...params, limit, offset);
    const stats = await db.prepare("SELECT COUNT(*) total, SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) active, COALESCE(SUM(used_count),0) redemptions FROM coupons").get();
    res.json({ coupons: rows.map(dumpCoupon), pagination: pageMeta(total, page, limit), stats });
  }));

  router.post('/coupons', wrap(async (req, res) => {
    const b = req.body || {};
    const code = cleanStr(b.code, 24).toUpperCase();
    if (!/^[A-Z0-9_-]{3,24}$/.test(code)) throw new HttpError(400, 'Coupon code must be 3–24 characters (letters, numbers, - or _).');
    if (await db.prepare('SELECT 1 FROM coupons WHERE LOWER(code) = LOWER(?)').get(code)) throw new HttpError(409, 'Coupon code ' + code + ' already exists.');
    const type = String(b.type || '').toUpperCase();
    if (!['PERCENT', 'FIXED'].includes(type)) throw new HttpError(400, 'Coupon type must be PERCENT or FIXED.');
    let value;
    if (type === 'PERCENT') {
      value = Number(b.value);
      if (!Number.isFinite(value) || value <= 0 || value > 100) throw new HttpError(400, 'Percent value must be between 0 and 100.');
      value = Math.round(value * 100) / 100;
    } else {
      const cents = toCents(b.value, { allowZero: false });
      if (!Number.isFinite(cents)) throw new HttpError(400, 'Enter a valid fixed discount in dollars.');
      value = cents / 100;
    }
    const minCents = b.minOrder === '' || b.minOrder === undefined ? 0 : toCents(b.minOrder, { allowZero: true });
    if (!Number.isFinite(minCents) || minCents < 0) throw new HttpError(400, 'Minimum order must be a valid dollar amount (0 for none).');
    const maxUses = parseInt(b.maxUses, 10);
    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000000) throw new HttpError(400, 'Max uses must be a whole number of at least 1.');
    const perUser = parseInt(b.perUserLimit, 10);
    if (!Number.isInteger(perUser) || perUser < 1 || perUser > 1000) throw new HttpError(400, 'Per-user limit must be a whole number of at least 1.');
    let maxDiscCents;
    if (b.maxDiscount === '' || b.maxDiscount === undefined) maxDiscCents = type === 'FIXED' ? Math.round(value * 100) : 0;
    else { maxDiscCents = toCents(b.maxDiscount, { allowZero: true }); if (!Number.isFinite(maxDiscCents) || maxDiscCents < 0) throw new HttpError(400, 'Max discount must be a valid dollar amount (0 for no cap).'); }
    let expiresAt = null;
    if (b.expiresAt) {
      const raw = String(b.expiresAt).trim();
      const d = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(raw + 'T23:59:59.000Z') : new Date(raw);
      if (Number.isNaN(d.getTime())) throw new HttpError(400, 'Expiry date is invalid.');
      if (d.getTime() <= Date.now()) throw new HttpError(400, 'Expiry date must be in the future.');
      expiresAt = d.toISOString();
    }
    const active = b.active === undefined ? 1 : (parseBool(b.active) ? 1 : 0);
    const info = await db.prepare('INSERT INTO coupons (code, type, value, min_order_cents, max_uses, per_user_limit, max_discount_cents, used_count, active, expires_at, created_at) VALUES (?,?,?,?,?,?,?,0,?,?,?)')
      .run(code, type, value, minCents, maxUses, perUser, maxDiscCents, active, expiresAt, nowIso());
    await audit(db, req, 'COUPON_CREATE', { target: code, details: { type, value, min_order_cents: minCents, max_uses: maxUses, per_user_limit: perUser, max_discount_cents: maxDiscCents, expires_at: expiresAt } });
    const row = await db.prepare('SELECT * FROM coupons WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ coupon: dumpCoupon(row), message: 'Coupon ' + code + ' created.' });
  }));

  router.patch('/coupons/:id', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const c = await db.prepare('SELECT * FROM coupons WHERE id = ?').get(id);
    if (!c) throw new HttpError(404, 'Coupon not found.');
    const active = parseBool((req.body || {}).active) ? 1 : 0;
    await db.prepare('UPDATE coupons SET active = ? WHERE id = ?').run(active, id);
    await audit(db, req, 'COUPON_UPDATE', { target: c.code, details: { active: !!active } });
    res.json({ coupon: dumpCoupon(await db.prepare('SELECT * FROM coupons WHERE id = ?').get(id)), message: 'Coupon ' + c.code + (active ? ' resumed.' : ' paused.') });
  }));

  router.delete('/coupons/:id', wrap(async (req, res) => {
    const id = Number(req.params.id);
    const c = await db.prepare('SELECT * FROM coupons WHERE id = ?').get(id);
    if (!c) throw new HttpError(404, 'Coupon not found.');
    await db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
    await audit(db, req, 'COUPON_DELETE', { target: c.code, details: { used_count: c.used_count } });
    res.json({ ok: true, message: 'Coupon ' + c.code + ' deleted.' });
  }));

  return router;
}

module.exports = { makeCommerceRouter, serializeAdminOrder };

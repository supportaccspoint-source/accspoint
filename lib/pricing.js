'use strict';
const { nowIso } = require('./util');

function productPricing(priceCents, discountPercent) {
  const pct = Math.max(0, Math.min(90, parseInt(discountPercent, 10) || 0));
  const finalCents = pct ? Math.round(priceCents * (100 - pct) / 100) : priceCents;
  return { original_cents: priceCents, final_cents: finalCents, saved_cents: priceCents - finalCents, discount_percent: pct };
}

function couponDiscount(coupon, subtotalCents) {
  if (!coupon) return 0;
  let d = 0;
  if (coupon.type === 'PERCENT') d = Math.round(subtotalCents * Math.max(0, Math.min(100, Number(coupon.value))) / 100);
  else d = Math.round(Number(coupon.value) * 100);
  if (coupon.max_discount_cents > 0) d = Math.min(d, coupon.max_discount_cents);
  return Math.max(0, Math.min(d, subtotalCents));
}

// Validates a coupon against the DB for a given user + subtotal. Always call inside the checkout transaction too.
async function validateCoupon(db, { code, subtotalCents, userId }) {
  const raw = String(code || '').trim();
  if (!raw) return { ok: false, message: 'Enter a coupon code.' };
  const coupon = await db.prepare('SELECT * FROM coupons WHERE LOWER(code) = LOWER(?)').get(raw);
  if (!coupon) return { ok: false, message: 'Invalid coupon code.' };
  if (!coupon.active) return { ok: false, message: 'This coupon is no longer active.' };
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) return { ok: false, message: 'This coupon has expired.' };
  if (coupon.used_count >= coupon.max_uses) return { ok: false, message: 'This coupon has reached its usage limit.' };
  const mine = (await db.prepare('SELECT COUNT(*) AS c FROM coupon_redemptions WHERE coupon_id = ? AND user_id = ?').get(coupon.id, userId)).c;
  if (mine >= coupon.per_user_limit) return { ok: false, message: 'You have already used this coupon the maximum number of times.' };
  if (subtotalCents < coupon.min_order_cents) {
    return { ok: false, message: 'Minimum order of $' + (coupon.min_order_cents / 100).toFixed(2) + ' required for this coupon.' };
  }
  const discount_cents = couponDiscount(coupon, subtotalCents);
  return { ok: true, coupon, code: coupon.code, discount_cents, message: 'Coupon applied: -$' + (discount_cents / 100).toFixed(2) };
}

// Correlated subquery for a product's sold-key count. Exported so ORDER BY clauses that run
// against plain `products p` queries (e.g. the "Best selling" storefront sort) compute the
// exact same metric as the hydrated product rows instead of referencing the `sold_count` alias,
// which only exists in PRODUCT_SELECT.
const SOLD_COUNT_SQL = "(SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'SOLD')";

// Shared product SELECT with category names and live UNSOLD stock. Never selects key values.
const PRODUCT_SELECT = `
  SELECT p.*, c.name AS category_name, c.slug AS category_slug,
         s.name AS subcategory_name, s.slug AS subcategory_slug,
         (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') AS stock,
         (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'HOLD') AS hold_count,
         ${SOLD_COUNT_SQL} AS sold_count
  FROM products p
  JOIN categories c ON c.id = p.category_id
  LEFT JOIN subcategories s ON s.id = p.subcategory_id
`;

function serializeProduct(row, { admin = false } = {}) {
  const pr = productPricing(row.price_cents, row.discount_percent);
  const base = {
    id: row.id,
    name: row.name,
    slug: row.slug,
    emoji: row.emoji,
    image_url: row.image_url,
    category_id: row.category_id,
    category: row.category_name,
    category_slug: row.category_slug,
    subcategory_id: row.subcategory_id,
    subcategory: row.subcategory_name || '',
    subcategory_slug: row.subcategory_slug || '',
    price_cents: row.price_cents,
    discount_percent: pr.discount_percent,
    final_cents: pr.final_cents,
    saved_cents: pr.saved_cents,
    short_desc: row.short_desc,
    format: row.format,
    warranty: row.warranty,
    region: row.region,
    delivery: row.delivery,
    is_instant: !!row.is_instant,
    is_pinned: !!row.is_pinned,
    is_featured: !!row.is_featured,
    is_active: !!row.is_active,
    is_special_only: !!row.is_special_only,
    sort_order: row.sort_order,
    stock: row.stock || 0,
    in_stock: (row.stock || 0) > 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
    path: '/' + row.category_slug + '/' + (row.subcategory_slug ? row.subcategory_slug + '/' : '') + row.slug
  };
  if (admin) {
    base.full_desc = row.full_desc;
    base.desc_is_code = !!row.desc_is_code;
    base.hold_count = row.hold_count || 0;
    base.sold_count = row.sold_count || 0;
    base.warranty_custom_enabled = !!row.warranty_custom_enabled;
    base.warranty_heading = row.warranty_heading || '';
    base.warranty_message = row.warranty_message || '';
    base.warranty_instructions = row.warranty_instructions || '';
    base.warranty_key_security = row.warranty_key_security || '';
    base.warranty_replacement = row.warranty_replacement || '';
  }
  return base;
}

async function nextOrderCode(db) {
  for (let i = 0; i < 50; i++) {
    const code = 'ORD-' + (1000 + Math.floor(Math.random() * 9000));
    if (!(await db.prepare('SELECT 1 FROM orders WHERE order_code = ?').get(code))) return code;
  }
  return 'ORD-' + Date.now().toString().slice(-8);
}

async function nextDepositRef(db) {
  for (let i = 0; i < 50; i++) {
    const ref = 'DEP-' + (1000 + Math.floor(Math.random() * 9000));
    if (!(await db.prepare('SELECT 1 FROM deposits WHERE ref = ?').get(ref))) return ref;
  }
  return 'DEP-' + Date.now().toString().slice(-8);
}

async function nextTicketCode(db) {
  for (let i = 0; i < 50; i++) {
    const code = 'TKT-' + (200 + Math.floor(Math.random() * 900));
    if (!(await db.prepare('SELECT 1 FROM tickets WHERE ticket_code = ?').get(code))) return code;
  }
  return 'TKT-' + Date.now().toString().slice(-6);
}

async function notify(db, userId, type, title, body, link) {
  await db.prepare('INSERT INTO notifications (user_id, type, title, body, link, is_read, created_at) VALUES (?,?,?,?,?,0,?)')
    .run(userId, type, title, body || '', link || null, nowIso());
}

module.exports = { productPricing, couponDiscount, validateCoupon, PRODUCT_SELECT, SOLD_COUNT_SQL, serializeProduct, nextOrderCode, nextDepositRef, nextTicketCode, notify };

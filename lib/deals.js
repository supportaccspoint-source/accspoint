'use strict';
const { cleanStr } = require('./util');

function autoDiscountBadge(originalCents, dealCents) {
  const orig = Number(originalCents) || 0;
  const deal = Number(dealCents) || 0;
  if (orig <= 0 || deal <= 0 || deal >= orig) return 'SPECIAL DEAL';
  const pct = Math.max(1, Math.round(((orig - deal) * 100) / orig));
  return pct + '% OFF';
}

function effectiveDealBadge(row) {
  const manual = cleanStr(row.discount_badge, 40);
  if (manual) return manual;
  const original = row.original_price_cents !== undefined ? row.original_price_cents : row.price_cents;
  return autoDiscountBadge(original, row.deal_price_cents);
}

// Joined SELECT for admin + storefront. d.id is the deal id; product fields are aliased so they never collide with d.*.
const DEAL_SELECT = `
  SELECT d.*,
         p.name AS product_name, p.slug AS product_slug, p.emoji AS product_emoji,
         p.image_url AS product_image_url, p.short_desc AS product_short_desc,
         p.price_cents AS original_price_cents, p.discount_percent AS product_discount_percent,
         p.format AS product_format, p.warranty AS product_warranty, p.region AS product_region,
         p.delivery AS product_delivery, p.is_active AS product_active, p.is_special_only AS product_special_only, p.sort_order AS product_sort_order,
         p.category_id AS product_category_id, p.subcategory_id AS product_subcategory_id,
         c.name AS category_name, c.slug AS category_slug,
         s.name AS subcategory_name, s.slug AS subcategory_slug,
         (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') AS stock
  FROM special_deals d
  JOIN products p ON p.id = d.product_id
  JOIN categories c ON c.id = p.category_id
  LEFT JOIN subcategories s ON s.id = p.subcategory_id
`;

function productPath(row) {
  return '/' + row.category_slug + '/' + (row.subcategory_slug ? row.subcategory_slug + '/' : '') + row.product_slug;
}

async function activeDealForProduct(db, productId) {
  const pid = Number(productId);
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  return (await db.prepare('SELECT * FROM special_deals WHERE product_id = ? AND active = 1 ORDER BY id ASC LIMIT 1').get(pid)) || null;
}

async function resolveActiveDeal(db, dealId, productId) {
  const raw = String(dealId == null ? '' : dealId).trim();
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  const pid = Number(productId);
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(pid) || pid <= 0) return null;
  return (await db.prepare('SELECT * FROM special_deals WHERE id = ? AND product_id = ? AND active = 1').get(id, pid)) || null;
}

function dealCheckoutInfo(productRow, deal) {
  const manual = cleanStr(deal.description, 600);
  return {
    id: deal.id,
    title: cleanStr(deal.title, 160) || productRow.name,
    description: manual || productRow.short_desc || '',
    deal_description: manual,
    original_price_cents: productRow.price_cents,
    deal_price_cents: deal.deal_price_cents,
    discount_badge: effectiveDealBadge({ original_price_cents: productRow.price_cents, deal_price_cents: deal.deal_price_cents, discount_badge: deal.discount_badge }),
    is_featured: !!deal.is_featured,
    sort_order: deal.sort_order
  };
}

function serializePublicDeal(row) {
  const title = cleanStr(row.title, 160) || row.product_name;
  const overrideDesc = String(row.description == null ? '' : row.description).trim().slice(0, 600);
  const description = overrideDesc || row.product_short_desc || '';
  const original = Number(row.original_price_cents) || 0;
  const dealPrice = Number(row.deal_price_cents) || 0;
  const saved = Math.max(0, original - dealPrice);
  const pct = original > 0 && dealPrice < original ? Math.max(1, Math.round((saved * 100) / original)) : 0;
  const badge = effectiveDealBadge(row);
  const stock = Number(row.stock) || 0;
  return {
    id: row.product_id,
    deal_id: row.id,
    product_id: row.product_id,
    name: title,
    product_name: row.product_name,
    slug: row.product_slug,
    emoji: row.product_emoji,
    image_url: row.product_image_url,
    category_id: row.product_category_id,
    category: row.category_name,
    category_slug: row.category_slug,
    subcategory_id: row.product_subcategory_id,
    subcategory: row.subcategory_name || '',
    subcategory_slug: row.subcategory_slug || '',
    short_desc: description,
    description,
    product_short_desc: row.product_short_desc || '',
    price_cents: original,
    original_price_cents: original,
    final_cents: dealPrice,
    deal_price_cents: dealPrice,
    saved_cents: saved,
    discount_percent: pct,
    discount_badge: badge,
    format: row.product_format,
    warranty: row.product_warranty,
    region: row.product_region,
    delivery: row.product_delivery,
    is_instant: true,
    is_featured: !!row.is_featured,
    is_active: true,
    is_special_only: !!row.product_special_only,
    sort_order: row.sort_order,
    stock,
    in_stock: stock > 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
    path: productPath(row),
    deal: {
      id: row.id,
      product_id: row.product_id,
      title,
      description: overrideDesc,
      original_price_cents: original,
      deal_price_cents: dealPrice,
      discount_badge: badge,
      is_featured: !!row.is_featured,
      sort_order: row.sort_order,
      active: true
    }
  };
}

function serializeAdminDeal(row) {
  const original = Number(row.original_price_cents) || 0;
  const dealPrice = Number(row.deal_price_cents) || 0;
  const pct = original > 0 && dealPrice < original ? Math.max(1, Math.round(((original - dealPrice) * 100) / original)) : 0;
  const mktDiscount = Math.max(0, Math.min(90, Number(row.product_discount_percent) || 0));
  const productFinal = mktDiscount ? Math.round(original * (100 - mktDiscount) / 100) : original;
  const title = cleanStr(row.title, 160);
  return {
    id: row.id,
    product_id: row.product_id,
    product_name: row.product_name,
    product_slug: row.product_slug,
    product_path: productPath(row),
    product_active: !!row.product_active,
    is_special_only: !!row.product_special_only,
    product_emoji: row.product_emoji,
    image_url: row.product_image_url,
    category: row.category_name,
    subcategory: row.subcategory_name || '',
    stock: Number(row.stock) || 0,
    warranty: row.product_warranty,
    original_price_cents: original,
    marketplace_final_cents: productFinal,
    product_discount_percent: Number(row.product_discount_percent) || 0,
    title,
    effective_title: title || row.product_name,
    description: String(row.description == null ? '' : row.description),
    effective_description: String(row.description == null ? '' : row.description).trim() || row.product_short_desc || '',
    deal_price_cents: dealPrice,
    discount_percent: pct,
    discount_badge: effectiveDealBadge(row),
    badge_is_custom: !!cleanStr(row.discount_badge, 40),
    is_featured: !!row.is_featured,
    sort_order: row.sort_order,
    active: !!row.active,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

module.exports = {
  DEAL_SELECT,
  autoDiscountBadge,
  effectiveDealBadge,
  activeDealForProduct,
  resolveActiveDeal,
  dealCheckoutInfo,
  serializePublicDeal,
  serializeAdminDeal
};

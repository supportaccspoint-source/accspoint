// Shared product validation and creation helpers used by Admin -> Products and Admin -> Special Deals.
'use strict';
const { HttpError, nowIso, slugify, cleanStr, toCents, parseBool } = require('./util');

function safeAssetUrl(v) {
  const s = cleanStr(v, 500);
  if (!s) return '';
  if (/^\/uploads\/[A-Za-z0-9_.-]+$/.test(s)) return s;
  if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) return s;
  throw new HttpError(400, 'Image URL must be an uploaded /uploads/ file or a valid http(s) URL.');
}

function cleanMultiline(v, max) {
  return String(v == null ? '' : v).replace(/\0/g, '').replace(/\r\n?/g, '\n').trim().slice(0, max);
}

function parseKeyInput(input) {
  const arr = Array.isArray(input) ? input : String(input == null ? '' : input).split(/\r?\n/);
  const out = [];
  for (const raw of arr) {
    const v = String(raw == null ? '' : raw).trim();
    if (!v) continue;
    if (v.length > 500) throw new HttpError(400, 'A key exceeds the 500 character limit.');
    out.push(v);
  }
  return out;
}

async function ensureCategory(db, name) {
  const now = nowIso();
  let row = await db.prepare('SELECT * FROM categories WHERE LOWER(name) = LOWER(?)').get(name);
  if (row) return row;
  let slug = slugify(name), candidate = slug, i = 2;
  while (await db.prepare('SELECT 1 FROM categories WHERE slug = ?').get(candidate)) candidate = slug + '-' + (i++);
  const so = (await db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM categories').get()).n;
  const id = (await db.prepare('INSERT INTO categories (name, slug, sort_order, created_at) VALUES (?,?,?,?)').run(name, candidate, so, now)).lastInsertRowid;
  return db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
}

async function ensureSubcategory(db, categoryId, name) {
  const now = nowIso();
  let row = await db.prepare('SELECT * FROM subcategories WHERE category_id = ? AND LOWER(name) = LOWER(?)').get(categoryId, name);
  if (row) return row;
  let slug = slugify(name), candidate = slug, i = 2;
  while (await db.prepare('SELECT 1 FROM subcategories WHERE category_id = ? AND slug = ?').get(categoryId, candidate)) candidate = slug + '-' + (i++);
  const so = (await db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM subcategories WHERE category_id = ?').get(categoryId)).n;
  const id = (await db.prepare('INSERT INTO subcategories (category_id, name, slug, sort_order, created_at) VALUES (?,?,?,?,?)').run(categoryId, name, candidate, so, now)).lastInsertRowid;
  return db.prepare('SELECT * FROM subcategories WHERE id = ?').get(id);
}

async function validateProductPayload(db, body, existingId, existingRow) {
  const pick = (camel, snake) => {
    if (body[camel] !== undefined) return body[camel];
    if (body[snake] !== undefined) return body[snake];
    return undefined;
  };
  const name = cleanStr(body.name, 160);
  if (name.length < 3) throw new HttpError(400, 'Product name must be at least 3 characters.');
  // category
  let category;
  if (body.categoryId) {
    category = await db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(body.categoryId));
    if (!category) throw new HttpError(400, 'Selected category does not exist.');
  } else if (cleanStr(body.categoryName, 80)) {
    category = await ensureCategory(db, cleanStr(body.categoryName, 80));
  } else throw new HttpError(400, 'Category is required.');
  // subcategory
  let subcategory = null;
  if (body.subcategoryId) {
    subcategory = await db.prepare('SELECT * FROM subcategories WHERE id = ?').get(Number(body.subcategoryId));
    if (!subcategory) throw new HttpError(400, 'Selected subcategory does not exist.');
    if (subcategory.category_id !== category.id) throw new HttpError(400, 'Subcategory must belong to the selected category.');
  } else if (cleanStr(body.subcategoryName, 80)) {
    subcategory = await ensureSubcategory(db, category.id, cleanStr(body.subcategoryName, 80));
  }
  const slug = slugify(body.slug || name).slice(0, 90);
  if (slug.length < 2) throw new HttpError(400, 'Slug is invalid.');
  const clash = existingId
    ? await db.prepare('SELECT id FROM products WHERE slug = ? AND id != ?').get(slug, existingId)
    : await db.prepare('SELECT id FROM products WHERE slug = ?').get(slug);
  if (clash) throw new HttpError(409, 'Slug "' + slug + '" is already used by another product.');
  let priceCents;
  if (body.price_cents !== undefined && body.price === undefined) priceCents = parseInt(body.price_cents, 10);
  else priceCents = toCents(body.price, { allowZero: false });
  if (!Number.isFinite(priceCents) || priceCents <= 0) throw new HttpError(400, 'Enter a valid price greater than 0 (max 2 decimals).');
  if (priceCents > 100000000) throw new HttpError(400, 'Price is too large.');
  const discount = Math.max(0, Math.min(90, parseInt(body.discountPercent, 10) || 0));
  const emoji = Array.from(cleanStr(body.emoji || '📦', 16)).slice(0, 4).join('') || '📦';
  const imageUrl = safeAssetUrl(body.imageUrl);
  const shortDesc = cleanStr(body.shortDesc, 600);
  const fullDesc = String(body.fullDesc == null ? '' : body.fullDesc).replace(/\0/g, '').slice(0, 120000);
  const descIsCode = parseBool(body.descIsCode) ? 1 : 0;
  const format = cleanStr(body.format || 'KEY', 40) || 'KEY';
  const warrantyRaw = body.warranty !== undefined ? body.warranty : pick('warrantyDuration', 'warranty_duration');
  const warranty = cleanStr(warrantyRaw || '30 Days', 40) || '30 Days';
  const region = cleanStr(body.region || 'Global', 40) || 'Global';
  const delivery = cleanStr(body.delivery || 'Instant', 40) || 'Instant';
  const wcEnabledRaw = pick('warrantyCustomEnabled', 'warranty_custom_enabled');
  const wcHeadingRaw = pick('warrantyHeading', 'warranty_heading');
  const wcMessageRaw = pick('warrantyMessage', 'warranty_message');
  const wcInstrRaw = pick('warrantyInstructions', 'warranty_instructions');
  const wcKeyRaw = pick('warrantyKeySecurity', 'warranty_key_security');
  const wcReplRaw = pick('warrantyReplacement', 'warranty_replacement');
  const prev = existingRow || {};
  const warrantyCustomEnabled = wcEnabledRaw === undefined ? (prev.warranty_custom_enabled ? 1 : 0) : (parseBool(wcEnabledRaw) ? 1 : 0);
  const warrantyHeading = wcHeadingRaw === undefined ? (prev.warranty_heading || '') : cleanMultiline(wcHeadingRaw, 160);
  const warrantyMessage = wcMessageRaw === undefined ? (prev.warranty_message || '') : cleanMultiline(wcMessageRaw, 2000);
  const warrantyInstructions = wcInstrRaw === undefined ? (prev.warranty_instructions || '') : cleanMultiline(wcInstrRaw, 2000);
  const warrantyKeySecurity = wcKeyRaw === undefined ? (prev.warranty_key_security || '') : cleanMultiline(wcKeyRaw, 1000);
  const warrantyReplacement = wcReplRaw === undefined ? (prev.warranty_replacement || '') : cleanMultiline(wcReplRaw, 1000);
  return {
    category, subcategory, name, slug, emoji, image_url: imageUrl, price_cents: priceCents, discount_percent: discount,
    short_desc: shortDesc, full_desc: fullDesc, desc_is_code: descIsCode, format, warranty, region, delivery,
    warranty_custom_enabled: warrantyCustomEnabled, warranty_heading: warrantyHeading, warranty_message: warrantyMessage,
    warranty_instructions: warrantyInstructions, warranty_key_security: warrantyKeySecurity, warranty_replacement: warrantyReplacement,
    is_instant: body.isInstant === undefined ? 1 : (parseBool(body.isInstant) ? 1 : 0),
    is_pinned: parseBool(body.isPinned) ? 1 : 0,
    is_featured: parseBool(body.isFeatured) ? 1 : 0,
    is_active: body.isActive === undefined ? 1 : (parseBool(body.isActive) ? 1 : 0)
  };
}

// Insert a product row + deduplicated initial keys. Call inside a transaction when paired with other writes.
async function insertProduct(db, data, { isSpecialOnly = false, now = nowIso(), initialKeys = [] } = {}) {
  const sort = (await db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM products').get()).n;
  const info = await db.prepare(`INSERT INTO products (category_id, subcategory_id, name, slug, emoji, image_url, price_cents, discount_percent, short_desc, full_desc, desc_is_code, format, warranty, warranty_custom_enabled, warranty_heading, warranty_message, warranty_instructions, warranty_key_security, warranty_replacement, region, delivery, is_instant, is_pinned, is_featured, is_active, is_special_only, sort_order, created_at, updated_at)
    VALUES (@category_id,@subcategory_id,@name,@slug,@emoji,@image_url,@price_cents,@discount_percent,@short_desc,@full_desc,@desc_is_code,@format,@warranty,@warranty_custom_enabled,@warranty_heading,@warranty_message,@warranty_instructions,@warranty_key_security,@warranty_replacement,@region,@delivery,@is_instant,@is_pinned,@is_featured,@is_active,@is_special_only,@sort_order,@created_at,@updated_at)`)
    .run({ ...data, category_id: data.category.id, subcategory_id: data.subcategory ? data.subcategory.id : null, is_special_only: isSpecialOnly ? 1 : 0, sort_order: sort, created_at: now, updated_at: now });
  const pid = info.lastInsertRowid;
  const insKey = db.prepare("INSERT INTO product_keys (product_id, value, status, created_at, updated_at) VALUES (?,?, 'UNSOLD', ?, ?)");
  const seen = new Set();
  for (const k of initialKeys) { if (seen.has(k)) continue; seen.add(k); await insKey.run(pid, k, now, now); }
  return { id: pid, keys_added: seen.size };
}

module.exports = {
  safeAssetUrl,
  cleanMultiline,
  parseKeyInput,
  ensureCategory,
  ensureSubcategory,
  validateProductPayload,
  insertProduct
};

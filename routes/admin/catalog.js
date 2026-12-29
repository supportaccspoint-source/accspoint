'use strict';
const express = require('express');
const { PRODUCT_SELECT, serializeProduct } = require('../../lib/pricing');
const { audit } = require('../../lib/audit');
const { upload, saveImage, readTextFile, parseKeysFromText } = require('../../lib/upload');
const { safeAssetUrl, cleanMultiline, parseKeyInput, ensureCategory, ensureSubcategory, validateProductPayload, insertProduct } = require('../../lib/products');
const { HttpError, nowIso, slugify, cleanStr, escapeLike, toCents, centsFromNumber, pageParams, pageMeta, parseBool, toCsv } = require('../../lib/util');

function makeCatalogRouter({ db }) {
  const router = express.Router();

  // ======================= UPLOADS =======================
  router.post('/upload', (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) return next(new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? 'File is too large.' : (err.message || 'Upload failed.')));
      try {
        const type = String((req.query || {}).type || 'image');
        if (!req.file) throw new HttpError(400, 'No file uploaded. Choose a file first.');
        if (type === 'image') {
          const out = saveImage(req.file);
          return res.status(201).json({ url: out.url, mime: out.mime, size: out.size });
        }
        if (type === 'keys' || type === 'text') {
          const t = readTextFile(req.file);
          const parsed = parseKeysFromText(t.text, t.ext);
          return res.json({ keys: parsed.keys, count: parsed.keys.length, skipped: parsed.skipped });
        }
        throw new HttpError(400, 'Unknown upload type.');
      } catch (e) { next(e); }
    });
  });

  // ======================= PRODUCTS =======================
  function productStats() {
    const p = db.prepare('SELECT COUNT(*) total, SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) active FROM products').get();
    const k = db.prepare(`SELECT
        SUM(CASE WHEN status = 'UNSOLD' THEN 1 ELSE 0 END) unsold,
        SUM(CASE WHEN status = 'HOLD' THEN 1 ELSE 0 END) hold,
        SUM(CASE WHEN status = 'SOLD' THEN 1 ELSE 0 END) sold FROM product_keys`).get();
    const out = db.prepare("SELECT COUNT(*) c FROM products p WHERE p.is_active = 1 AND (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') = 0").get().c;
    const low = db.prepare("SELECT COUNT(*) c FROM products p WHERE p.is_active = 1 AND (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') BETWEEN 1 AND 2").get().c;
    const inv = db.prepare(`SELECT COALESCE(SUM(CAST(p.price_cents * (100 - p.discount_percent) / 100 AS INTEGER)), 0) v
      FROM product_keys k JOIN products p ON p.id = k.product_id WHERE k.status = 'UNSOLD'`).get().v;
    return { total_products: p.total || 0, active_products: p.active || 0, inactive_products: (p.total || 0) - (p.active || 0), out_of_stock: out, low_stock: low, unsold_keys: k.unsold || 0, hold_keys: k.hold || 0, sold_keys: k.sold || 0, inventory_value_cents: inv };
  }

  function productForAdmin(id) {
    const row = db.prepare(PRODUCT_SELECT + ' WHERE p.id = ?').get(Number(id));
    return row ? serializeProduct(row, { admin: true }) : null;
  }

  router.get('/products', (req, res) => {
    const q = req.query || {};
    const { page, limit, offset } = pageParams(q, 10, 100);
    const where = ['1=1'];
    const params = [];
    const search = cleanStr(q.search, 100);
    if (search) {
      const l = '%' + escapeLike(search) + '%';
      where.push("(p.name LIKE ? ESCAPE '\\' OR p.slug LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')");
      params.push(l, l, l);
    }
    if (q.category && q.category !== 'ALL' && q.category !== 'all') { where.push('c.slug = ?'); params.push(String(q.category)); }
    if (q.subcategory && q.subcategory !== 'ALL' && q.subcategory !== 'all') { where.push('s.slug = ?'); params.push(String(q.subcategory)); }
    if (q.status === 'active') where.push('p.is_active = 1');
    else if (q.status === 'inactive') where.push('p.is_active = 0');
    if (q.stock === 'out') where.push("(SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') = 0");
    else if (q.stock === 'low') where.push("(SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') BETWEEN 1 AND 2");
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = db.prepare('SELECT COUNT(*) c FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN subcategories s ON s.id = p.subcategory_id ' + whereSql).get(...params).c;
    const orders = { default: 'p.sort_order ASC, p.id ASC', newest: 'p.created_at DESC, p.id DESC', stock_asc: 'stock ASC, p.sort_order ASC', stock_desc: 'stock DESC, p.sort_order ASC', price_asc: 'p.price_cents ASC', price_desc: 'p.price_cents DESC', name: 'p.name COLLATE NOCASE ASC' };
    const orderSql = orders[String(q.sort || 'default')] || orders.default;
    const rows = db.prepare(PRODUCT_SELECT + ' ' + whereSql + ' ORDER BY ' + orderSql + ' LIMIT ? OFFSET ?').all(...params, limit, offset);
    res.json({ products: rows.map((r) => serializeProduct(r, { admin: true })), pagination: pageMeta(total, page, limit), stats: productStats() });
  });

  router.post('/products/bulk', (req, res, next) => {
    try {
      const body = req.body || {};
      const action = String(body.action || '').toLowerCase();
      if (!['activate', 'deactivate'].includes(action)) throw new HttpError(400, 'Unknown bulk action.');
      const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map((n) => parseInt(n, 10)).filter((n) => Number.isInteger(n) && n > 0))] : [];
      if (!ids.length) throw new HttpError(400, 'Select at least one product.');
      const tx = db.transaction(() => {
        const stmt = db.prepare('UPDATE products SET is_active = ?, updated_at = ? WHERE id = ?');
        let changed = 0;
        for (const id of ids) changed += stmt.run(action === 'activate' ? 1 : 0, nowIso(), id).changes;
        audit(db, req, 'PRODUCT_BULK', { target: action.toUpperCase(), details: { ids, changed } });
        return changed;
      });
      const changed = tx();
      res.json({ changed, message: changed + ' product(s) ' + (action === 'activate' ? 'activated' : 'deactivated') + '.' });
    } catch (e) { next(e); }
  });

  router.get('/products/:id', (req, res, next) => {
    try {
      const p = productForAdmin(req.params.id);
      if (!p) throw new HttpError(404, 'Product not found.');
      res.json({ product: p });
    } catch (e) { next(e); }
  });

  router.post('/products', (req, res, next) => {
    try {
      const body = req.body || {};
      const now = nowIso();
      const create = db.transaction(() => {
        const data = validateProductPayload(db, body, null, null);
        const initialKeys = parseKeyInput(body.initialKeys || body.keys || '');
        const out = insertProduct(db, data, { isSpecialOnly: false, now, initialKeys });
        audit(db, req, 'PRODUCT_CREATE', { target: 'PRODUCT:' + out.id, details: { name: data.name, price_cents: data.price_cents, keys_added: out.keys_added } });
        return out;
      });
      const out = create();
      res.status(201).json({ product: productForAdmin(out.id), keys_added: out.keys_added, message: 'Product created.' });
    } catch (e) { next(e); }
  });

  router.put('/products/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
      if (!existing) throw new HttpError(404, 'Product not found.');
      const data = validateProductPayload(db, req.body || {}, id, existing);
      db.prepare(`UPDATE products SET category_id=@category_id, subcategory_id=@subcategory_id, name=@name, slug=@slug, emoji=@emoji, image_url=@image_url, price_cents=@price_cents, discount_percent=@discount_percent, short_desc=@short_desc, full_desc=@full_desc, desc_is_code=@desc_is_code, format=@format, warranty=@warranty, warranty_custom_enabled=@warranty_custom_enabled, warranty_heading=@warranty_heading, warranty_message=@warranty_message, warranty_instructions=@warranty_instructions, warranty_key_security=@warranty_key_security, warranty_replacement=@warranty_replacement, region=@region, delivery=@delivery, is_instant=@is_instant, is_pinned=@is_pinned, is_featured=@is_featured, is_active=@is_active, updated_at=@updated_at WHERE id=@id`)
        .run({ ...data, category_id: data.category.id, subcategory_id: data.subcategory ? data.subcategory.id : null, updated_at: nowIso(), id });
      audit(db, req, 'PRODUCT_UPDATE', { target: 'PRODUCT:' + id, details: { name: data.name, slug: data.slug, price_cents: data.price_cents, discount_percent: data.discount_percent } });
      res.json({ product: productForAdmin(id), message: 'Product updated.' });
    } catch (e) { next(e); }
  });

  router.delete('/products/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
      if (!existing) throw new HttpError(404, 'Product not found.');
      const orders = db.prepare('SELECT COUNT(*) c FROM orders WHERE product_id = ?').get(id).c;
      const sold = db.prepare("SELECT COUNT(*) c FROM product_keys WHERE product_id = ? AND status = 'SOLD'").get(id).c;
      if (orders > 0 || sold > 0) throw new HttpError(409, 'This product has order history and cannot be deleted. Set it to Draft/Inactive instead.');
      db.prepare('DELETE FROM products WHERE id = ?').run(id);
      audit(db, req, 'PRODUCT_DELETE', { target: 'PRODUCT:' + id, details: { name: existing.name } });
      res.json({ ok: true, message: 'Product deleted.' });
    } catch (e) { next(e); }
  });

  router.post('/products/:id/reorder', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const direction = String((req.body || {}).direction || '');
      if (!['top', 'up', 'down', 'bottom'].includes(direction)) throw new HttpError(400, 'Unknown reorder direction.');
      const tx = db.transaction(() => {
        const ids = db.prepare('SELECT id FROM products ORDER BY sort_order ASC, id ASC').all().map((r) => r.id);
        const idx = ids.indexOf(id);
        if (idx === -1) throw new HttpError(404, 'Product not found.');
        ids.splice(idx, 1);
        let target = idx;
        if (direction === 'top') target = 0;
        else if (direction === 'bottom') target = ids.length;
        else if (direction === 'up') target = Math.max(0, idx - 1);
        else target = Math.min(ids.length, idx + 1);
        ids.splice(target, 0, id);
        const upd = db.prepare('UPDATE products SET sort_order = ? WHERE id = ?');
        ids.forEach((pid, i) => upd.run(i, pid));
        audit(db, req, 'PRODUCT_REORDER', { target: 'PRODUCT:' + id, details: { direction } });
      });
      tx();
      res.json({ ok: true, message: 'Order updated.' });
    } catch (e) { next(e); }
  });

  // ======================= PRODUCT KEYS =======================
  function keyCounts(productId) {
    const rows = db.prepare('SELECT status, COUNT(*) c FROM product_keys WHERE product_id = ? GROUP BY status').all(productId);
    const out = { ALL: 0, UNSOLD: 0, HOLD: 0, SOLD: 0 };
    rows.forEach((r) => { out[r.status] = r.c; out.ALL += r.c; });
    return out;
  }

  router.get('/products/:id/keys', (req, res, next) => {
    try {
      const productId = Number(req.params.id);
      const product = db.prepare('SELECT id, name, emoji, image_url FROM products WHERE id = ?').get(productId);
      if (!product) throw new HttpError(404, 'Product not found.');
      const { page, limit, offset } = pageParams(req.query, 20, 200);
      const status = String((req.query || {}).status || 'ALL').toUpperCase();
      const search = cleanStr((req.query || {}).search, 100);
      const where = ['k.product_id = ?'];
      const params = [productId];
      if (['UNSOLD', 'HOLD', 'SOLD'].includes(status)) { where.push('k.status = ?'); params.push(status); }
      if (search) { const l = '%' + escapeLike(search) + '%'; where.push("(k.value LIKE ? ESCAPE '\\' OR o.order_code LIKE ? ESCAPE '\\')"); params.push(l, l); }
      const whereSql = 'WHERE ' + where.join(' AND ');
      const base = 'FROM product_keys k LEFT JOIN orders o ON o.id = k.order_id ' + whereSql;
      const total = db.prepare('SELECT COUNT(*) c ' + base).get(...params).c;
      const rows = db.prepare('SELECT k.id, k.product_id, k.value, k.status, k.order_id, k.created_at, k.updated_at, o.order_code, o.user_id AS order_user_id ' + base + ' ORDER BY CASE k.status WHEN \'UNSOLD\' THEN 0 WHEN \'HOLD\' THEN 1 ELSE 2 END, k.id DESC LIMIT ? OFFSET ?').all(...params, limit, offset);
      res.json({ product, keys: rows, counts: keyCounts(productId), pagination: pageMeta(total, page, limit) });
    } catch (e) { next(e); }
  });

  router.post('/products/:id/keys', (req, res, next) => {
    try {
      const productId = Number(req.params.id);
      const product = db.prepare('SELECT id, name FROM products WHERE id = ?').get(productId);
      if (!product) throw new HttpError(404, 'Product not found.');
      const body = req.body || {};
      const incoming = parseKeyInput(Array.isArray(body.keys) ? body.keys : (body.text != null ? body.text : body.keys || ''));
      if (!incoming.length) throw new HttpError(400, 'Add at least one key.');
      if (incoming.length > 5000) throw new HttpError(400, 'Add at most 5000 keys at once.');
      const now = nowIso();
      const tx = db.transaction(() => {
        const existing = new Set(db.prepare('SELECT value FROM product_keys WHERE product_id = ?').all(productId).map((r) => r.value));
        const ins = db.prepare("INSERT INTO product_keys (product_id, value, status, created_at, updated_at) VALUES (?,?, 'UNSOLD', ?, ?)");
        let added = 0, skipped = 0;
        for (const k of incoming) {
          if (existing.has(k)) { skipped++; continue; }
          existing.add(k); ins.run(productId, k, now, now); added++;
        }
        audit(db, req, 'KEYS_ADD', { target: 'PRODUCT:' + productId, details: { added, skipped } });
        return { added, skipped };
      });
      const out = tx();
      res.status(201).json({ ...out, counts: keyCounts(productId), message: 'Added ' + out.added + ' key(s)' + (out.skipped ? ', skipped ' + out.skipped + ' duplicate(s).' : '.') });
    } catch (e) { next(e); }
  });

  router.get('/products/:id/keys/export', (req, res, next) => {
    try {
      const productId = Number(req.params.id);
      const product = db.prepare('SELECT id, name FROM products WHERE id = ?').get(productId);
      if (!product) throw new HttpError(404, 'Product not found.');
      const status = String((req.query || {}).status || 'ALL').toUpperCase();
      const params = [productId];
      let sql = 'SELECT k.id, k.value, k.status, k.order_id, o.order_code, k.created_at, k.updated_at FROM product_keys k LEFT JOIN orders o ON o.id = k.order_id WHERE k.product_id = ?';
      if (['UNSOLD', 'HOLD', 'SOLD'].includes(status)) { sql += ' AND k.status = ?'; params.push(status); }
      sql += ' ORDER BY k.id ASC';
      const rows = db.prepare(sql).all(...params);
      const csv = toCsv(['id', 'key', 'status', 'order_code', 'created_at', 'updated_at'], rows.map((r) => [r.id, r.value, r.status, r.order_code || '', r.created_at, r.updated_at]));
      const fname = 'keys-' + slugify(product.name) + '-' + status.toLowerCase() + '.csv';
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="' + fname + '"');
      res.send(csv);
    } catch (e) { next(e); }
  });

  router.post('/keys/bulk', (req, res, next) => {
    try {
      const body = req.body || {};
      const action = String(body.action || '').toLowerCase();
      if (!['hold', 'unsold', 'delete'].includes(action)) throw new HttpError(400, 'Unknown bulk action.');
      const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map((n) => parseInt(n, 10)).filter((n) => Number.isInteger(n) && n > 0))] : [];
      if (!ids.length) throw new HttpError(400, 'Select at least one key.');
      if (ids.length > 5000) throw new HttpError(400, 'Too many keys selected.');
      const now = nowIso();
      const tx = db.transaction(() => {
        let changed = 0, skipped = 0;
        const get = db.prepare('SELECT * FROM product_keys WHERE id = ?');
        for (const id of ids) {
          const k = get.get(id);
          if (!k) { skipped++; continue; }
          if (action === 'delete') {
            if (k.status === 'SOLD' || k.order_id) { skipped++; continue; }
            db.prepare('DELETE FROM product_keys WHERE id = ?').run(id); changed++;
          } else if (action === 'hold') {
            if (k.status === 'SOLD') { skipped++; continue; }
            if (k.status !== 'HOLD') { db.prepare("UPDATE product_keys SET status = 'HOLD', updated_at = ? WHERE id = ?").run(now, id); changed++; }
          } else if (action === 'unsold') {
            if (k.status === 'SOLD') { skipped++; continue; }
            if (k.status !== 'UNSOLD') { db.prepare("UPDATE product_keys SET status = 'UNSOLD', updated_at = ? WHERE id = ?").run(now, id); changed++; }
          }
        }
        audit(db, req, 'KEYS_BULK', { target: action.toUpperCase(), details: { requested: ids.length, changed, skipped } });
        return { changed, skipped };
      });
      const out = tx();
      res.json({ ...out, message: action === 'delete' ? 'Deleted ' + out.changed + ' key(s).' : 'Updated ' + out.changed + ' key(s).' + (out.skipped ? ' ' + out.skipped + ' skipped.' : '') });
    } catch (e) { next(e); }
  });

  // ======================= CATEGORIES =======================
  function categoryTree() {
    const cats = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all();
    const subs = db.prepare('SELECT * FROM subcategories ORDER BY sort_order ASC, name ASC').all();
    const counts = db.prepare('SELECT category_id, subcategory_id, COUNT(*) c FROM products GROUP BY category_id, subcategory_id').all();
    const catCount = new Map(), subCount = new Map();
    counts.forEach((r) => { catCount.set(r.category_id, (catCount.get(r.category_id) || 0) + r.c); if (r.subcategory_id) subCount.set(r.subcategory_id, (subCount.get(r.subcategory_id) || 0) + r.c); });
    return cats.map((c) => ({ id: c.id, name: c.name, slug: c.slug, product_count: catCount.get(c.id) || 0, subcategories: subs.filter((s) => s.category_id === c.id).map((s) => ({ id: s.id, name: s.name, slug: s.slug, product_count: subCount.get(s.id) || 0 })) }));
  }

  router.get('/categories', (req, res) => { res.json({ categories: categoryTree() }); });

  router.post('/categories/bulk', (req, res, next) => {
    try {
      const text = String((req.body || {}).text || '');
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) throw new HttpError(400, 'Enter at least one line like "Category > Subcategory".');
      if (lines.length > 300) throw new HttpError(400, 'Too many lines (max 300).');
      let newCats = 0, newSubs = 0, skipped = 0;
      const tx = db.transaction(() => {
        for (const line of lines) {
          const parts = line.split('>').map((p) => cleanStr(p, 80)).filter(Boolean);
          if (!parts.length) { skipped++; continue; }
          const catSlug = slugify(parts[0]);
          let cat = db.prepare('SELECT * FROM categories WHERE slug = ? OR name = ? COLLATE NOCASE').get(catSlug, parts[0]);
          if (!cat) { cat = ensureCategory(db, parts[0]); newCats++; }
          if (parts[1]) {
            const subSlug = slugify(parts[1]);
            let sub = db.prepare('SELECT * FROM subcategories WHERE category_id = ? AND (slug = ? OR name = ? COLLATE NOCASE)').get(cat.id, subSlug, parts[1]);
            if (!sub) { ensureSubcategory(db, cat.id, parts[1]); newSubs++; } else skipped++;
          } else if (cat) skipped++;
        }
        audit(db, req, 'CATEGORIES_BULK', { target: 'CATEGORIES', details: { lines: lines.length, newCats, newSubs, skipped } });
      });
      tx();
      res.status(201).json({ created_categories: newCats, created_subcategories: newSubs, skipped, categories: categoryTree(), message: 'Added ' + newCats + ' category(ies) and ' + newSubs + ' subcategory(ies).' });
    } catch (e) { next(e); }
  });

  router.post('/categories', (req, res, next) => {
    try {
      const name = cleanStr((req.body || {}).name, 80);
      if (name.length < 2) throw new HttpError(400, 'Category name must be at least 2 characters.');
      const slug = slugify(name);
      if (db.prepare('SELECT 1 FROM categories WHERE slug = ? OR name = ? COLLATE NOCASE').get(slug, name)) throw new HttpError(409, 'That category already exists.');
      const cat = ensureCategory(db, name);
      audit(db, req, 'CATEGORY_CREATE', { target: 'CATEGORY:' + cat.id, details: { name } });
      res.status(201).json({ category: { id: cat.id, name: cat.name, slug: cat.slug, product_count: 0, subcategories: [] }, categories: categoryTree() });
    } catch (e) { next(e); }
  });

  router.put('/categories/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
      if (!cat) throw new HttpError(404, 'Category not found.');
      const name = cleanStr((req.body || {}).name, 80);
      if (name.length < 2) throw new HttpError(400, 'Category name must be at least 2 characters.');
      const slug = slugify(name);
      if (db.prepare('SELECT 1 FROM categories WHERE (slug = ? OR name = ? COLLATE NOCASE) AND id != ?').get(slug, name, id)) throw new HttpError(409, 'Another category already uses that name.');
      db.prepare('UPDATE categories SET name = ?, slug = ? WHERE id = ?').run(name, slug, id);
      audit(db, req, 'CATEGORY_UPDATE', { target: 'CATEGORY:' + id, details: { name } });
      res.json({ categories: categoryTree(), message: 'Category updated.' });
    } catch (e) { next(e); }
  });

  router.delete('/categories/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
      if (!cat) throw new HttpError(404, 'Category not found.');
      const used = db.prepare('SELECT COUNT(*) c FROM products WHERE category_id = ?').get(id).c;
      if (used > 0) throw new HttpError(409, 'Cannot delete "' + cat.name + '": ' + used + ' product(s) still use it.');
      db.prepare('DELETE FROM categories WHERE id = ?').run(id);
      audit(db, req, 'CATEGORY_DELETE', { target: 'CATEGORY:' + id, details: { name: cat.name } });
      res.json({ ok: true, categories: categoryTree(), message: 'Category deleted.' });
    } catch (e) { next(e); }
  });

  router.post('/categories/:id/subcategories', (req, res, next) => {
    try {
      const catId = Number(req.params.id);
      const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(catId);
      if (!cat) throw new HttpError(404, 'Category not found.');
      const name = cleanStr((req.body || {}).name, 80);
      if (name.length < 2) throw new HttpError(400, 'Subcategory name must be at least 2 characters.');
      if (db.prepare('SELECT 1 FROM subcategories WHERE category_id = ? AND (slug = ? OR name = ? COLLATE NOCASE)').get(catId, slugify(name), name)) throw new HttpError(409, 'That subcategory already exists in this category.');
      const sub = ensureSubcategory(db, catId, name);
      audit(db, req, 'SUBCATEGORY_CREATE', { target: 'SUBCATEGORY:' + sub.id, details: { name, category: cat.name } });
      res.status(201).json({ categories: categoryTree(), message: 'Subcategory added.' });
    } catch (e) { next(e); }
  });

  router.put('/subcategories/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const sub = db.prepare('SELECT * FROM subcategories WHERE id = ?').get(id);
      if (!sub) throw new HttpError(404, 'Subcategory not found.');
      const name = cleanStr((req.body || {}).name, 80);
      if (name.length < 2) throw new HttpError(400, 'Subcategory name must be at least 2 characters.');
      const slug = slugify(name);
      if (db.prepare('SELECT 1 FROM subcategories WHERE category_id = ? AND (slug = ? OR name = ? COLLATE NOCASE) AND id != ?').get(sub.category_id, slug, name, id)) throw new HttpError(409, 'Another subcategory already uses that name.');
      db.prepare('UPDATE subcategories SET name = ?, slug = ? WHERE id = ?').run(name, slug, id);
      audit(db, req, 'SUBCATEGORY_UPDATE', { target: 'SUBCATEGORY:' + id, details: { name } });
      res.json({ categories: categoryTree(), message: 'Subcategory updated.' });
    } catch (e) { next(e); }
  });

  router.delete('/subcategories/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const sub = db.prepare('SELECT * FROM subcategories WHERE id = ?').get(id);
      if (!sub) throw new HttpError(404, 'Subcategory not found.');
      const used = db.prepare('SELECT COUNT(*) c FROM products WHERE subcategory_id = ?').get(id).c;
      if (used > 0) throw new HttpError(409, 'Cannot delete "' + sub.name + '": ' + used + ' product(s) still use it.');
      db.prepare('DELETE FROM subcategories WHERE id = ?').run(id);
      audit(db, req, 'SUBCATEGORY_DELETE', { target: 'SUBCATEGORY:' + id, details: { name: sub.name } });
      res.json({ ok: true, categories: categoryTree(), message: 'Subcategory deleted.' });
    } catch (e) { next(e); }
  });

  return router;
}

module.exports = { makeCatalogRouter };

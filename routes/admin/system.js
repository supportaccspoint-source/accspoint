'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const { audit } = require('../../lib/audit');
const { makeSettings } = require('../../lib/settings');
const contentLib = require('../../lib/content');
const { HttpError, nowIso, cleanStr, escapeLike, pageParams, pageMeta, toCsv, validDateStr, parseBool } = require('../../lib/util');
const pages = require('../../lib/pages');

function addDay(dateStr) {
  const d = new Date(dateStr + 'T00:00:00.000Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10);
}

function makeSystemRouter({ db, settings }) {
  const router = express.Router();

  // ======================= AUDIT TRAIL =======================
  function auditWhere(q) {
    const where = ['1=1'];
    const params = [];
    const search = cleanStr(q.search, 100);
    if (search) {
      const l = '%' + escapeLike(search) + '%';
      where.push("(actor_email LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\' OR target LIKE ? ESCAPE '\\' OR details LIKE ? ESCAPE '\\' OR ip LIKE ? ESCAPE '\\')");
      params.push(l, l, l, l, l);
    }
    const action = cleanStr(q.action, 60).toUpperCase();
    if (action && action !== 'ALL') { where.push('action = ?'); params.push(action); }
    const status = String(q.status || 'ALL').toUpperCase();
    if (['SUCCESS', 'FAILED'].includes(status)) { where.push('status = ?'); params.push(status); }
    if (validDateStr(q.from)) { where.push('created_at >= ?'); params.push(q.from + 'T00:00:00.000Z'); }
    if (validDateStr(q.to)) { where.push('created_at < ?'); params.push(addDay(q.to) + 'T00:00:00.000Z'); }
    return { whereSql: 'WHERE ' + where.join(' AND '), params, orderSql: q.sort === 'OLDEST' ? 'ORDER BY created_at ASC, id ASC' : 'ORDER BY created_at DESC, id DESC' };
  }

  router.get('/audit', (req, res) => {
    const q = req.query || {};
    const { page, limit, offset } = pageParams(q, 15, 100);
    const { whereSql, params, orderSql } = auditWhere(q);
    const total = db.prepare('SELECT COUNT(*) c FROM audit_logs ' + whereSql).get(...params).c;
    const rows = db.prepare('SELECT id, actor_id, actor_email, action, status, target, details, ip, created_at FROM audit_logs ' + whereSql + ' ' + orderSql + ' LIMIT ? OFFSET ?').all(...params, limit, offset);
    const actions = db.prepare('SELECT DISTINCT action FROM audit_logs ORDER BY action ASC').all().map((r) => r.action);
    res.json({ logs: rows.map((r) => ({ ...r, details: r.details || '' })), actions, pagination: pageMeta(total, page, limit) });
  });

  router.get('/audit/export', (req, res) => {
    const { whereSql, params, orderSql } = auditWhere(req.query || {});
    const rows = db.prepare('SELECT id, created_at, actor_email, action, status, target, details, ip FROM audit_logs ' + whereSql + ' ' + orderSql).all(...params);
    const csv = toCsv(['ID', 'Date', 'Actor', 'Action', 'Status', 'Target', 'Details', 'IP'], rows.map((r) => [r.id, r.created_at, r.actor_email, r.action, r.status, r.target, r.details, r.ip]));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="accspoint-audit-log.csv"');
    res.send(csv);
  });

  // ======================= SETTINGS =======================
  function settingsDto() {
    const s = settings.all();
    const c = contentLib.buildContent(s);
    return {
      settings: {
        site_name: s.site_name || c.footer.brand_name || 'AccsPoint',
        support_email: s.support_email || c.contact.email,
        support_telegram: s.support_telegram || c.contact.telegram,
        ga4_id: s.ga4_id || '',
        gtm_id: s.gtm_id || '',
        meta_pixel_id: s.meta_pixel_id || '',
        trc20_fallback_address: s.trc20_fallback_address || '',
        bep20_fallback_address: s.bep20_fallback_address || '',
        min_deposit: ((parseInt(s.min_deposit_cents, 10) || 100) / 100).toFixed(2),
        min_deposit_cents: parseInt(s.min_deposit_cents, 10) || 100,
        require_manual_approval: s.require_manual_approval !== '0',
        google_client_id: s.google_client_id || '',
        google_oauth_enabled: !!(s.google_client_id || process.env.GOOGLE_CLIENT_ID),
        hero_eyebrow: c.hero.eyebrow,
        hero_eyebrow_enabled: c.hero.eyebrow_enabled,
        hero_heading: c.hero.heading,
        hero_description: c.hero.description,
        hero_stats: c.hero.stats,
        footer_brand_name: c.footer.brand_name,
        footer_description: c.footer.description,
        footer_description_enabled: c.footer.description_enabled,
        footer_logo: c.footer.logo,
        footer_socials: c.footer.socials,
        footer_columns: c.footer.columns,
        contact_heading: c.contact.heading,
        contact_email_enabled: c.contact.email_enabled,
        contact_telegram_enabled: c.contact.telegram_enabled,
        contact_extra_text: c.contact.extra_text,
        contact_extra_enabled: c.contact.extra_enabled,
        contact_phone: c.contact.phone,
        contact_phone_enabled: c.contact.phone_enabled,
        contact_whatsapp: c.contact.whatsapp,
        contact_whatsapp_enabled: c.contact.whatsapp_enabled,
        feature_cards: c.features,
        warranty_heading: c.warranty.heading,
        warranty_heading_enabled: c.warranty.heading_enabled,
        warranty_message: c.warranty.message,
        warranty_message_enabled: c.warranty.message_enabled,
        warranty_key_security: c.warranty.key_security,
        warranty_key_security_enabled: c.warranty.key_security_enabled,
        warranty_replacement: c.warranty.replacement,
        warranty_replacement_enabled: c.warranty.replacement_enabled,
        warranty_support: c.warranty.support,
        warranty_support_enabled: c.warranty.support_enabled
      },
      content: c
    };
  }

  router.get('/settings', (req, res) => { res.json(settingsDto()); });

  router.put('/settings', (req, res, next) => {
    try {
      const b = req.body || {};
      const updates = {};
      const errors = [];
      if (b.ga4_id !== undefined) {
        const v = cleanStr(b.ga4_id, 40).toUpperCase();
        if (v && !/^G-[A-Z0-9]{6,16}$/.test(v)) errors.push('GA4 Measurement ID must match G-XXXXXXXXXX (e.g. G-AP982341KL).');
        updates.ga4_id = v;
      }
      if (b.gtm_id !== undefined) {
        const v = cleanStr(b.gtm_id, 40).toUpperCase();
        if (v && !/^GTM-[A-Z0-9]{4,12}$/.test(v)) errors.push('GTM Container ID must match GTM-XXXXXXX (e.g. GTM-AB12CD3).');
        updates.gtm_id = v;
      }
      if (b.meta_pixel_id !== undefined) {
        const v = cleanStr(b.meta_pixel_id, 40);
        if (v && !/^\d{18,20}$/.test(v)) errors.push('Meta Pixel ID must be 18–20 digits.');
        updates.meta_pixel_id = v;
      }
      if (b.trc20_fallback_address !== undefined) {
        const v = cleanStr(b.trc20_fallback_address, 80);
        if (v && !/^[A-Za-z0-9]{20,64}$/.test(v)) errors.push('TRC20 fallback address must be 20–64 letters/digits (TRON addresses start with T).');
        updates.trc20_fallback_address = v;
      }
      if (b.bep20_fallback_address !== undefined) {
        const v = cleanStr(b.bep20_fallback_address, 80);
        if (v && !/^0x[a-fA-F0-9]{40}$/.test(v)) errors.push('BEP20 fallback address must start with 0x followed by 40 hex characters.');
        updates.bep20_fallback_address = v;
      }
      if (b.min_deposit !== undefined) {
        const cents = Math.round(Number(String(b.min_deposit).replace(/[$,\s]/g, '')) * 100);
        if (!Number.isFinite(cents) || !/^\d+(\.\d{1,2})?$/.test(String(b.min_deposit).trim().replace(/^\$/, '')) || cents < 100 || cents > 10000000) errors.push('Minimum deposit must be a dollar amount between $1.00 and $100,000.00.');
        else updates.min_deposit_cents = String(cents);
      }
      if (b.require_manual_approval !== undefined) updates.require_manual_approval = parseBool(b.require_manual_approval) ? '1' : '0';
      if (b.support_email !== undefined) {
        const v = cleanStr(b.support_email, 190).toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) errors.push('Support email is invalid.');
        updates.support_email = v;
      }
      if (b.support_telegram !== undefined) {
        const v = cleanStr(b.support_telegram, 200);
        if (v && !/^https?:\/\/t\.me\/[A-Za-z0-9_]+$/.test(v)) errors.push('Support Telegram must be a t.me link (https://t.me/username).');
        updates.support_telegram = v;
      }
      if (b.google_client_id !== undefined) {
        const v = cleanStr(b.google_client_id, 200);
        if (v && !/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(v)) errors.push('Google Client ID must end with .apps.googleusercontent.com.');
        updates.google_client_id = v;
      }
      if (b.site_name !== undefined) {
        const v = cleanStr(b.site_name, 60);
        if (v.length < 2) errors.push('Site name must be at least 2 characters.');
        updates.site_name = v;
      }
      const contentUpdates = contentLib.buildSettingsUpdates(b);
      contentUpdates.errors.forEach((e) => errors.push(e));
      Object.assign(updates, contentUpdates.updates);
      if (errors.length) throw new HttpError(400, errors[0], { errors });
      if (!Object.keys(updates).length) throw new HttpError(400, 'Nothing to update.');
      const before = settings.all();
      const changed = [];
      for (const k of Object.keys(updates)) {
        if (String(before[k] == null ? '' : before[k]) !== String(updates[k])) changed.push(k);
        settings.set(k, updates[k]);
      }
      audit(db, req, 'SETTINGS_UPDATE', { target: 'SETTINGS', details: { changed, values: updates } });
      res.json({ ...settingsDto(), changed, message: changed.length ? 'Settings saved.' : 'No changes detected.' });
    } catch (e) { next(e); }
  });

  router.post('/settings/password', (req, res, next) => {
    try {
      const currentPassword = String((req.body || {}).currentPassword || '');
      const newPassword = String((req.body || {}).newPassword || '');
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (!bcrypt.compareSync(currentPassword, row.password_hash)) throw new HttpError(400, 'Current admin password is incorrect.');
      if (newPassword.length < 8 || newPassword.length > 128) throw new HttpError(400, 'New password must be between 8 and 128 characters.');
      if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) throw new HttpError(400, 'New password must include at least one letter and one number.');
      if (newPassword === currentPassword) throw new HttpError(400, 'New password must be different from the current one.');
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(bcrypt.hashSync(newPassword, 10), nowIso(), req.user.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(req.user.id, req.sessionRow ? req.sessionRow.id : 0);
      audit(db, req, 'ADMIN_PASSWORD_CHANGE', { target: 'USER:' + req.user.id });
      res.json({ ok: true, message: 'Admin password updated. Other admin sessions were signed out.' });
    } catch (e) { next(e); }
  });

  // ======================= PAGES MANAGER =======================
  function pageDto(row) {
    if (!row) return null;
    return {
      id: row.id, slug: row.slug, title: row.title, content: row.content,
      is_html: !!row.is_html, image_url: row.image_url || '', status: row.status,
      is_system: !!row.is_system, created_at: row.created_at, updated_at: row.updated_at
    };
  }
  function validImageUrl(raw) {
    const img = cleanStr(raw, 500);
    if (!img) return '';
    if (!/^\/uploads\/[A-Za-z0-9_.-]+$/.test(img) && !/^https?:\/\/[^\s"'<>]+$/i.test(img)) throw new HttpError(400, 'Image must be an uploaded file or http(s) URL.');
    return img;
  }
  function readPageSlug(raw) {
    const slug = String(raw || '').trim().toLowerCase();
    if (!pages.SLUG_RE.test(slug)) throw new HttpError(400, 'Slug must be lowercase letters and numbers, with single dashes between words.');
    if (pages.RESERVED_SLUGS.includes(slug)) throw new HttpError(409, 'That slug is used by another page or by a built-in site route. Choose a different one.');
    return slug;
  }

  router.get('/pages', (req, res) => {
    const rows = db.prepare('SELECT * FROM pages ORDER BY is_system DESC, id ASC').all();
    res.json({ pages: rows.map(pageDto), system_slugs: pages.SYSTEM_SLUGS });
  });

  router.post('/pages', (req, res, next) => {
    try {
      const b = req.body || {};
      const title = cleanStr(b.title, 120);
      if (title.length < 2) throw new HttpError(400, 'Page title must be at least 2 characters.');
      const slug = readPageSlug(b.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
      if (db.prepare('SELECT 1 FROM pages WHERE slug = ?').get(slug)) throw new HttpError(409, 'A page with that slug already exists.');
      const now = nowIso();
      const info = db.prepare('INSERT INTO pages (slug, title, content, is_html, image_url, status, is_system, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(slug, title, String(b.content == null ? '' : b.content).replace(/\0/g, '').slice(0, 50000), parseBool(b.is_html) ? 1 : 0, validImageUrl(b.image_url), 'DRAFT', 0, now, now);
      const row = db.prepare('SELECT * FROM pages WHERE id = ?').get(info.lastInsertRowid);
      audit(db, req, 'PAGE_CREATE', { target: slug, details: { slug, title } });
      res.status(201).json({ page: pageDto(row), message: 'Page created as a draft.' });
    } catch (e) { next(e); }
  });

  router.put('/pages/:slug', (req, res, next) => {
    try {
      const slug = String(req.params.slug || '').toLowerCase();
      const row = db.prepare('SELECT * FROM pages WHERE slug = ?').get(slug);
      if (!row) throw new HttpError(404, 'Unknown page.');
      const b = req.body || {};
      const title = b.title === undefined ? row.title : cleanStr(b.title, 120);
      if (!title || title.length < 2) throw new HttpError(400, 'Page title must be at least 2 characters.');
      // "body" is the older field name; both are accepted.
      const rawContent = b.content !== undefined ? b.content : (b.body !== undefined ? b.body : row.content);
      const content = String(rawContent == null ? '' : rawContent).replace(/\0/g, '').slice(0, 50000);
      const isHtml = b.is_html === undefined && b.is_code === undefined ? !!row.is_html : parseBool(b.is_html === undefined ? b.is_code : b.is_html);
      const image = b.image_url === undefined ? (row.image_url || '') : validImageUrl(b.image_url);
      const status = String(b.status == null ? row.status : b.status).toUpperCase();
      if (!['PUBLISHED', 'DRAFT'].includes(status)) throw new HttpError(400, 'Status must be PUBLISHED or DRAFT.');
      db.prepare('UPDATE pages SET title = ?, content = ?, is_html = ?, image_url = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(title, content, isHtml ? 1 : 0, image, status, nowIso(), row.id);
      const saved = db.prepare('SELECT * FROM pages WHERE id = ?').get(row.id);
      // Keep the old settings copy in step so nothing else reads stale content.
      if (row.is_system) {
        settings.set('page_' + slug, content);
        if (slug === 'contact') {
          settings.set('page_contact_is_code', isHtml ? '1' : '0');
          settings.set('page_contact_image', image);
        }
      }
      audit(db, req, 'PAGE_UPDATE', { target: slug, details: { slug, chars: content.length, is_html: isHtml, status } });
      res.json({ page: pageDto(saved), message: 'Page saved.' });
    } catch (e) { next(e); }
  });

  router.post('/pages/:slug/reset', (req, res, next) => {
    try {
      const slug = String(req.params.slug || '').toLowerCase();
      const row = db.prepare('SELECT * FROM pages WHERE slug = ?').get(slug);
      if (!row) throw new HttpError(404, 'Unknown page.');
      const def = pages.defaultPage(slug);
      if (!def) throw new HttpError(400, 'Only the built-in pages have default content. Clear or edit a custom page instead.');
      db.prepare('UPDATE pages SET title = ?, content = ?, is_html = ?, image_url = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(def.title, def.content, def.is_html ? 1 : 0, def.image_url || '', 'PUBLISHED', nowIso(), row.id);
      if (row.is_system) {
        settings.set('page_' + slug, def.content);
        if (slug === 'contact') {
          settings.set('page_contact_is_code', def.is_html ? '1' : '0');
          settings.set('page_contact_image', def.image_url || '');
        }
      }
      const saved = db.prepare('SELECT * FROM pages WHERE id = ?').get(row.id);
      audit(db, req, 'PAGE_UPDATE', { target: slug, details: { slug, reset: true } });
      res.json({ page: pageDto(saved), message: 'Default content restored.' });
    } catch (e) { next(e); }
  });

  return router;
}

module.exports = { makeSystemRouter };

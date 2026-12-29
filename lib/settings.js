'use strict';
const { nowIso } = require('./util');
const content = require('./content');

const DEFAULTS = {
  site_name: 'AccsPoint',
  support_email: 'support@accspoint.io',
  support_telegram: 'https://t.me/accspoint_support',
  ga4_id: '',
  gtm_id: '',
  meta_pixel_id: '',
  trc20_fallback_address: '',
  bep20_fallback_address: '',
  min_deposit_cents: '100',
  require_manual_approval: '1',
  google_client_id: '',
  page_about: '',
  page_contact: '',
  page_contact_is_code: '0',
  page_contact_image: '',
  page_terms: '',
  page_privacy: '',
  ...content.DEFAULT_SETTINGS
};

function makeSettings(db) {
  async function all() {
    const out = { ...DEFAULTS };
    const rows = await db.prepare('SELECT key, value FROM settings').all();
    for (const row of rows) out[row.key] = row.value;
    return out;
  }
  async function get(key) {
    const row = await db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : (DEFAULTS[key] !== undefined ? DEFAULTS[key] : '');
  }
  async function set(key, value) {
    await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value')
      .run(key, String(value == null ? '' : value));
  }
  async function setMany(obj) {
    await db.transaction(async () => { for (const [k, v] of Object.entries(obj)) await set(k, v); })();
  }
  return { all, get, set, setMany };
}

async function getNotice(db, key) {
  const row = await db.prepare('SELECT * FROM notices WHERE key = ?').get(key);
  if (!row) return null;
  return {
    key: row.key,
    enabled: !!row.enabled,
    text: row.text,
    image_url: row.image_url,
    link_url: row.link_url,
    bg_color: row.bg_color,
    title: row.title,
    message: row.message,
    button_text: row.button_text
  };
}

async function upsertNotice(db, key, data) {
  const existing = await db.prepare('SELECT * FROM notices WHERE key = ?').get(key);
  const now = nowIso();
  const fields = {
    enabled: data.enabled !== undefined ? (data.enabled ? 1 : 0) : (existing ? existing.enabled : 1),
    text: data.text !== undefined ? String(data.text).slice(0, 500) : (existing ? existing.text : ''),
    image_url: data.image_url !== undefined ? String(data.image_url || '').slice(0, 500) : (existing ? existing.image_url : ''),
    link_url: data.link_url !== undefined ? String(data.link_url || '').slice(0, 500) : (existing ? existing.link_url : ''),
    bg_color: data.bg_color !== undefined ? String(data.bg_color || '#c81e1e').slice(0, 30) : (existing ? existing.bg_color : '#c81e1e'),
    title: data.title !== undefined ? String(data.title || '').slice(0, 200) : (existing ? existing.title : ''),
    message: data.message !== undefined ? String(data.message || '').slice(0, 1000) : (existing ? existing.message : ''),
    button_text: data.button_text !== undefined ? String(data.button_text || '').slice(0, 80) : (existing ? existing.button_text : '')
  };
  if (existing) {
    await db.prepare('UPDATE notices SET enabled=@enabled, text=@text, image_url=@image_url, link_url=@link_url, bg_color=@bg_color, title=@title, message=@message, button_text=@button_text, updated_at=@updated_at WHERE key=@key').run({ ...fields, updated_at: now, key });
  } else {
    await db.prepare('INSERT INTO notices (key, enabled, text, image_url, link_url, bg_color, title, message, button_text, updated_at) VALUES (@key, @enabled, @text, @image_url, @link_url, @bg_color, @title, @message, @button_text, @updated_at)').run({ ...fields, updated_at: now, key });
  }
  return getNotice(db, key);
}

async function publicConfig(db) {
  const s = await makeSettings(db).all();
  const c = content.buildContent(s);
  return {
    site_name: s.site_name || 'AccsPoint',
    support_email: s.support_email || c.contact.email,
    support_telegram: s.support_telegram || c.contact.telegram,
    content: c,
    google_client_id: s.google_client_id || process.env.GOOGLE_CLIENT_ID || '',
    google_oauth_enabled: !!(s.google_client_id || process.env.GOOGLE_CLIENT_ID),
    require_manual_approval: s.require_manual_approval !== '0',
    min_deposit_cents: parseInt(s.min_deposit_cents, 10) || 100,
    tracking: { ga4: s.ga4_id || '', gtm: s.gtm_id || '', meta_pixel: s.meta_pixel_id || '' },
    notices: {
      top_bar: await getNotice(db, 'top_bar'),
      community_popup: await getNotice(db, 'community_popup')
    }
  };
}

module.exports = { DEFAULTS, makeSettings, getNotice, upsertNotice, publicConfig };

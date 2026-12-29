'use strict';
// Admin-managed storefront content: defaults, validation, public shaping and warranty rendering.
// Stored as flat keys in the existing settings table (lists are JSON strings) so existing
// settings persistence, audit logging and public config delivery keep working unchanged.
const { parseBool } = require('./util');

const ICON_RE = /^[a-z0-9-]{1,40}$/;

const DEFAULT_HERO_STATS = [
  { label: 'Listings', value: '', mode: 'auto', dynamic: 'listings', icon: 'package-check', enabled: true },
  { label: 'Keys shown', value: '', mode: 'auto', dynamic: 'keys', icon: 'key-round', enabled: true },
  { label: 'Warranty', value: 'Up to lifetime', mode: 'manual', dynamic: '', icon: 'shield-check', enabled: true }
];

const DEFAULT_SOCIALS = [
  { label: 'Telegram support', icon: 'send', url: 'https://t.me/accspoint_support', enabled: true },
  { label: 'Website', icon: 'globe', url: '/', enabled: true },
  { label: 'Email support', icon: 'mail', url: 'mailto:support@accspoint.io', enabled: true }
];

const DEFAULT_COLUMNS = [
  { title: 'Marketplace', enabled: true, links: [
    { label: 'All Products', url: '/', enabled: true },
    { label: 'Special Deals', url: '/deals', enabled: true },
    { label: 'Blog', url: '/blog', enabled: true }
  ] },
  { title: 'Company', enabled: true, links: [
    { label: 'About Us', url: '/about', enabled: true },
    { label: 'Contact', url: '/contact', enabled: true },
    { label: 'Terms of Service', url: '/terms', enabled: true },
    { label: 'Privacy Policy', url: '/privacy', enabled: true }
  ] },
  { title: 'Support', enabled: true, links: [
    { label: 'Support Messenger', url: '#chat', enabled: true },
    { label: 'My Dashboard', url: '/dashboard', enabled: true },
    { label: 'Deposit Crypto', url: '/dashboard?tab=deposits', enabled: true },
    { label: 'Admin Panel', url: '/admin', enabled: true }
  ] }
];

const DEFAULT_FEATURES = [
  { heading: 'Crypto-only deposits', description: 'Top up with USDT on six networks or Binance Pay. Each TXID is verified manually by our team.', icon: 'wallet', enabled: true },
  { heading: 'Instant key delivery', description: 'Keys and credentials are revealed on the order success page and stay available in your dashboard.', icon: 'zap', enabled: true },
  { heading: 'Warranty & support', description: 'Every listing states its warranty window. Request a replacement from Purchases & Keys in one click.', icon: 'life-buoy', enabled: true }
];

const DEFAULT_SETTINGS = {
  hero_eyebrow: 'Instant digital delivery',
  hero_eyebrow_enabled: '1',
  hero_heading: 'Genuine software keys, accounts & subscriptions.',
  hero_description: 'Pay from your crypto-funded wallet and receive your license key or account credentials in seconds. Every listing shows live stock and warranty before you buy.',
  hero_stats: JSON.stringify(DEFAULT_HERO_STATS),

  footer_brand_name: 'AccsPoint',
  footer_description: 'Digital accounts, license keys and subscriptions with instant delivery and crypto wallet checkout.',
  footer_description_enabled: '1',
  footer_logo: '',
  footer_socials: JSON.stringify(DEFAULT_SOCIALS),
  footer_columns: JSON.stringify(DEFAULT_COLUMNS),

  contact_heading: 'Contact',
  contact_email_enabled: '1',
  contact_telegram_enabled: '1',
  contact_extra_text: 'Crypto deposits only',
  contact_extra_enabled: '1',
  contact_phone: '',
  contact_phone_enabled: '0',
  contact_whatsapp: '',
  contact_whatsapp_enabled: '0',

  feature_cards: JSON.stringify(DEFAULT_FEATURES),

  warranty_heading: 'Save your key now',
  warranty_heading_enabled: '1',
  warranty_message: 'Keys are shown only to you in Purchases & Keys. Warranty is valid until {warranty_expiry}.',
  warranty_message_enabled: '1',
  warranty_key_security: 'Do not share your keys publicly. Keep them stored somewhere safe.',
  warranty_key_security_enabled: '1',
  warranty_replacement: 'If a key does not work, open a Warranty Replacement request from your dashboard.',
  warranty_replacement_enabled: '1',
  warranty_support: 'Questions? Contact {support_email} and include your order code.',
  warranty_support_enabled: '1'
};

function clean(v, max, multiline) {
  let s = String(v == null ? '' : v).replace(/\0/g, '').replace(/\r\n?/g, '\n');
  if (!multiline) s = s.replace(/[\r\n\t]+/g, ' ');
  return s.trim().slice(0, max || 500);
}

function isOn(v, def) {
  if (v === undefined || v === null || v === '') return def !== false;
  return parseBool(v);
}

function safeIcon(v, fallback) {
  const s = clean(v, 40).toLowerCase();
  return ICON_RE.test(s) ? s : fallback;
}

function safeLink(v, opts) {
  opts = opts || {};
  const s = clean(v, 500);
  if (!s) return '';
  if (/^(javascript|data|vbscript):/i.test(s)) return '';
  if (s === '#chat' && opts.allowChat !== false) return s;
  if (/^#[A-Za-z0-9_-]*$/.test(s)) return s;
  if (/^\/(?!\/)[^\s"'<>]*$/.test(s)) return s;
  if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) return s;
  if (opts.allowMail !== false && /^mailto:[^\s"'<>]+$/i.test(s)) return s;
  if (opts.allowTel !== false && /^tel:[+0-9().\-\s]{3,40}$/i.test(s)) return s;
  return '';
}

function safeImage(v) {
  const s = clean(v, 500);
  if (!s) return '';
  if (/^\/uploads\/[A-Za-z0-9_.-]+$/.test(s)) return s;
  if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) return s;
  return '';
}

function parseArray(raw, fallback) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch (_) {}
  }
  return fallback;
}

function normalizeStat(item) {
  const r = item && typeof item === 'object' ? item : {};
  const mode = r.mode === 'auto' || r.auto === true ? 'auto' : 'manual';
  const dynamic = mode === 'auto' && (r.dynamic === 'listings' || r.dynamic === 'keys') ? r.dynamic : '';
  return {
    label: clean(r.label, 80),
    value: clean(r.value, 80),
    mode: dynamic ? 'auto' : 'manual',
    dynamic,
    icon: safeIcon(r.icon, 'shield-check'),
    enabled: isOn(r.enabled, true)
  };
}

function normalizeSocial(item) {
  const r = item && typeof item === 'object' ? item : {};
  return {
    label: clean(r.label, 80) || 'Link',
    icon: safeIcon(r.icon, 'globe'),
    url: safeLink(r.url, { allowMail: true, allowTel: true, allowChat: true }),
    enabled: isOn(r.enabled, true)
  };
}

function normalizeLink(item) {
  const r = item && typeof item === 'object' ? item : {};
  return {
    label: clean(r.label, 80),
    url: safeLink(r.url, { allowChat: true }),
    enabled: isOn(r.enabled, true)
  };
}

function normalizeColumn(item) {
  const r = item && typeof item === 'object' ? item : {};
  const links = Array.isArray(r.links) ? r.links.map(normalizeLink).filter((l) => l.label && l.url) : [];
  return { title: clean(r.title, 60) || 'Links', enabled: isOn(r.enabled, true), links };
}

function normalizeFeature(item) {
  const r = item && typeof item === 'object' ? item : {};
  return {
    heading: clean(r.heading, 120),
    description: clean(r.description, 600, true),
    icon: safeIcon(r.icon, 'sparkles'),
    enabled: isOn(r.enabled, true)
  };
}

function buildContent(all) {
  const raw = Object.assign({}, DEFAULT_SETTINGS, all || {});
  const stats = parseArray(raw.hero_stats, DEFAULT_HERO_STATS).map(normalizeStat).filter((s) => s.label);
  const socials = parseArray(raw.footer_socials, DEFAULT_SOCIALS).map(normalizeSocial).filter((s) => s.url);
  const columns = parseArray(raw.footer_columns, DEFAULT_COLUMNS).map(normalizeColumn).filter((c) => c.title && c.links.length);
  const features = parseArray(raw.feature_cards, DEFAULT_FEATURES).map(normalizeFeature).filter((f) => f.heading);
  const supportEmail = clean(raw.support_email, 190) || 'support@accspoint.io';
  const supportTelegram = clean(raw.support_telegram, 200) || 'https://t.me/accspoint_support';
  const phone = clean(raw.contact_phone, 40);
  const whatsapp = clean(raw.contact_whatsapp, 200);
  return {
    hero: {
      eyebrow: clean(raw.hero_eyebrow, 120),
      eyebrow_enabled: isOn(raw.hero_eyebrow_enabled, true),
      heading: clean(raw.hero_heading, 180, true),
      description: clean(raw.hero_description, 1000, true),
      stats
    },
    footer: {
      brand_name: clean(raw.footer_brand_name, 60) || clean(raw.site_name, 60) || 'AccsPoint',
      description: clean(raw.footer_description, 800, true),
      description_enabled: isOn(raw.footer_description_enabled, true),
      logo: safeImage(raw.footer_logo),
      socials,
      columns
    },
    contact: {
      heading: clean(raw.contact_heading, 60) || 'Contact',
      email: supportEmail,
      email_enabled: isOn(raw.contact_email_enabled, true),
      telegram: supportTelegram,
      telegram_enabled: isOn(raw.contact_telegram_enabled, true),
      extra_text: clean(raw.contact_extra_text, 200),
      extra_enabled: isOn(raw.contact_extra_enabled, true),
      phone,
      phone_enabled: isOn(raw.contact_phone_enabled, false),
      whatsapp,
      whatsapp_enabled: isOn(raw.contact_whatsapp_enabled, false)
    },
    features,
    warranty: {
      heading: clean(raw.warranty_heading, 160, true),
      heading_enabled: isOn(raw.warranty_heading_enabled, true),
      message: clean(raw.warranty_message, 2000, true),
      message_enabled: isOn(raw.warranty_message_enabled, true),
      key_security: clean(raw.warranty_key_security, 1000, true),
      key_security_enabled: isOn(raw.warranty_key_security_enabled, true),
      replacement: clean(raw.warranty_replacement, 1000, true),
      replacement_enabled: isOn(raw.warranty_replacement_enabled, true),
      support: clean(raw.warranty_support, 500, true),
      support_enabled: isOn(raw.warranty_support_enabled, true)
    }
  };
}

// Validates the content fields present in an admin settings payload and returns flat setting updates.
function buildSettingsUpdates(body) {
  const b = body && typeof body === 'object' ? body : {};
  const updates = {};
  const errors = [];
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined;

  if (has('hero_eyebrow')) updates.hero_eyebrow = clean(b.hero_eyebrow, 120);
  if (has('hero_eyebrow_enabled')) updates.hero_eyebrow_enabled = parseBool(b.hero_eyebrow_enabled) ? '1' : '0';
  if (has('hero_heading')) {
    const v = clean(b.hero_heading, 180, true);
    if (v.length < 2) errors.push('Hero heading must be at least 2 characters.');
    updates.hero_heading = v;
  }
  if (has('hero_description')) updates.hero_description = clean(b.hero_description, 1000, true);
  if (has('hero_stats')) {
    if (!Array.isArray(b.hero_stats)) errors.push('Hero stat cards must be a list.');
    else if (b.hero_stats.length > 6) errors.push('At most 6 hero stat cards are allowed.');
    else {
      const list = [];
      b.hero_stats.forEach((item, idx) => {
        if (!item || typeof item !== 'object') { errors.push('Stat card ' + (idx + 1) + ' is invalid.'); return; }
        const label = clean(item.label, 80);
        if (!label) { errors.push('Stat card ' + (idx + 1) + ' needs a label.'); return; }
        const mode = item.mode === 'auto' || item.auto === true ? 'auto' : 'manual';
        let dynamic = '';
        if (mode === 'auto') {
          dynamic = item.dynamic === 'listings' || item.dynamic === 'keys' ? item.dynamic : '';
          if (!dynamic) { errors.push('Stat card "' + label + '" needs a dynamic source (Listings or Keys shown).'); return; }
        }
        const value = clean(item.value, 80);
        if (mode === 'manual' && !value) errors.push('Stat card "' + label + '" needs a display value.');
        list.push({ label, value, mode: dynamic ? 'auto' : 'manual', dynamic, icon: safeIcon(item.icon, 'shield-check'), enabled: isOn(item.enabled, true) });
      });
      updates.hero_stats = JSON.stringify(list);
    }
  }

  if (has('footer_brand_name')) {
    const v = clean(b.footer_brand_name, 60);
    if (v.length < 1) errors.push('Footer brand name is required.');
    updates.footer_brand_name = v;
  }
  if (has('footer_description')) updates.footer_description = clean(b.footer_description, 800, true);
  if (has('footer_description_enabled')) updates.footer_description_enabled = parseBool(b.footer_description_enabled) ? '1' : '0';
  if (has('footer_logo')) {
    const v = clean(b.footer_logo, 500);
    if (v && !safeImage(v)) errors.push('Footer logo must be an uploaded file or a valid http(s) URL.');
    else updates.footer_logo = v;
  }
  if (has('footer_socials')) {
    if (!Array.isArray(b.footer_socials)) errors.push('Social links must be a list.');
    else if (b.footer_socials.length > 12) errors.push('At most 12 social links are allowed.');
    else {
      const list = [];
      b.footer_socials.forEach((item, idx) => {
        if (!item || typeof item !== 'object') { errors.push('Social link ' + (idx + 1) + ' is invalid.'); return; }
        const label = clean(item.label, 80) || 'Link';
        const url = safeLink(item.url, { allowMail: true, allowTel: true, allowChat: true });
        if (!url) { errors.push('Social link "' + label + '" has an invalid URL.'); return; }
        list.push({ label, icon: safeIcon(item.icon, 'globe'), url, enabled: isOn(item.enabled, true) });
      });
      updates.footer_socials = JSON.stringify(list);
    }
  }
  if (has('footer_columns')) {
    if (!Array.isArray(b.footer_columns)) errors.push('Footer navigation columns must be a list.');
    else if (b.footer_columns.length > 8) errors.push('At most 8 footer navigation columns are allowed.');
    else {
      const cols = [];
      b.footer_columns.forEach((col, ci) => {
        if (!col || typeof col !== 'object') { errors.push('Footer column ' + (ci + 1) + ' is invalid.'); return; }
        const title = clean(col.title, 60);
        if (!title) errors.push('Footer column ' + (ci + 1) + ' needs a title.');
        const rawLinks = Array.isArray(col.links) ? col.links : [];
        if (rawLinks.length > 20) errors.push('Column "' + (title || ci + 1) + '" can have at most 20 links.');
        const links = [];
        rawLinks.slice(0, 20).forEach((l, li) => {
          if (!l || typeof l !== 'object') { errors.push('Column "' + (title || ci + 1) + '" has an invalid link.'); return; }
          const label = clean(l.label, 80);
          const url = safeLink(l.url, { allowChat: true });
          if (!label) errors.push('Column "' + (title || ci + 1) + '" link ' + (li + 1) + ' needs a label.');
          if (!url) errors.push('Column "' + (title || ci + 1) + '" link "' + (label || li + 1) + '" has an invalid URL.');
          links.push({ label, url, enabled: isOn(l.enabled, true) });
        });
        cols.push({ title, enabled: isOn(col.enabled, true), links });
      });
      updates.footer_columns = JSON.stringify(cols);
    }
  }

  if (has('contact_heading')) updates.contact_heading = clean(b.contact_heading, 60) || 'Contact';
  ['email', 'telegram', 'extra', 'phone', 'whatsapp'].forEach((k) => {
    const key = 'contact_' + k + '_enabled';
    if (has(key)) updates[key] = parseBool(b[key]) ? '1' : '0';
  });
  if (has('contact_extra_text')) updates.contact_extra_text = clean(b.contact_extra_text, 200);
  if (has('contact_phone')) {
    const v = clean(b.contact_phone, 40);
    if (v && !/^[0-9+()\-.\s]{3,40}$/.test(v)) errors.push('Contact phone contains invalid characters.');
    else updates.contact_phone = v;
  }
  if (has('contact_whatsapp')) {
    const v = clean(b.contact_whatsapp, 200);
    const ok = !v || /^https?:\/\/[^\s"'<>]+$/i.test(v) || /^\+?[0-9][0-9\s().-]{5,30}$/.test(v);
    if (!ok) errors.push('Contact WhatsApp must be a phone number or an http(s) link (e.g. https://wa.me/1234567890).');
    else updates.contact_whatsapp = v;
  }

  if (has('feature_cards')) {
    if (!Array.isArray(b.feature_cards)) errors.push('Feature cards must be a list.');
    else if (b.feature_cards.length > 12) errors.push('At most 12 feature cards are allowed.');
    else {
      const list = [];
      b.feature_cards.forEach((item, idx) => {
        if (!item || typeof item !== 'object') { errors.push('Feature card ' + (idx + 1) + ' is invalid.'); return; }
        const heading = clean(item.heading, 120);
        if (!heading) { errors.push('Feature card ' + (idx + 1) + ' needs a heading.'); return; }
        list.push({ heading, description: clean(item.description, 600, true), icon: safeIcon(item.icon, 'sparkles'), enabled: isOn(item.enabled, true) });
      });
      updates.feature_cards = JSON.stringify(list);
    }
  }

  const textKeys = [
    ['warranty_heading', 160],
    ['warranty_message', 2000],
    ['warranty_key_security', 1000],
    ['warranty_replacement', 1000],
    ['warranty_support', 500]
  ];
  textKeys.forEach(([key, max]) => {
    if (has(key)) updates[key] = clean(b[key], max, true);
    const flag = key + '_enabled';
    if (has(flag)) updates[flag] = parseBool(b[flag]) ? '1' : '0';
  });

  return { updates, errors };
}

function warrantyDays(text) {
  const s = String(text == null ? '' : text);
  if (/life/i.test(s)) return 36500;
  const m = /(\d+)\s*(years?|yrs?|months?|weeks?|days?|d|w|m|y)?/i.exec(s);
  if (!m) return 30;
  let n = parseInt(m[1], 10);
  const u = String(m[2] || '').toLowerCase();
  if (u === 'y' || u.indexOf('year') === 0 || u === 'yr' || u === 'yrs') n *= 365;
  else if (u === 'm' || u.indexOf('month') === 0) n *= 30;
  else if (u === 'w' || u.indexOf('week') === 0) n *= 7;
  if (!Number.isFinite(n) || n <= 0) n = 30;
  return Math.max(1, Math.min(36500, Math.round(n)));
}

function formatDate(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
}

function addDaysIso(baseIso, days) {
  const base = baseIso ? new Date(baseIso) : new Date();
  return new Date(base.getTime() + days * 86400000).toISOString();
}

function resolveTemplate(text, vars) {
  let s = String(text == null ? '' : text);
  s = s.replace(/\{([a-zA-Z0-9_]+)\}/g, (m, key) => (Object.prototype.hasOwnProperty.call(vars, key) && vars[key] != null) ? String(vars[key]) : '');
  return s.replace(/[ \t]{2,}/g, ' ').replace(/ +\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/ +([.,;:!?])/g, '$1').trim();
}

function resolveWarranty(opts) {
  opts = opts || {};
  const product = opts.product || null;
  const g = opts.warranty || (opts.content && opts.content.warranty) || buildContent({}).warranty;
  const settings = opts.settings || {};
  const supportEmail = clean(settings.support_email || opts.supportEmail, 190) || 'support@accspoint.io';
  const duration = clean((product && product.warranty) || opts.duration, 40) || '30 Days';
  const days = warrantyDays(duration);
  const purchaseIso = opts.purchaseDate || null;
  const customerName = clean(opts.customerName, 120);
  const productName = clean(opts.productName || (product && product.name), 160) || 'this product';
  let expiryIso = opts.warrantyUntil || null;
  if (!expiryIso && purchaseIso) expiryIso = addDaysIso(purchaseIso, days);
  if (expiryIso && Number.isNaN(new Date(expiryIso).getTime())) expiryIso = null;

  const custom = !!(product && product.warranty_custom_enabled);
  const cv = (v) => clean(v, 3000, true);
  const pick = (customVal, globalVal, globalEnabled) => {
    const c = custom ? cv(customVal) : '';
    if (c) return c;
    return globalEnabled ? String(globalVal || '') : '';
  };
  const vars = {
    product_name: productName,
    warranty_duration: duration,
    warranty_expiry: expiryIso ? formatDate(expiryIso) : 'the end of your warranty period',
    purchase_date: purchaseIso ? formatDate(purchaseIso) : 'your purchase date',
    customer_name: customerName || 'valued customer',
    support_email: supportEmail
  };
  const heading = resolveTemplate(pick(product && product.warranty_heading, g.heading, g.heading_enabled), vars);
  const message = resolveTemplate(pick(product && product.warranty_message, g.message, g.message_enabled), vars);
  const instructions = custom ? resolveTemplate(cv(product && product.warranty_instructions), vars) : '';
  const key_security = resolveTemplate(pick(product && product.warranty_key_security, g.key_security, g.key_security_enabled), vars);
  const replacement = resolveTemplate(pick(product && product.warranty_replacement, g.replacement, g.replacement_enabled), vars);
  const support = g.support_enabled ? resolveTemplate(g.support, vars) : '';
  return {
    enabled: !!(heading || message || instructions || key_security || replacement || support),
    custom,
    duration,
    warranty_days: days,
    expiry: expiryIso || '',
    purchase_date: purchaseIso || '',
    heading,
    message,
    instructions,
    key_security,
    replacement,
    support
  };
}

module.exports = {
  DEFAULT_SETTINGS,
  DEFAULT_HERO_STATS,
  DEFAULT_SOCIALS,
  DEFAULT_COLUMNS,
  DEFAULT_FEATURES,
  buildContent,
  buildSettingsUpdates,
  warrantyDays,
  formatDate,
  addDaysIso,
  resolveTemplate,
  resolveWarranty,
  safeLink,
  safeImage,
  safeIcon
};

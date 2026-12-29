'use strict';
// Default storefront pages. The admin Pages Manager seeds these rows and can restore them.
// System pages have fixed URLs on the storefront; custom pages render at /page/<slug>.

const DEFAULT_PAGES = [
  {
    slug: 'about',
    title: 'About Us',
    is_html: 0,
    image_url: '',
    content: 'AccsPoint is a digital goods marketplace built for fast delivery, simple crypto wallet top-ups, and reliable support.\n\nWe provide instant delivery for software license keys, creative subscriptions, developer tools, and privacy services with clear warranty terms.\n\nOur support team answers questions about orders, deposits and pending accounts. Use the Support Messenger in your dashboard or send us a message from the Contact page.'
  },
  {
    slug: 'contact',
    title: 'Contact',
    is_html: 0,
    image_url: '',
    content: 'Reach us 24/7 via the inbuilt Support Messenger, Telegram (@accspoint_support), or email at support@accspoint.io.\n\nFor order or deposit checks, include your Order ID (ORD-XXXX) or Deposit Reference (DEP-XXXX).'
  },
  {
    slug: 'terms',
    title: 'Terms of Service',
    is_html: 0,
    image_url: '',
    content: '1. Digital delivery\n\nAll items are delivered immediately after wallet checkout. Keys are revealed once and stored in your Assets page.\n\n2. No refund after key reveal\n\nA license key or account credential cannot be refunded once you have viewed it.\n\n3. Account use\n\nKeep your password private. You are responsible for orders placed with your account.\n\n4. Support\n\nContact support for a wrong or broken key. Include your Order ID.'
  },
  {
    slug: 'privacy',
    title: 'Privacy Policy',
    is_html: 0,
    image_url: '',
    content: 'We store only the minimum account and order data required to deliver purchases and protect your wallet balance.\n\nWe never sell personal data or share credentials outside our automated delivery and support systems.\n\nYou can ask support to correct or remove your account data at any time.'
  }
];

const SYSTEM_SLUGS = DEFAULT_PAGES.map((p) => p.slug);
// Slugs that would clash with an existing storefront or admin route.
const RESERVED_SLUGS = SYSTEM_SLUGS.concat([
  'admin', 'dashboard', 'login', 'register', 'logout', 'blog', 'deals', 'auctions', 'api', 'page', 'pages',
  'uploads', 'forgot-password', 'pending-approval', 'waiting-approval', 'order-processing', 'order-success',
  'confirm-purchase', 'settings', 'support', 'users', 'products', 'checkout', 'new', 'edit'
]);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function defaultPage(slug) {
  return DEFAULT_PAGES.find((p) => p.slug === slug) || null;
}

// Insert the four system pages when they are missing. Existing rows are never overwritten.
async function ensureDefaultPages(db, nowIso) {
  const now = typeof nowIso === 'function' ? nowIso() : new Date().toISOString();
  const insert = db.prepare('INSERT INTO pages (slug, title, content, is_html, image_url, status, is_system, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (slug) DO NOTHING');
  for (const p of DEFAULT_PAGES) {
    let content = p.content;
    // Keep content an admin already saved through the old Settings editor.
    try {
      const old = await db.prepare('SELECT value FROM settings WHERE key = ?').get('page_' + p.slug);
      if (old && old.value) content = String(old.value);
    } catch (_) {}
    await insert.run(p.slug, p.title, content, p.is_html ? 1 : 0, p.image_url || '', 'PUBLISHED', 1, now, now);
  }
}

module.exports = { DEFAULT_PAGES, SYSTEM_SLUGS, RESERVED_SLUGS, SLUG_RE, defaultPage, ensureDefaultPages };

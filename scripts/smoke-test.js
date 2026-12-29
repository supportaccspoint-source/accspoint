'use strict';
/*
 * AccsPoint end-to-end API smoke test.
 * Runs the real Express app against an isolated PostgreSQL schema (accspoint_test) on the
 * Neon database, so the production "public" schema is never modified.  Usage:  npm test
 */
const fs = require('fs');
const path = require('path');

process.env.NODE_ENV = 'test';
process.env.ACCS_PG_SCHEMA = process.env.ACCS_PG_SCHEMA || 'accspoint_test';
process.env.ACCS_ALLOW_RESET = '1';
if (!/_test$/.test(process.env.ACCS_PG_SCHEMA)) throw new Error('Test schema must end with _test.');
process.env.SESSION_SECRET = 'smoke-test-session-secret-0123456789abcdef';
process.env.ADMIN_PASSWORD = 'Admin!2026';
process.env.DEMO_PASSWORD = 'Demo!2026';
process.env.TRUST_PROXY = '0';
// A wide chat rate-limit window keeps the 5-messages-then-429 check deterministic on a
// remote database, where a request round trip can take longer than the 30 s production window.
process.env.CHAT_RATE_WINDOW_MS = '600000';

const { createApp } = require('../server');
const { db, initDb } = require('../db/init');

const DUPLICATE_TX_MESSAGE = 'This TX ID has already been claimed. Please paste your new deposit transaction ID.';
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// ---------------------------------------------------------------------------
// Tiny test harness
// ---------------------------------------------------------------------------
let pass = 0;
const failures = [];
let sectionName = '';
function section(name) { sectionName = name; console.log('\n== ' + name + ' =='); }
function fmt(v) {
  if (v === undefined) return 'undefined';
  if (typeof v === 'string') return v.length > 240 ? v.slice(0, 240) + '…' : v;
  try { return JSON.stringify(v).slice(0, 300); } catch (_) { return String(v); }
}
function ok(cond, label, detail) {
  if (cond) { pass++; console.log('  ok   ' + label); }
  else { failures.push(sectionName + ' :: ' + label + (detail !== undefined ? ' — ' + fmt(detail) : '')); console.log('  FAIL ' + label + (detail !== undefined ? ' — ' + fmt(detail) : '')); }
}
function eq(actual, expected, label) {
  ok(actual === expected, label + ' [' + fmt(expected) + ']', 'got ' + fmt(actual));
}
function includes(hay, needle, label) { ok(String(hay).includes(needle), label + ' [contains ' + fmt(needle) + ']', 'got ' + fmt(String(hay).slice(0, 200))); }

function solveCaptcha(question) {
  const m = /What is (\d+) ([+×-]) (\d+)\?/.exec(String(question || ''));
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[3]);
  if (m[2] === '+') return String(a + b);
  if (m[2] === '×') return String(a * b);
  return String(a - b);
}

function makeClient(base) {
  const jar = new Map();
  function cookieHeader() { return Array.from(jar.entries()).map(([k, v]) => k + '=' + v).join('; '); }
  function absorb(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const first = c.split(';')[0];
      const i = first.indexOf('=');
      if (i <= 0) continue;
      const name = first.slice(0, i).trim(), val = first.slice(i + 1).trim();
      if (!val || /Expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(name); else jar.set(name, val);
    }
  }
  async function request(method, urlPath, opts) {
    opts = opts || {};
    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    if (jar.size) headers.Cookie = cookieHeader();
    if (opts.csrf !== false && method !== 'GET' && method !== 'HEAD') headers['X-Requested-With'] = 'XMLHttpRequest';
    if (opts.origin) headers.Origin = opts.origin;
    let body;
    if (opts.form) body = opts.form;
    else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
    const res = await fetch(base + urlPath, { method, headers, body, redirect: 'manual' });
    absorb(res);
    const text = await res.text();
    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('json')) { try { data = JSON.parse(text); } catch (_) { data = null; } }
    return { status: res.status, data, text, headers: res.headers };
  }
  return {
    jar,
    get: (p, o) => request('GET', p, o),
    post: (p, body, o) => request('POST', p, Object.assign({ body: body }, o || {})),
    put: (p, body, o) => request('PUT', p, Object.assign({ body: body }, o || {})),
    patch: (p, body, o) => request('PATCH', p, Object.assign({ body: body }, o || {})),
    del: (p, o) => request('DELETE', p, o || {}),
    raw: request
  };
}

async function main() {
  // Fresh test schema: tables are recreated and demo data reseeded.
  await initDb({ force: true });
  const app = createApp();
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const anon = makeClient(base);
  const buyer1 = makeClient(base);   // registers during the test, starts PENDING
  const demo = makeClient(base);
  const admin = makeClient(base);

  // Shared state between test sections
  const S = {};

  try {
    // =====================================================================
    section('A. Public pages, config, catalogue and key secrecy');
    // =====================================================================
    let r = await anon.get('/api/health');
    eq(r.status, 200, 'GET /api/health → 200');
    ok(r.data && r.data.ok === true, 'health payload ok=true');

    r = await anon.get('/api/public/config');
    eq(r.status, 200, 'GET /api/public/config → 200');
    eq(r.data.require_manual_approval, true, 'manual approval is ON in seed');
    ok(r.data.notices && r.data.notices.top_bar && r.data.notices.community_popup, 'config exposes top_bar + community_popup notices');
    ok(r.data.tracking && typeof r.data.tracking === 'object', 'config exposes tracking object');
    ok(!('support_email' in r.data) || typeof r.data.support_email === 'string', 'config support_email is a string');
    const defaultFooterLinks = (r.data.content.footer.columns || []).flatMap((c) => c.links || []);
    ok(!defaultFooterLinks.some((l) => /\/deals#auctions|^\/auctions$/i.test(l.url || '') || /^auctions$/i.test(l.label || '')), 'default footer has no legacy Auctions link');

    r = await anon.get('/');
    eq(r.status, 200, 'GET / → 200');
    includes(r.text, '<div id="app"', 'SPA shell served');
    includes(r.text, '/js/app.js', 'index references app.js');
    for (const p of ['/login', '/register', '/pending-approval', '/deals', '/blog', '/about', '/contact', '/terms', '/privacy', '/software-keys/windows/windows-11-pro-retail', '/confirm-purchase/windows-11-pro-retail', '/order-processing']) {
      const pg = await anon.get(p);
      eq(pg.status, 200, 'page ' + p + ' → 200');
    }
    r = await anon.get('/dashboard');
    eq(r.status, 302, 'anonymous /dashboard → 302');
    includes(r.headers.get('location') || '', '/login?next=', 'anonymous /dashboard redirects to login');
    r = await anon.get('/admin');
    eq(r.status, 302, 'anonymous /admin → 302');
    includes(r.headers.get('location') || '', '/login?next=', 'anonymous /admin redirects to login');
    r = await anon.get('/js/does-not-exist.js');
    eq(r.status, 404, 'missing static asset → 404');

    r = await anon.get('/api/public/products');
    eq(r.status, 200, 'GET /api/public/products → 200');
    eq(r.data.pagination.total, 6, '6 seeded products');
    const rawProducts = JSON.stringify(r.data);
    ok(!rawProducts.includes('W269N-WFGWX'), 'product list never leaks UNSOLD Windows key');
    ok(!rawProducts.includes('cc_01@accspoint'), 'product list never leaks UNSOLD Adobe key');
    ok(!rawProducts.includes('JB-ALL-9921'), 'product list never leaks UNSOLD JetBrains key');
    ok((r.data.products || []).every((p) => !('keys' in p) && !('key_values' in p)), 'public products carry no keys field');

    r = await anon.get('/api/public/products/windows-11-pro-retail');
    eq(r.status, 200, 'GET product detail → 200');
    eq(r.data.product.price_cents, 1299, 'server price 1299 cents');
    eq(r.data.product.discount_percent, 20, 'discount 20%');
    eq(r.data.product.final_cents, 1039, 'final price computed server-side (1039)');
    eq(r.data.product.stock, 3, 'live stock = 3 UNSOLD');
    eq(r.data.product.path, '/software-keys/windows/windows-11-pro-retail', 'canonical product path');
    ok(!r.text.includes('W269N'), 'product detail never leaks key values');
    ok(!r.text.includes('HOLD::'), 'product detail never leaks HOLD markers');

    r = await anon.get('/api/public/products?category=software-keys&search=retail');
    eq(r.status, 200, 'filtered product query → 200');
    eq(r.data.products.length, 1, 'category+search filter returns 1 product');
    eq(r.data.products[0].slug, 'windows-11-pro-retail', 'filtered product is Windows 11 Pro');
    r = await anon.get('/api/public/products?category=software-keys&search=windows');
    eq(r.data.products.length, 2, 'search matches name/description text (Windows key + Office for Windows)');

    r = await anon.get('/api/public/products?sort=price_asc&limit=2');
    eq(r.data.products.length, 2, 'limit=2 respected');
    ok(r.data.products[0].final_cents <= r.data.products[1].final_cents, 'price_asc sorting works');
    eq(r.data.pagination.limit, 2, 'pagination limit echoed');

    // Regression: "Best selling" (sort=popular) crashed with "no such column: sold_count".
    for (const s of ['default', 'newest', 'price_asc', 'price_desc', 'discount', 'popular', 'name']) {
      const rs = await anon.get('/api/public/products?sort=' + s);
      eq(rs.status, 200, 'storefront sort=' + s + ' → 200');
      eq(rs.data.pagination.total, 6, 'storefront sort=' + s + ' keeps all 6 products');
    }
    r = await anon.get('/api/public/products?sort=popular');
    eq(r.data.products[0].slug, 'adobe-cc-all-apps-1m', 'sort=popular puts the product with SOLD keys first');
    eq(r.data.filters.sort, 'popular', 'sort filter echoed back');
    r = await anon.get('/api/public/products?sort=popular&category=software-keys');
    eq(r.status, 200, 'sort=popular with category filter → 200');
    eq(r.data.products.length, 2, 'sort=popular + category returns the 2 Software Keys products');
    eq(r.data.products[0].slug, 'windows-11-pro-retail', 'sort=popular falls back to pinned/order on a 0-sold tie');
    r = await anon.get('/api/public/products?sort=popular&search=windows');
    eq(r.status, 200, 'sort=popular with search → 200');
    eq(r.data.products.length, 2, 'sort=popular + search returns 2 matches');

    r = await anon.get('/api/public/products/does-not-exist');
    eq(r.status, 404, 'unknown product slug → 404');

    r = await anon.get('/api/public/products?search=%25');
    eq(r.status, 200, 'LIKE wildcard search does not error');
    eq(r.data.products.length, 0, 'escaped % search matches nothing');

    r = await anon.get('/api/public/categories');
    eq(r.status, 200, 'GET /api/public/categories → 200');
    eq(r.data.categories.length, 4, '4 seeded categories');

    r = await anon.get('/api/public/wallets');
    eq(r.status, 200, 'GET /api/public/wallets → 200');
    ok(r.data.wallets.length >= 5, 'seeded active wallets returned');
    ok(r.data.wallets.every((w) => w.min_amount_cents >= 100), 'effective minimum is at least $1');

    r = await anon.get('/api/public/blog');
    eq(r.status, 200, 'GET /api/public/blog → 200');
    eq(r.data.posts.length, 2, '2 seeded blog posts');
    const seededSlug = r.data.posts[0].slug;
    r = await anon.get('/api/public/blog/' + seededSlug);
    eq(r.status, 200, 'GET /api/public/blog/:slug → 200');
    ok(r.data.post && typeof r.data.post.body === 'string', 'blog post body present');

    r = await anon.get('/api/public/pages/about');
    eq(r.status, 200, 'GET /api/public/pages/about → 200');
    eq(r.data.key, 'about', 'page key echoed');
    r = await anon.get('/api/public/pages/nope');
    eq(r.status, 404, 'unknown CMS page → 404');

    r = await anon.get('/api/public/deals');
    eq(r.status, 200, 'GET /api/public/deals → 200');
    ok(r.data.products.length >= 2, 'deals returns discounted products');
    ok(!('auctions' in r.data), 'deals payload contains no auction records');
    r = await anon.get('/api/public/auctions');
    eq(r.status, 200, 'GET /api/public/auctions → 200');
    eq(r.data.auctions.length, 2, 'auxiliary auctions endpoint still returns 2 auctions');
    S.auctions = r.data.auctions;

    r = await anon.get('/api/does-not-exist');
    eq(r.status, 404, 'unknown API route → 404 JSON');
    ok(r.data && typeof r.data.error === 'string', 'unknown API route returns JSON error');

    // =====================================================================
    section('B. CSRF protection on mutating API calls');
    // =====================================================================
    r = await anon.post('/api/auth/login', { email: 'x@y.zz', password: 'whatever1' }, { csrf: false });
    eq(r.status, 403, 'mutating request without X-Requested-With → 403');
    includes(r.data.error, 'X-Requested-With', 'CSRF error mentions missing header');
    r = await anon.post('/api/auth/login', { email: 'x@y.zz', password: 'whatever1' }, { origin: 'http://evil.example' });
    eq(r.status, 403, 'cross-origin Origin header → 403');
    includes(r.data.error, 'Cross-origin', 'cross-origin error message');
    r = await anon.post('/api/auth/login', { email: 'demo@accspoint.io', password: 'wrong-password' }, { origin: base });
    eq(r.status, 401, 'same-origin request reaches handler (401 bad creds)');

    // =====================================================================
    section('C. Server-side one-time math CAPTCHA + registration → PENDING');
    // =====================================================================
    r = await buyer1.get('/api/auth/captcha');
    eq(r.status, 200, 'GET /api/auth/captcha → 200');
    ok(/^What is \d+ [+×-] \d+\?$/.test(r.data.question || ''), 'captcha question format', r.data.question);
    eq(r.data.expires_in, 300, 'captcha expires_in = 300s');
    ok(buyer1.jar.has('ap_sid'), 'anonymous session cookie issued for captcha');
    S.cap1 = r.data;

    r = await buyer1.post('/api/auth/register', { name: 'Test Buyer', email: 'buyer1@test.local', password: 'Passw0rd!23', captchaAnswer: '999999' });
    eq(r.status, 400, 'register with wrong captcha → 400');
    eq(r.data.captcha_invalid, true, 'wrong captcha flagged captcha_invalid');

    r = await buyer1.post('/api/auth/register', { name: 'Test Buyer', email: 'buyer1@test.local', password: 'Passw0rd!23', captchaAnswer: solveCaptcha(S.cap1.question) });
    eq(r.status, 400, 'same captcha cannot be reused even with right answer');
    eq(r.data.captcha_invalid, true, 'reused captcha flagged captcha_invalid');
    includes(r.data.error, 'captcha', 'reused captcha error mentions captcha');

    r = await buyer1.get('/api/auth/captcha');
    S.cap2 = r.data;
    r = await buyer1.post('/api/auth/register', { name: 'Test', email: 'not-an-email', password: 'Passw0rd!23', captchaAnswer: '1' });
    eq(r.status, 400, 'invalid email rejected (before captcha)');

    // A fresh captcha is needed because the previous POST did not consume it? It may still be valid; request a new one to be deterministic.
    r = await buyer1.get('/api/auth/captcha');
    S.cap3 = r.data;
    r = await buyer1.post('/api/auth/register', { name: 'Test Buyer', email: 'buyer1@test.local', password: 'short', captchaAnswer: solveCaptcha(S.cap3.question) });
    eq(r.status, 400, 'weak password rejected');
    // Captcha was consumed by the weak-password call? Validation for password happens BEFORE verifyCaptcha, so it was NOT consumed.
    r = await buyer1.post('/api/auth/register', { name: 'Test Buyer', email: 'buyer1@test.local', password: 'Passw0rd!23', captchaAnswer: solveCaptcha(S.cap3.question) });
    eq(r.status, 201, 'valid registration → 201');
    eq(r.data.pending, true, 'manual approval ON → pending=true');
    eq(r.data.user.status, 'PENDING', 'new manual-registration account is PENDING');
    eq(r.data.user.provider, 'EMAIL', 'provider EMAIL');
    ok(r.data.user.id > 0, 'user id returned');
    ok(!('password_hash' in r.data.user), 'password hash never returned');
    S.buyer1Id = r.data.user.id;

    r = await buyer1.get('/api/auth/me');
    eq(r.status, 200, 'captcha session upgraded to authenticated session');
    eq(r.data.user.status, 'PENDING', '/auth/me shows PENDING');
    eq(r.data.pending, true, '/auth/me pending=true');

    r = await buyer1.get('/api/user/overview');
    eq(r.status, 403, 'PENDING user blocked from /api/user/*');
    eq(r.data.code, 'PENDING_APPROVAL', 'error code PENDING_APPROVAL');
    r = await buyer1.get('/dashboard');
    eq(r.status, 302, 'PENDING user /dashboard → 302');
    includes(r.headers.get('location') || '', '/pending-approval', 'PENDING user redirected to /pending-approval');
    r = await buyer1.get('/admin');
    eq(r.status, 302, 'PENDING user /admin → 302');
    includes(r.headers.get('location') || '', '/pending-approval', 'PENDING user /admin redirected to /pending-approval');

    r = await buyer1.post('/api/auth/register', { name: 'Dup User', email: 'demo@accspoint.io', password: 'Passw0rd!23', captchaAnswer: '1' });
    eq(r.status, 409, 'duplicate email rejected');

    // =====================================================================
    section('D. Login, roles and admin overview/reports');
    // =====================================================================
    r = await anon.get('/api/user/overview');
    eq(r.status, 401, 'anonymous /api/user/* → 401');
    r = await anon.get('/api/admin/summary');
    eq(r.status, 401, 'anonymous /api/admin/* → 401');

    r = await demo.post('/api/auth/login', { email: 'demo@accspoint.io', password: 'Demo!2026' });
    eq(r.status, 200, 'demo login → 200');
    ok(r.data.user && r.data.user.role === 'BUYER' && r.data.user.status === 'ACTIVE', 'demo is ACTIVE BUYER');
    eq(r.data.user.balance_cents, 14550, 'demo seeded balance $145.50');
    S.demoId = r.data.user.id;
    r = await demo.get('/api/user/overview');
    eq(r.status, 200, '/api/user/overview → 200');
    eq(r.data.stats.orders_count, 1, 'demo has 1 seeded order');
    ok(r.data.recent_orders && r.data.recent_orders.length === 1, 'recent_orders returned');
    eq(r.data.user.balance_cents, 14550, 'overview exposes balance');
    r = await demo.get('/api/admin/summary');
    eq(r.status, 403, 'non-admin blocked from /api/admin/*');
    r = await demo.get('/dashboard');
    eq(r.status, 200, 'ACTIVE buyer /dashboard → 200');
    r = await demo.get('/admin');
    eq(r.status, 302, 'non-admin /admin page → 302');
    eq(r.headers.get('location'), '/', 'non-admin /admin redirected home');

    r = await admin.post('/api/auth/login', { email: 'admin@accspoint.io', password: 'wrong-password' });
    eq(r.status, 401, 'admin login with wrong password → 401');
    includes(r.data.error, 'is not correct', 'login failure message');
    r = await admin.post('/api/auth/login', { email: 'ADMIN@accspoint.io', password: 'Admin!2026' });
    eq(r.status, 200, 'admin login (case-insensitive email) → 200');
    eq(r.data.user.role, 'SUPER_ADMIN', 'admin role SUPER_ADMIN');
    r = await admin.get('/admin');
    eq(r.status, 200, 'admin /admin page → 200');

    r = await admin.get('/api/admin/summary');
    eq(r.status, 200, 'GET /api/admin/summary → 200');
    S.summary = r.data;
    ok(r.data.pending_users >= 2, 'summary counts pending users (Rafi + buyer1)', r.data.pending_users);
    eq(r.data.pending_deposits, 1, 'summary pending deposits = 1');
    ok(r.data.unread_tickets >= 1, 'summary unread tickets >= 1');
    eq(r.data.require_manual_approval, true, 'summary manual approval flag');
    eq(r.data.total_users, 5, 'summary total users = 5');

    r = await admin.get('/api/admin/overview');
    eq(r.status, 200, 'GET /api/admin/overview → 200');
    S.overview = r.data;
    ok(r.data.cards && typeof r.data.cards.total_revenue_cents === 'number', 'overview cards present');
    ok(Array.isArray(r.data.low_stock) && r.data.low_stock.length > 0, 'low stock alerts present');
    ok(r.data.low_stock.every((p) => p.stock <= 2 && typeof p.final_cents === 'number'), 'low stock items have stock<=2 and final price');
    ok(Array.isArray(r.data.top_selling) && Array.isArray(r.data.slow_moving), 'top selling + slow moving arrays');
    ok(r.data.top_selling.length >= 1, 'top selling includes seeded order product');
    eq(r.data.cards.pending_users_count, 2, 'overview pending users = 2');
    eq(r.data.cards.active_products, 6, 'overview active products = 6');

    r = await admin.get('/api/admin/reports?preset=7d');
    eq(r.status, 200, 'GET /api/admin/reports?preset=7d → 200');
    eq(r.data.daily.length, 7, '7 daily rows for 7d preset');
    ok(r.data.cards && typeof r.data.cards.revenue_cents === 'number', 'report cards present');
    ok(r.data.cards.completed_orders >= 1, 'report counts the seeded order');
    ok(Array.isArray(r.data.by_network) && r.data.by_network.length >= 1, 'donut by_network present');
    S.report7 = r.data;
    r = await admin.get('/api/admin/reports?preset=custom&from=2026-01-01&to=2026-01-03');
    eq(r.status, 200, 'custom report → 200');
    eq(r.data.daily.length, 3, 'custom range yields 3 days');
    eq(r.data.range.from, '2026-01-01', 'custom from echoed');
    eq(r.data.range.to, '2026-01-03', 'custom to echoed');
    r = await admin.get('/api/admin/reports?preset=custom&from=bad&to=2026-01-03');
    eq(r.status, 200, 'invalid custom range falls back gracefully');
    eq(r.data.range.preset, '30d', 'invalid custom range falls back to 30d');
    r = await admin.get('/api/admin/reports/export?preset=7d');
    eq(r.status, 200, 'GET /api/admin/reports/export → 200');
    includes(r.headers.get('content-type') || '', 'text/csv', 'report export is CSV');
    includes(r.text, 'Date,Orders,Revenue (USD)', 'report CSV header row');
    ok((r.text.trim().split(/\r?\n/).length) >= 8, 'report CSV has header + 7 daily rows');

    // =====================================================================
    section('E. Admin users: approval, edits, mute, ban');
    // =====================================================================
    r = await admin.get('/api/admin/users?status=PENDING');
    eq(r.status, 200, 'GET /api/admin/users?status=PENDING → 200');
    ok(r.data.users.some((u) => u.id === S.buyer1Id), 'new registration appears in pending list');
    ok(r.data.pending_users.some((u) => u.id === S.buyer1Id), 'pending banner list includes new user');
    eq(r.data.require_manual_approval, true, 'users response exposes manual approval flag');
    ok(r.data.stats.total >= 5 && r.data.stats.pending >= 2, 'user stats totals');
    ok(r.data.users.every((u) => u.status === 'PENDING'), 'status filter applied');

    r = await admin.post('/api/admin/users/' + S.buyer1Id + '/approve', {});
    eq(r.status, 200, 'approve pending user → 200');
    eq(r.data.user.status, 'ACTIVE', 'approved user is ACTIVE');
    includes(r.data.message, 'approved', 'approval message');
    r = await admin.post('/api/admin/users/' + S.buyer1Id + '/approve', {});
    eq(r.status, 409, 'approving an already active user → 409');

    r = await buyer1.get('/api/auth/me');
    eq(r.data.user.status, 'ACTIVE', 'approved user session now ACTIVE (no re-login needed)');
    r = await buyer1.get('/api/user/overview');
    eq(r.status, 200, 'approved user can access /api/user/*');
    eq(r.data.stats.unread_notifications >= 1, true, 'approval created an unread notification');
    r = await buyer1.get('/api/user/notifications');
    ok(r.data.notifications.some((n) => /approved/i.test(n.title)), 'approval notification present');
    ok(!r.data.notifications[0].is_read, 'approval notification starts unread');

    r = await admin.put('/api/admin/users/' + S.buyer1Id, { name: 'Test Buyer QA', username: 'test_buyer', email: 'buyer1@test.local', role: 'BUYER', balance: '12.50' });
    eq(r.status, 200, 'PUT /api/admin/users/:id balance edit → 200');
    eq(r.data.user.balance_cents, 1250, 'balance set to 1250 cents');
    eq(r.data.user.name, 'Test Buyer QA', 'name updated');
    r = await admin.put('/api/admin/users/' + S.buyer1Id, { email: 'not-an-email' });
    eq(r.status, 400, 'invalid email on user edit → 400');
    r = await admin.put('/api/admin/users/' + S.buyer1Id, { newPassword: 'short' });
    eq(r.status, 400, 'weak password reset rejected');
    r = await admin.put('/api/admin/users/' + S.buyer1Id, { role: 'SUPER_ADMIN' });
    eq(r.status, 200, 'promote user to SUPER_ADMIN → 200');
    eq(r.data.user.role, 'SUPER_ADMIN', 'role updated');
    r = await admin.put('/api/admin/users/' + S.buyer1Id, { role: 'BUYER' });
    eq(r.status, 200, 'demote back to BUYER → 200');
    eq(r.data.user.role, 'BUYER', 'role restored');
    r = await admin.put('/api/admin/users/1', { role: 'BUYER' });
    eq(r.status, 400, 'admin cannot demote own account');

    r = await admin.post('/api/admin/users/' + S.buyer1Id + '/mute', { muted: true });
    eq(r.status, 200, 'mute user → 200');
    eq(r.data.user.muted, true, 'user muted flag set');
    r = await buyer1.post('/api/user/support/tickets', { subject: 'Muted test', message: 'This should be blocked by the mute.' });
    eq(r.status, 403, 'muted user cannot open support tickets');
    includes(r.data.error, 'muted', 'muted error message');
    r = await admin.post('/api/admin/users/1/mute', { muted: true });
    eq(r.status, 400, 'admin cannot mute own account');
    r = await admin.post('/api/admin/users/' + S.buyer1Id + '/mute', { muted: false });
    eq(r.status, 200, 'unmute user → 200');
    eq(r.data.user.muted, false, 'muted cleared');

    r = await admin.post('/api/admin/users/' + S.buyer1Id + '/ban', { banned: true, reason: 'Smoke test ban' });
    eq(r.status, 200, 'ban user → 200');
    eq(r.data.user.status, 'BANNED', 'user status BANNED');
    r = await buyer1.get('/api/user/overview');
    eq(r.status, 401, 'banned user sessions revoked immediately → 401');
    r = await buyer1.post('/api/auth/login', { email: 'buyer1@test.local', password: 'Passw0rd!23' });
    eq(r.status, 403, 'banned user cannot sign back in → 403');
    includes(r.data.error, 'banned', 'banned login message');
    r = await admin.post('/api/admin/users/1/ban', { banned: true });
    eq(r.status, 400, 'admin cannot ban own account');
    r = await admin.post('/api/admin/users/' + S.buyer1Id + '/ban', { banned: false });
    eq(r.status, 200, 'unban user → 200');
    eq(r.data.user.status, 'ACTIVE', 'unbanned user ACTIVE again');
    r = await buyer1.post('/api/auth/login', { email: 'buyer1@test.local', password: 'Passw0rd!23' });
    eq(r.status, 200, 'unbanned user can sign in again');
    eq(r.data.user.balance_cents, 1250, 'balance preserved across ban/unban');

    // =====================================================================
    section('F. Coupons, server-side quotes and atomic checkout');
    // =====================================================================
    r = await demo.post('/api/user/coupons/validate', { productId: 1, qty: 1, code: 'WELCOME10' });
    eq(r.status, 200, 'validate WELCOME10 → 200');
    eq(r.data.ok, true, 'WELCOME10 accepted');
    eq(r.data.subtotal_cents, 1039, 'subtotal 1039');
    eq(r.data.discount_cents, 104, '10% discount = 104 cents');
    eq(r.data.total_cents, 935, 'total = 935 cents');
    r = await demo.post('/api/user/coupons/validate', { productId: 1, qty: 1, code: 'NOPE' });
    eq(r.status, 200, 'invalid coupon validate → 200 ok:false');
    eq(r.data.ok, false, 'invalid coupon rejected');
    eq(r.data.message, 'Invalid coupon code.', 'invalid coupon message');
    r = await demo.post('/api/user/coupons/validate', { productId: 4, qty: 1, code: 'FLAT5' });
    eq(r.data.ok, false, 'FLAT5 rejected below $25 minimum (Canva $7.49)');
    includes(r.data.message, 'Minimum order', 'FLAT5 minimum message');
    r = await demo.post('/api/user/coupons/validate', { productId: 3, qty: 1, code: 'FLAT5' });
    eq(r.data.ok, true, 'FLAT5 accepted on $29 JetBrains');
    eq(r.data.discount_cents, 500, 'FLAT5 discount 500 cents');
    eq(r.data.total_cents, 2400, 'FLAT5 total 2400 cents');
    r = await demo.post('/api/user/coupons/validate', { productId: 3, qty: 1, code: 'flat5' });
    eq(r.data.ok, true, 'coupon codes are case-insensitive');

    r = await demo.get('/api/user/checkout/windows-11-pro-retail?qty=1&coupon=WELCOME10');
    eq(r.status, 200, 'checkout quote → 200');
    eq(r.data.unit_cents, 1039, 'quote unit price 1039');
    eq(r.data.subtotal_cents, 1039, 'quote subtotal 1039');
    eq(r.data.discount_cents, 104, 'quote discount 104');
    eq(r.data.total_cents, 935, 'quote total 935');
    eq(r.data.balance_before_cents, 14550, 'quote balance before 14550');
    eq(r.data.balance_after_cents, 13615, 'quote balance after 13615');
    eq(r.data.sufficient, true, 'quote sufficient=true');
    eq(r.data.coupon.code, 'WELCOME10', 'quote coupon echoed');
    eq(r.data.product.stock, 3, 'quote shows live stock');
    r = await demo.get('/api/user/checkout/windows-11-pro-retail?qty=1&coupon=BOGUS');
    ok(r.data.coupon && typeof r.data.coupon.error === 'string', 'invalid coupon reported on quote');
    eq(r.data.discount_cents, 0, 'invalid coupon yields 0 discount');
    eq(r.data.total_cents, 1039, 'invalid coupon total = subtotal');
    r = await demo.get('/api/user/checkout/windows-11-pro-retail?qty=99');
    eq(r.status, 200, 'quote clamps qty');
    eq(r.data.qty, 20, 'quote qty clamps at MAX_QTY 20');
    eq(r.data.max_qty, 3, 'quote max_qty = live stock');
    r = await anon.get('/api/user/checkout/windows-11-pro-retail');
    eq(r.status, 401, 'anonymous quote → 401');

    // --- insufficient funds: must roll back completely ---
    r = await buyer1.post('/api/user/checkout', { slug: 'jetbrains-all-products-1y', qty: 1 });
    eq(r.status, 400, 'checkout without enough balance → 400');
    eq(r.data.code, 'INSUFFICIENT_FUNDS', 'INSUFFICIENT_FUNDS code');
    includes(r.data.error, 'Insufficient wallet balance', 'insufficient funds message');
    r = await buyer1.get('/api/auth/me');
    eq(r.data.user.balance_cents, 1250, 'failed checkout left balance untouched');
    r = await anon.get('/api/public/products/jetbrains-all-products-1y');
    eq(r.data.product.stock, 2, 'failed checkout left stock untouched');

    // --- invalid coupon: must roll back completely ---
    r = await demo.post('/api/user/checkout', { slug: 'windows-11-pro-retail', qty: 1, couponCode: 'BOGUS' });
    eq(r.status, 400, 'checkout with invalid coupon → 400');
    eq(r.data.code, 'COUPON_INVALID', 'COUPON_INVALID code');
    r = await demo.get('/api/auth/me');
    eq(r.data.user.balance_cents, 14550, 'invalid coupon checkout left balance untouched');

    // --- oversell: must roll back completely ---
    r = await demo.post('/api/user/checkout', { slug: 'windows-11-pro-retail', qty: 5 });
    eq(r.status, 409, 'checkout above stock → 409');
    eq(r.data.code, 'OUT_OF_STOCK', 'OUT_OF_STOCK code');
    includes(r.data.error, 'Only 3 unit(s) left', 'oversell message states remaining stock');
    r = await demo.get('/api/auth/me');
    eq(r.data.user.balance_cents, 14550, 'oversell attempt left balance untouched');
    r = await anon.get('/api/public/products/windows-11-pro-retail');
    eq(r.data.product.stock, 3, 'oversell attempt left stock untouched');

    // --- bad quantities ---
    r = await demo.post('/api/user/checkout', { slug: 'windows-11-pro-retail', qty: 0 });
    eq(r.status, 400, 'qty 0 rejected');
    r = await demo.post('/api/user/checkout', { slug: 'windows-11-pro-retail', qty: 21 });
    eq(r.status, 400, 'qty 21 rejected');
    r = await demo.post('/api/user/checkout', { slug: 'no-such-product', qty: 1 });
    eq(r.status, 404, 'unknown product checkout → 404');

    // --- successful purchase with coupon ---
    S.demoBalance = 14550;
    r = await demo.post('/api/user/checkout', { slug: 'windows-11-pro-retail', qty: 1, couponCode: 'welcome10' });
    eq(r.status, 201, 'checkout with WELCOME10 → 201');
    S.demoOrder = r.data.order;
    ok(r.data.order && /^ORD-\d+/.test(r.data.order.order_code), 'order code generated');
    eq(r.data.order.status, 'COMPLETED', 'order COMPLETED');
    eq(r.data.order.qty, 1, 'order qty 1');
    eq(r.data.order.unit_price_cents, 1039, 'order unit price from server');
    eq(r.data.order.subtotal_cents, 1039, 'order subtotal');
    eq(r.data.order.discount_cents, 104, 'order discount');
    eq(r.data.order.total_cents, 935, 'order total 935');
    eq(r.data.order.coupon_code, 'WELCOME10', 'normalised coupon code stored');
    eq(r.data.order.balance_before_cents, 14550, 'order balance_before');
    eq(r.data.order.balance_after_cents, 13615, 'order balance_after');
    eq(r.data.order.keys.length, 1, 'exactly 1 key delivered');
    ok(typeof r.data.order.keys[0].key_value === 'string' && r.data.order.keys[0].key_value.length > 10, 'delivered key value present');

    r = await demo.get('/api/auth/me');
    eq(r.data.user.balance_cents, 13615, 'wallet debited by 935');
    S.demoBalance = 13615;
    r = await demo.get('/api/user/orders');
    ok(r.data.orders.some((o) => o.order_code === S.demoOrder.order_code && o.keys.length === 1), 'order appears in /api/user/orders with keys');
    eq(r.data.pagination.total, 2, 'demo now has 2 orders');
    r = await demo.get('/api/user/orders/' + S.demoOrder.order_code);
    eq(r.status, 200, 'order lookup by code works');
    eq(r.data.order.total_cents, 935, 'order lookup returns persisted totals');
    r = await demo.get('/api/user/orders/ORD-9041');
    eq(r.data.order.product_slug, 'adobe-cc-all-apps-1m', 'seeded order still accessible');
    r = await buyer1.get('/api/user/orders/' + S.demoOrder.order_code);
    eq(r.status, 404, 'other users cannot read this order');

    r = await anon.get('/api/public/products/windows-11-pro-retail');
    eq(r.data.product.stock, 2, 'stock decremented to 2 after purchase');
    r = await admin.get('/api/admin/products/1/keys');
    eq(r.data.counts.ALL, 4, 'windows has 4 total keys');
    eq(r.data.counts.UNSOLD, 2, 'UNSOLD keys = 2');
    eq(r.data.counts.HOLD, 1, 'HOLD keys = 1');
    eq(r.data.counts.SOLD, 1, 'SOLD keys = 1');

    r = await admin.get('/api/admin/coupons?search=WELCOME10');
    S.welcomeCoupon = (r.data.coupons || [])[0];
    eq(S.welcomeCoupon.used_count, 43, 'coupon used_count incremented to 43');
    const redemptionRow = await db.prepare('SELECT * FROM coupon_redemptions WHERE order_id = ?').get(S.demoOrder.id);
    ok(!!redemptionRow && redemptionRow.discount_cents === 104, 'coupon_redemptions row written with discount');
    const orderKeyRows = await db.prepare('SELECT * FROM order_keys WHERE order_id = ?').all(S.demoOrder.id);
    eq(orderKeyRows.length, 1, 'order_keys row written');
    const pkRow = await db.prepare('SELECT * FROM product_keys WHERE id = ?').get(orderKeyRows[0].product_key_id);
    eq(pkRow.status, 'SOLD', 'product key marked SOLD');
    eq(pkRow.order_id, S.demoOrder.id, 'product key linked to order');

    // per-user usage limit re-checked inside checkout
    r = await demo.post('/api/user/checkout', { slug: 'windows-11-pro-retail', qty: 1, couponCode: 'WELCOME10' });
    eq(r.status, 400, 'second use of WELCOME10 by same user → 400');
    eq(r.data.code, 'COUPON_INVALID', 'per-user coupon limit surfaced as COUPON_INVALID');
    includes(r.data.error, 'maximum number of times', 'per-user coupon message');
    r = await demo.get('/api/auth/me');
    eq(r.data.user.balance_cents, 13615, 'rejected coupon checkout did not debit wallet');
    r = await anon.get('/api/public/products/windows-11-pro-retail');
    eq(r.data.product.stock, 2, 'rejected coupon checkout did not consume stock');

    // =====================================================================
    section('G. Crypto deposits: validation, duplicate TXID, manual review, wallets');
    // =====================================================================
    S.uploadedFiles = [];
    r = await buyer1.get('/api/public/wallets');
    eq(r.status, 200, 'public wallets → 200');
    const trcWallet = r.data.wallets.find((w) => w.network === 'USDT_TRC20');
    ok(!!trcWallet && /^T/.test(trcWallet.address), 'USDT_TRC20 active wallet exposed');

    r = await buyer1.post('/api/user/deposits', { network: 'USDT_TRC20', amount: 25, txHash: 'TX-SMOKE-UNIQUE-0001' });
    eq(r.status, 201, 'create deposit → 201');
    S.dep1 = r.data.deposit;
    ok(/^DEP-\d+/.test(S.dep1.ref), 'deposit reference DEP-XXXX generated', S.dep1.ref);
    eq(S.dep1.status, 'PENDING', 'new deposit is PENDING');
    eq(S.dep1.amount_cents, 2500, 'deposit amount stored in cents (2500)');
    eq(S.dep1.network, 'USDT_TRC20', 'deposit network stored');
    eq(S.dep1.wallet_address, trcWallet.address, 'deposit snapshots the wallet address');

    r = await buyer1.post('/api/user/deposits', { network: 'USDT_TRC20', amount: 25, txHash: 'TX-SMOKE-UNIQUE-0001' });
    eq(r.status, 409, 'duplicate TXID → 409');
    eq(r.data.error, DUPLICATE_TX_MESSAGE, 'duplicate TXID returns the exact required message');
    eq(r.data.code, 'DUPLICATE_TX', 'duplicate TXID code');
    r = await demo.post('/api/user/deposits', { network: 'USDT_TRC20', amount: 30, txHash: 'tx-smoke-unique-0001' });
    eq(r.status, 409, 'TXID duplicate check is case-insensitive across users');
    eq(r.data.error, DUPLICATE_TX_MESSAGE, 'lowercase duplicate returns exact message');
    eq((await db.prepare("SELECT COUNT(*) c FROM deposits WHERE LOWER(TRIM(tx_hash)) = 'tx-smoke-unique-0001'").get()).c, 1, 'only one deposit row exists for that normalised TXID');

    r = await buyer1.post('/api/user/deposits', { network: 'USDT_BEP20', amount: '12.00', txHash: '0xSMOKEBEEF00000000000000000000000000000000000000000000000000000001' });
    eq(r.status, 201, 'second deposit (BEP20 $12) → 201');
    S.dep2 = r.data.deposit;

    r = await buyer1.post('/api/user/deposits', { network: 'USDT_ERC20', amount: 5, txHash: 'TX-SMOKE-BELOW-MIN-0001' });
    eq(r.status, 400, 'below network minimum rejected (ERC20 min $10)');
    includes(r.data.error, '$10.00', 'minimum error names the effective minimum');
    r = await buyer1.post('/api/user/deposits', { network: 'USDT_TRC20', amount: 0.5, txHash: 'TX-SMOKE-BELOW-MIN-0002' });
    eq(r.status, 400, 'below global $1 minimum rejected');
    r = await buyer1.post('/api/user/deposits', { network: 'NOPE_NET', amount: 25, txHash: 'TX-SMOKE-UNKNOWN-NET-01' });
    eq(r.status, 400, 'unknown/inactive network rejected');
    r = await buyer1.post('/api/user/deposits', { network: 'USDT_TRC20', amount: 25, txHash: 'abc' });
    eq(r.status, 400, 'short TXID rejected');
    r = await buyer1.post('/api/user/deposits', { network: 'USDT_TRC20', amount: 25, txHash: 'TX SMOKE WITH SPACES 0001' });
    eq(r.status, 400, 'TXID with spaces rejected');
    r = await anon.post('/api/user/deposits', { network: 'USDT_TRC20', amount: 25, txHash: 'TX-SMOKE-ANON-000001' });
    eq(r.status, 401, 'anonymous deposit → 401');

    r = await buyer1.get('/api/user/deposits');
    eq(r.status, 200, 'user deposits list → 200');
    eq(r.data.pagination.total, 2, 'buyer1 has 2 deposits');
    ok(r.data.deposits.every((d) => ['PENDING', 'APPROVED', 'REJECTED'].includes(d.status)), 'deposit rows carry status');

    r = await admin.get('/api/admin/deposits');
    eq(r.status, 200, 'admin deposits → 200');
    eq(r.data.stats.pending_count, 3, 'pending deposits = seeded DEP-8821 + 2 new');
    ok(r.data.wallets.some((w) => w.network === 'USDT_TRC20'), 'deposit filters include wallets');
    const adminDep1 = r.data.deposits.find((d) => d.id === S.dep1.id);
    ok(!!adminDep1 && adminDep1.user_email === 'buyer1@test.local', 'admin deposit row includes user email');

    r = await admin.post('/api/admin/deposits/' + S.dep2.id + '/reject', { note: '' });
    eq(r.status, 400, 'reject without note → 400');
    r = await admin.post('/api/admin/deposits/' + S.dep2.id + '/reject', { note: 'no' });
    eq(r.status, 400, 'reject with <3 char note → 400');
    r = await admin.post('/api/admin/deposits/' + S.dep2.id + '/reject', { note: 'TX not found on chain' });
    eq(r.status, 200, 'reject deposit with note → 200');
    eq(r.data.deposit.status, 'REJECTED', 'rejected deposit status REJECTED');
    eq(r.data.deposit.admin_note, 'TX not found on chain', 'rejection note persisted');
    r = await admin.post('/api/admin/deposits/' + S.dep2.id + '/reject', { note: 'again please' });
    eq(r.status, 409, 'double reject → 409');
    r = await admin.post('/api/admin/deposits/' + S.dep2.id + '/approve', {});
    eq(r.status, 409, 'approving a rejected deposit → 409');

    r = await admin.post('/api/admin/deposits/' + S.dep1.id + '/approve', { note: 'Verified on Tronscan' });
    eq(r.status, 200, 'approve deposit → 200');
    eq(r.data.deposit.status, 'APPROVED', 'approved deposit status APPROVED');
    eq(r.data.new_balance_cents, 3750, 'new balance = 1250 + 2500');
    includes(r.data.message, '25.00', 'approval message states credited amount');
    r = await admin.post('/api/admin/deposits/' + S.dep1.id + '/approve', {});
    eq(r.status, 409, 'double approve → 409 (no double credit)');
    r = await buyer1.get('/api/auth/me');
    eq(r.data.user.balance_cents, 3750, 'buyer1 balance credited exactly once (3750)');
    r = await buyer1.get('/api/user/notifications');
    ok(r.data.notifications.some((n) => /Deposit DEP-/.test(n.title) && /approved/i.test(n.title)), 'deposit approval notification created');
    r = await buyer1.get('/api/user/deposits');
    eq(r.data.deposits.find((d) => d.id === S.dep1.id).status, 'APPROVED', 'user sees deposit APPROVED');
    r = await admin.get('/api/admin/deposits?status=PENDING');
    eq(r.data.pagination.total, 1, 'only seeded DEP-8821 remains pending');
    eq(r.data.deposits[0].ref, 'DEP-8821', 'remaining pending deposit is DEP-8821');

    // --- wallets CRUD ---
    r = await admin.get('/api/admin/wallets');
    eq(r.status, 200, 'admin wallets → 200');
    eq(r.data.wallets.length, 7, '7 seeded wallets');
    ok(r.data.fallbacks && typeof r.data.fallbacks.trc20 === 'string', 'wallet fallbacks exposed');
    const trcWalletId = r.data.wallets.find((w) => w.network === 'USDT_TRC20').id;

    r = await admin.post('/api/admin/wallets', { network: '!!!', label: 'Bad', address: '0x1234567890', min_amount: '2' });
    eq(r.status, 400, 'invalid wallet network code (empty after sanitising) → 400');
    r = await admin.post('/api/admin/wallets', { network: 'USDT_TRC20', label: 'Dup', address: '0x1234567890', min_amount: '2' });
    eq(r.status, 409, 'duplicate wallet network → 409');
    r = await admin.post('/api/admin/wallets', { network: 'USDT_ARB', label: 'USDT (Arbitrum One)', address: '0xABC1234567890abc1234567890abc1234567890a', min_amount: '0.50' });
    eq(r.status, 400, 'wallet minimum below $1 → 400');
    r = await admin.post('/api/admin/wallets', { network: 'USDT_ARB', label: 'USDT (Arbitrum One)', address: '0xABC1234567890abc1234567890abc1234567890a', min_amount: '2', warning: 'Arbitrum One only', active: true });
    eq(r.status, 201, 'add wallet → 201');
    S.arbWallet = r.data.wallet;
    eq(r.data.wallet.min_amount_cents, 200, 'wallet min amount 200 cents');
    eq(r.data.wallets.length, 8, 'wallet list updated to 8');
    r = await anon.get('/api/public/wallets');
    const arbPublic = r.data.wallets.find((w) => w.network === 'USDT_ARB');
    ok(!!arbPublic && arbPublic.min_amount_cents === 200, 'new wallet live on storefront instantly');

    r = await admin.put('/api/admin/wallets/' + S.arbWallet.id, { network: 'USDT_ARB', label: 'USDT (Arbitrum)', address: '0xABC1234567890abc1234567890abc1234567890a', min_amount: '3.00', warning: 'Arbitrum One only', active: true });
    eq(r.status, 200, 'update wallet → 200');
    eq(r.data.wallets.find((w) => w.network === 'USDT_ARB').min_amount_cents, 300, 'wallet minimum updated to $3');
    eq(r.data.wallets.find((w) => w.network === 'USDT_ARB').label, 'USDT (Arbitrum)', 'wallet label updated');

    r = await admin.del('/api/admin/wallets/' + S.arbWallet.id);
    eq(r.status, 200, 'delete unused wallet → 200');
    eq(r.data.wallets.length, 7, 'wallet removed');
    r = await admin.del('/api/admin/wallets/' + trcWalletId);
    eq(r.status, 409, 'cannot delete wallet with pending deposits → 409');
    includes(r.data.error, 'pending deposit', 'delete conflict explains pending deposits');

    // =====================================================================
    section('H. Admin orders: key replacement, refunds, warranty tickets');
    // =====================================================================
    r = await buyer1.get('/api/user/checkout/canva-pro-team-invite?qty=1');
    eq(r.status, 200, 'quote Canva for buyer1 → 200');
    S.canvaUnit = r.data.unit_cents;
    r = await buyer1.post('/api/user/checkout', { slug: 'canva-pro-team-invite', qty: 1 });
    eq(r.status, 201, 'buyer1 buys Canva seat → 201');
    S.b1Order = r.data.order;
    eq(S.b1Order.balance_after_cents, 3750 - S.canvaUnit, 'balance after Canva = 3750 - price');
    const oldCanvaKey = S.b1Order.keys[0].key_value;
    ok(typeof oldCanvaKey === 'string' && oldCanvaKey.length > 3, 'Canva key delivered to buyer1');

    r = await admin.get('/api/admin/orders?search=' + encodeURIComponent(S.b1Order.order_code));
    eq(r.status, 200, 'admin orders search → 200');
    eq(r.data.orders.length, 1, 'order search returns exactly the new order');
    eq(r.data.orders[0].user_email, 'buyer1@test.local', 'admin order row includes buyer email');
    ok(r.data.stats && typeof r.data.stats.revenue === 'number', 'order stats present');

    r = await admin.post('/api/admin/orders/' + S.b1Order.id + '/replace', {});
    eq(r.status, 200, 'replace keys on order → 200');
    const newCanvaKey = r.data.order.keys[0].key_value;
    ok(newCanvaKey !== oldCanvaKey, 'replacement key differs from original');
    const oldKeyRow = await db.prepare('SELECT * FROM product_keys WHERE product_id = 4 AND value = ?').get(oldCanvaKey);
    const newKeyRow = await db.prepare('SELECT * FROM product_keys WHERE product_id = 4 AND value = ?').get(newCanvaKey);
    ok(oldKeyRow && oldKeyRow.status === 'HOLD', 'old key moved to HOLD');
    ok(newKeyRow && newKeyRow.status === 'SOLD' && newKeyRow.order_id === S.b1Order.id, 'new key marked SOLD and linked to order');
    r = await buyer1.get('/api/user/orders/' + S.b1Order.id);
    eq(r.data.order.keys[0].key_value, newCanvaKey, 'customer sees the replaced key');

    r = await admin.post('/api/admin/orders/' + S.b1Order.id + '/refund', { note: 'Customer request' });
    eq(r.status, 200, 'refund order → 200');
    eq(r.data.order.status, 'REFUNDED', 'order status REFUNDED');
    r = await admin.post('/api/admin/orders/' + S.b1Order.id + '/refund', { note: 'again' });
    eq(r.status, 409, 'double refund → 409');
    r = await buyer1.get('/api/auth/me');
    eq(r.data.user.balance_cents, 3750, 'refund returned full order total to buyer wallet');
    r = await admin.post('/api/admin/orders/' + S.b1Order.id + '/replace', {});
    eq(r.status, 400, 'cannot replace keys on refunded order → 400');
    r = await admin.post('/api/admin/orders/999999/refund', {});
    eq(r.status, 404, 'refund unknown order → 404');
    r = await buyer1.get('/api/user/orders/' + S.b1Order.id);
    eq(r.data.order.status, 'REFUNDED', 'customer sees REFUNDED status');

    r = await buyer1.post('/api/user/checkout', { slug: 'jetbrains-all-products-1y', qty: 1 });
    eq(r.status, 201, 'buyer1 buys JetBrains → 201');
    S.b1Order2 = r.data.order;
    eq(S.b1Order2.balance_after_cents, 850, 'balance after JetBrains = 3750 - 2900 = 850');
    r = await buyer1.post('/api/user/orders/' + S.b1Order2.id + '/replacement', { reason: 'License rejected by vendor' });
    eq(r.status, 201, 'warranty replacement request → 201');
    ok(/^TKT-\d+$/.test(r.data.ticket_code || ''), 'replacement creates a TKT ticket', r.data.ticket_code);
    S.warrantyTicketCode = r.data.ticket_code;
    r = await buyer1.post('/api/user/orders/' + S.b1Order2.id + '/replacement', { reason: 'duplicate' });
    eq(r.status, 200, 'second warranty request returns existing ticket');
    eq(r.data.existing, true, 'existing flag set');
    eq(r.data.ticket_code, S.warrantyTicketCode, 'same ticket code returned');
    r = await buyer1.post('/api/user/orders/' + S.b1Order.id + '/replacement', { reason: 'refunded order' });
    eq(r.status, 400, 'refunded order cannot be replaced by customer');
    r = await buyer1.post('/api/user/orders/' + S.demoOrder.id + '/replacement', { reason: 'not mine' });
    eq(r.status, 404, 'customer cannot request replacement on someone else order');


    // =====================================================================
    section('I. Admin catalogue: products, keys, reorder, categories, uploads');
    // =====================================================================
    r = await admin.post('/api/admin/products', {
      name: 'Smoke Test Tool Pro', price: '19.99', discountPercent: 15, emoji: '🧪', imageUrl: '',
      shortDesc: 'Short smoke description', fullDesc: '<b>Hello</b> <script>1</script>', descIsCode: true,
      format: 'email:pass', warranty: '30 Days', region: 'Global', delivery: 'Instant',
      isInstant: true, isPinned: false, isFeatured: false, isActive: true,
      categoryName: 'Smoke Category', subcategoryName: 'Smoke Sub',
      initialKeys: 'SMOKE-KEY-0001\nSMOKE-KEY-0002\nSMOKE-KEY-0001\n\n'
    });
    eq(r.status, 201, 'create product with keys → 201');
    S.smokeProd = r.data.product;
    eq(S.smokeProd.slug, 'smoke-test-tool-pro', 'slug auto-generated from name');
    eq(S.smokeProd.final_cents, 1699, 'server final price 1699 (1999 - 15%)');
    eq(S.smokeProd.stock, 2, '2 unique initial keys (dupes skipped)');
    eq(r.data.keys_added, 2, 'keys_added = 2');
    eq(S.smokeProd.path, '/smoke-category/smoke-sub/smoke-test-tool-pro', 'canonical product path includes category + subcategory');
    ok(S.smokeProd.desc_is_code === true, 'desc_is_code preserved for admin');

    r = await anon.get('/api/public/products/smoke-test-tool-pro');
    eq(r.status, 200, 'new product public detail → 200');
    ok(!r.text.includes('SMOKE-KEY'), 'public product detail never leaks UNSOLD keys');
    eq(r.data.product.final_cents, 1699, 'public price server-computed');
    ok(r.data.product.full_desc === '<b>Hello</b> <script>1</script>' && r.data.product.desc_is_code === true, 'public detail carries description + code flag so the UI can render it in a sandboxed iframe');
    r = await anon.get('/api/public/products');
    const listedSmoke = r.data.products.find((p) => p.slug === 'smoke-test-tool-pro');
    ok(!!listedSmoke && !('full_desc' in listedSmoke) && !('desc_is_code' in listedSmoke), 'storefront list payload omits full description fields');

    r = await admin.get('/api/admin/products/' + S.smokeProd.id);
    eq(r.data.product.full_desc, '<b>Hello</b> <script>1</script>', 'admin detail returns raw description HTML for sandboxed render');

    r = await admin.post('/api/admin/products', { name: 'Dup Slug Product', slug: 'smoke-test-tool-pro', price: '5', categoryId: S.smokeProd.category_id });
    eq(r.status, 409, 'duplicate product slug → 409');
    r = await admin.post('/api/admin/products', { name: 'Bad Price', price: 'abc', categoryId: S.smokeProd.category_id });
    eq(r.status, 400, 'invalid price → 400');
    r = await admin.post('/api/admin/products', { name: 'Zero Price', price: '0', categoryId: S.smokeProd.category_id });
    eq(r.status, 400, 'zero price → 400');
    r = await admin.post('/api/admin/products', { name: 'No Category Product', price: '5' });
    eq(r.status, 400, 'missing category → 400');

    r = await admin.get('/api/admin/products?search=smoke');
    eq(r.status, 200, 'admin product search → 200');
    eq(r.data.products.length, 1, 'search finds the smoke product');
    eq(r.data.stats.total_products, 7, 'stats total_products = 7');
    eq(r.data.stats.active_products, 7, 'stats active_products = 7');
    ok(r.data.stats.unsold_keys > 0, 'stats include unsold key count');
    r = await anon.get('/api/public/products?search=smoke');
    eq(r.data.products.length, 1, 'storefront search finds it');

    r = await admin.post('/api/admin/products/' + S.smokeProd.id + '/keys', { keys: ['SMOKE-KEY-0003', 'SMOKE-KEY-0004', 'SMOKE-KEY-0001'] });
    eq(r.status, 201, 'add keys array → 201');
    eq(r.data.added, 2, '2 new keys added');
    eq(r.data.skipped, 1, '1 duplicate skipped');
    eq(r.data.counts.UNSOLD, 4, 'UNSOLD count now 4');
    r = await admin.post('/api/admin/products/' + S.smokeProd.id + '/keys', { text: 'SMOKE-KEY-0005\nSMOKE-KEY-0006\n' });
    eq(r.status, 201, 'add keys text → 201');
    eq(r.data.added, 2, '2 more keys added');
    eq(r.data.counts.ALL, 6, 'ALL count 6');
    r = await admin.post('/api/admin/products/' + S.smokeProd.id + '/keys', { keys: [] });
    eq(r.status, 400, 'empty key list rejected');

    r = await admin.get('/api/admin/products/' + S.smokeProd.id + '/keys?status=UNSOLD&search=0001');
    eq(r.status, 200, 'admin keys list → 200');
    eq(r.data.keys.length, 1, 'search filters to 1 key');
    eq(r.data.keys[0].status, 'UNSOLD', 'status filter applied');
    r = await admin.get('/api/admin/products/' + S.smokeProd.id + '/keys?status=HOLD');
    eq(r.data.keys.length, 0, 'HOLD filter empty');
    r = await admin.get('/api/admin/products/' + S.smokeProd.id + '/keys');
    eq(r.data.counts.ALL, 6, 'all keys counts ALL 6');
    S.smokeKeyIds = r.data.keys.map((k) => k.id);
    S.smokeKeys = r.data.keys;

    r = await admin.post('/api/admin/keys/bulk', { action: 'hold', ids: S.smokeKeyIds.slice(0, 2) });
    eq(r.status, 200, 'bulk hold → 200');
    eq(r.data.changed, 2, '2 keys put on HOLD');
    r = await admin.get('/api/admin/products/' + S.smokeProd.id + '/keys');
    eq(r.data.counts.HOLD, 2, 'HOLD count 2');
    eq(r.data.counts.UNSOLD, 4, 'UNSOLD count 4');
    r = await admin.post('/api/admin/keys/bulk', { action: 'unsold', ids: S.smokeKeyIds.slice(0, 2) });
    eq(r.data.changed, 2, 'bulk unsold restores 2 keys');
    r = await admin.get('/api/admin/products/' + S.smokeProd.id + '/keys');
    eq(r.data.counts.UNSOLD, 6, 'UNSOLD back to 6');
    const soldKeyId = orderKeyRows[0].product_key_id;
    const deletedKeyValue = S.smokeKeys.find((k) => k.id === S.smokeKeyIds[0]).value;
    r = await admin.post('/api/admin/keys/bulk', { action: 'delete', ids: [soldKeyId, ...S.smokeKeyIds.slice(0, 1)] });
    eq(r.status, 200, 'bulk delete mixed selection → 200');
    eq(r.data.changed, 1, 'only the non-SOLD key was deleted');
    eq(r.data.skipped, 1, 'SOLD key skipped');
    ok(!!await db.prepare('SELECT 1 FROM product_keys WHERE id = ?').get(soldKeyId), 'SOLD key still exists');
    r = await admin.post('/api/admin/keys/bulk', { action: 'nuke', ids: [1] });
    eq(r.status, 400, 'unknown bulk action rejected');
    r = await admin.post('/api/admin/keys/bulk', { action: 'hold', ids: [] });
    eq(r.status, 400, 'bulk action with no ids rejected');

    r = await admin.get('/api/admin/products/' + S.smokeProd.id + '/keys/export?status=UNSOLD');
    eq(r.status, 200, 'keys export → 200');
    includes(r.headers.get('content-type') || '', 'text/csv', 'keys export is CSV');
    includes(r.text, 'id,key,status,order_code,created_at,updated_at', 'keys CSV header');
    includes(r.text, 'SMOKE-KEY-0002', 'keys CSV contains UNSOLD key value');
    ok(!r.text.includes(deletedKeyValue), 'deleted key absent from export');

    r = await admin.put('/api/admin/products/' + S.smokeProd.id, {
      name: 'Smoke Test Tool Pro v2', slug: 'smoke-test-tool-pro', price: '24.50', discountPercent: 10, emoji: '🧪', imageUrl: '',
      shortDesc: 'Updated short', fullDesc: 'Plain description', descIsCode: false, format: 'email:pass', warranty: '30 Days',
      region: 'Global', delivery: 'Instant', isInstant: true, isPinned: false, isFeatured: false, isActive: false,
      categoryId: S.smokeProd.category_id, subcategoryId: S.smokeProd.subcategory_id
    });
    eq(r.status, 200, 'update product → 200');
    eq(r.data.product.name, 'Smoke Test Tool Pro v2', 'name updated');
    eq(r.data.product.final_cents, 2205, 'final price updated to 2205');
    eq(r.data.product.is_active, false, 'product deactivated');
    r = await anon.get('/api/public/products/smoke-test-tool-pro');
    eq(r.status, 404, 'inactive product hidden from storefront');
    r = await admin.get('/api/admin/products?status=inactive');
    ok(r.data.products.some((p) => p.id === S.smokeProd.id), 'status=inactive filter finds it');
    r = await admin.post('/api/admin/products/bulk', { action: 'activate', ids: [S.smokeProd.id] });
    eq(r.status, 200, 'bulk activate product → 200');
    eq(r.data.changed, 1, '1 product activated');
    r = await anon.get('/api/public/products/smoke-test-tool-pro');
    eq(r.status, 200, 'reactivated product visible again');
    r = await admin.post('/api/admin/products/bulk', { action: 'bogus', ids: [S.smokeProd.id] });
    eq(r.status, 400, 'unknown products bulk action → 400');

    r = await admin.post('/api/admin/products/' + S.smokeProd.id + '/reorder', { direction: 'top' });
    eq(r.status, 200, 'reorder to top → 200');
    r = await admin.get('/api/admin/products');
    eq(r.data.products[0].id, S.smokeProd.id, 'product now first in default order');
    r = await admin.post('/api/admin/products/' + S.smokeProd.id + '/reorder', { direction: 'down' });
    r = await admin.get('/api/admin/products');
    eq(r.data.products[1].id, S.smokeProd.id, 'reorder down moves to second position');
    r = await admin.post('/api/admin/products/' + S.smokeProd.id + '/reorder', { direction: 'bottom' });
    r = await admin.get('/api/admin/products');
    eq(r.data.products[r.data.products.length - 1].id, S.smokeProd.id, 'reorder to bottom');
    r = await admin.post('/api/admin/products/' + S.smokeProd.id + '/reorder', { direction: 'sideways' });
    eq(r.status, 400, 'invalid reorder direction → 400');
    r = await admin.post('/api/admin/products/' + S.smokeProd.id + '/reorder', { direction: 'up' });
    eq(r.status, 200, 'reorder up → 200');
    r = await admin.get('/api/admin/products');
    ok(r.data.products[r.data.products.length - 2].id === S.smokeProd.id, 'reorder up moves one position up');

    r = await admin.post('/api/admin/products', { name: 'Temp Delete Me', price: '3', categoryId: S.smokeProd.category_id });
    eq(r.status, 201, 'create disposable product → 201');
    S.tempProdId = r.data.product.id;
    r = await admin.del('/api/admin/products/1');
    eq(r.status, 409, 'cannot delete product with order history → 409');
    r = await admin.del('/api/admin/products/' + S.tempProdId);
    eq(r.status, 200, 'delete unused product → 200');
    r = await admin.get('/api/admin/products/' + S.tempProdId);
    eq(r.status, 404, 'deleted product gone');

    // --- categories ---
    r = await admin.get('/api/admin/categories');
    eq(r.status, 200, 'admin categories → 200');
    eq(r.data.categories.length, 5, '5 categories (4 seeded + Smoke Category)');
    const smokeCat = r.data.categories.find((c) => c.name === 'Smoke Category');
    ok(!!smokeCat && smokeCat.subcategories.length === 1 && smokeCat.subcategories[0].name === 'Smoke Sub', 'subcategory auto-created');
    eq(smokeCat.product_count, 1, 'category product_count reflects product');
    eq(smokeCat.subcategories[0].product_count, 1, 'subcategory product_count reflects product');

    r = await admin.post('/api/admin/categories', { name: 'Temp Cat' });
    eq(r.status, 201, 'create category → 201');
    S.tempCatId = r.data.category.id;
    eq(r.data.categories.length, 6, 'categories list returned with 6');
    r = await admin.post('/api/admin/categories', { name: 'Temp Cat' });
    eq(r.status, 409, 'duplicate category name → 409');
    r = await admin.post('/api/admin/categories', { name: 'x' });
    eq(r.status, 400, 'too-short category name → 400');
    r = await admin.put('/api/admin/categories/' + S.tempCatId, { name: 'Temp Cat Renamed' });
    eq(r.status, 200, 'rename category → 200');
    ok(r.data.categories.some((c) => c.id === S.tempCatId && c.name === 'Temp Cat Renamed'), 'renamed category returned');
    r = await admin.post('/api/admin/categories/' + S.tempCatId + '/subcategories', { name: 'Temp Sub' });
    eq(r.status, 201, 'add subcategory → 201');
    const tempCatNow = r.data.categories.find((c) => c.id === S.tempCatId);
    S.tempSubId = tempCatNow.subcategories[0].id;
    r = await admin.post('/api/admin/categories/' + S.tempCatId + '/subcategories', { name: 'Temp Sub' });
    eq(r.status, 409, 'duplicate subcategory → 409');
    r = await admin.put('/api/admin/subcategories/' + S.tempSubId, { name: 'Temp Sub Renamed' });
    eq(r.status, 200, 'rename subcategory → 200');
    r = await admin.del('/api/admin/categories/' + smokeCat.id);
    eq(r.status, 409, 'cannot delete category in use → 409');
    r = await admin.del('/api/admin/subcategories/' + S.tempSubId);
    eq(r.status, 200, 'delete unused subcategory → 200');
    r = await admin.del('/api/admin/categories/' + S.tempCatId);
    eq(r.status, 200, 'delete unused category → 200');

    r = await admin.post('/api/admin/categories/bulk', { text: 'Bulk Cat A > Sub A1\nBulk Cat A > Sub A2\nBulk Cat B' });
    eq(r.status, 201, 'bulk categories → 201');
    eq(r.data.created_categories, 2, 'bulk created 2 categories');
    eq(r.data.created_subcategories, 2, 'bulk created 2 subcategories');
    eq(r.data.skipped, 1, 'bulk skipped 1 line without subcategory');
    r = await admin.post('/api/admin/categories/bulk', { text: 'Bulk Cat A > Sub A1\nBulk Cat A > Sub A2\nBulk Cat B' });
    eq(r.data.created_categories, 0, 'bulk rerun creates no categories');
    eq(r.data.created_subcategories, 0, 'bulk rerun creates no subcategories');
    eq(r.data.skipped, 3, 'bulk rerun skips all 3 lines');
    r = await admin.post('/api/admin/categories/bulk', { text: '   ' });
    eq(r.status, 400, 'empty bulk categories text → 400');
    r = await admin.get('/api/admin/categories');
    for (const c of r.data.categories.filter((x) => x.name.indexOf('Bulk Cat') === 0)) {
      const dr = await admin.del('/api/admin/categories/' + c.id);
      eq(dr.status, 200, 'cleanup delete ' + c.name + ' → 200');
    }

    // --- uploads ---
    let fd = new FormData();
    fd.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'pixel.png');
    r = await admin.raw('POST', '/api/admin/upload?type=image', { form: fd });
    eq(r.status, 201, 'valid PNG upload → 201');
    ok(/^\/uploads\/img_.+\.png$/.test(r.data.url || ''), 'upload returns /uploads URL', r.data.url);
    eq(r.data.mime, 'image/png', 'upload mime detected');
    S.uploadedImageUrl = r.data.url;
    S.uploadedFiles.push(path.basename(r.data.url));
    ok(fs.existsSync(path.join(__dirname, '..', 'uploads', path.basename(r.data.url))), 'uploaded image persisted to disk');

    fd = new FormData();
    fd.append('file', new Blob(['not really a png'], { type: 'image/png' }), 'fake.png');
    r = await admin.raw('POST', '/api/admin/upload?type=image', { form: fd });
    eq(r.status, 400, 'fake image (magic bytes mismatch) rejected');
    fd = new FormData();
    fd.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'pixel.gif');
    r = await admin.raw('POST', '/api/admin/upload?type=image', { form: fd });
    eq(r.status, 400, 'extension/MIME mismatch rejected');
    fd = new FormData();
    fd.append('file', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: 'image/svg+xml' }), 'x.svg');
    r = await admin.raw('POST', '/api/admin/upload?type=image', { form: fd });
    eq(r.status, 400, 'SVG upload rejected');
    const tooBig = Buffer.concat([PNG_1X1, Buffer.alloc(2 * 1024 * 1024)]);
    fd = new FormData();
    fd.append('file', new Blob([tooBig], { type: 'image/png' }), 'huge.png');
    r = await admin.raw('POST', '/api/admin/upload?type=image', { form: fd });
    eq(r.status, 400, 'oversized image (>2MB) rejected');

    fd = new FormData();
    fd.append('file', new Blob(['SMOKE-UPLOAD-KEY-1\nSMOKE-UPLOAD-KEY-2\nSMOKE-UPLOAD-KEY-1\n'], { type: 'text/plain' }), 'keys.txt');
    r = await admin.raw('POST', '/api/admin/upload?type=keys', { form: fd });
    eq(r.status, 200, 'TXT key file upload → 200');
    eq(r.data.count, 2, 'TXT parser de-duplicated keys');
    eq(r.data.skipped, 1, 'TXT parser reports 1 skipped duplicate');
    fd = new FormData();
    fd.append('file', new Blob(['key,extra\nCSV-KEY-A,1\nCSV-KEY-B,2\n'], { type: 'text/csv' }), 'keys.csv');
    r = await admin.raw('POST', '/api/admin/upload?type=keys', { form: fd });
    eq(r.status, 200, 'CSV key file upload → 200');
    eq(r.data.keys.length, 2, 'CSV parser skips header + reads first column');
    eq(r.data.keys[0], 'CSV-KEY-A', 'CSV first column parsed');
    fd = new FormData();
    fd.append('file', new Blob(['malicious'], { type: 'application/x-msdownload' }), 'keys.exe');
    r = await admin.raw('POST', '/api/admin/upload?type=keys', { form: fd });
    eq(r.status, 400, 'non-TXT/CSV key file rejected');
    fd = new FormData();
    fd.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'pixel.png');
    r = await admin.raw('POST', '/api/admin/upload?type=bogus', { form: fd });
    eq(r.status, 400, 'unknown upload type → 400');
    r = await admin.raw('POST', '/api/admin/upload?type=image', { form: new FormData() });
    eq(r.status, 400, 'upload without a file → 400');

    // =====================================================================
    section('J. Coupons admin CRUD + server-side discount caps');
    // =====================================================================
    r = await admin.get('/api/admin/coupons');
    eq(r.status, 200, 'admin coupons list → 200');
    ok(r.data.coupons.some((c) => c.code === 'WELCOME10' && c.used_count === 43), 'used_count persisted from checkout');
    ok(r.data.stats && r.data.stats.total === 2, 'coupon stats total 2');
    r = await admin.post('/api/admin/coupons', { code: 'ab', type: 'PERCENT', value: 10, maxUses: 1, perUserLimit: 1 });
    eq(r.status, 400, 'short coupon code → 400');
    r = await admin.post('/api/admin/coupons', { code: 'BADTYPE', type: 'BOGO', value: 10, maxUses: 1, perUserLimit: 1 });
    eq(r.status, 400, 'invalid coupon type → 400');
    r = await admin.post('/api/admin/coupons', { code: 'BADPCT', type: 'PERCENT', value: 150, maxUses: 1, perUserLimit: 1 });
    eq(r.status, 400, 'percent > 100 → 400');
    r = await admin.post('/api/admin/coupons', { code: 'BADFIX', type: 'FIXED', value: 'abc', maxUses: 1, perUserLimit: 1 });
    eq(r.status, 400, 'fixed discount non-numeric → 400');
    r = await admin.post('/api/admin/coupons', { code: 'BADUSES', type: 'FIXED', value: '5', maxUses: 0, perUserLimit: 1 });
    eq(r.status, 400, 'maxUses 0 → 400');
    r = await admin.post('/api/admin/coupons', { code: 'BADEXP', type: 'FIXED', value: '5', maxUses: 5, perUserLimit: 1, expiresAt: '2020-01-01' });
    eq(r.status, 400, 'past expiry → 400');
    r = await admin.post('/api/admin/coupons', { code: 'welcome10', type: 'PERCENT', value: 10, maxUses: 5, perUserLimit: 1 });
    eq(r.status, 409, 'duplicate coupon code (case-insensitive) → 409');

    r = await admin.post('/api/admin/coupons', { code: 'smoke20', type: 'PERCENT', value: '20', minOrder: '10', maxUses: '5', perUserLimit: '1', maxDiscount: '5', expiresAt: '2035-12-31', active: true });
    eq(r.status, 201, 'create coupon → 201');
    S.smokeCoupon = r.data.coupon;
    eq(S.smokeCoupon.code, 'SMOKE20', 'coupon code upper-cased');
    eq(S.smokeCoupon.min_order_cents, 1000, 'min order stored in cents');
    eq(S.smokeCoupon.max_discount_cents, 500, 'max discount stored in cents');
    ok(typeof S.smokeCoupon.expires_at === 'string' && S.smokeCoupon.expires_at.indexOf('2035-12-31') === 0, 'expiry stored as ISO');
    eq(S.smokeCoupon.used_count, 0, 'new coupon unused');

    r = await demo.post('/api/user/coupons/validate', { productId: 3, qty: 1, code: 'SMOKE20' });
    eq(r.data.ok, true, 'SMOKE20 valid on $29 JetBrains');
    eq(r.data.discount_cents, 500, '20% of 2900 = 580 capped at max discount 500');
    eq(r.data.total_cents, 2400, 'total after capped discount 2400');
    r = await demo.post('/api/user/coupons/validate', { productId: 4, qty: 1, code: 'SMOKE20' });
    eq(r.data.ok, false, 'SMOKE20 rejected below $10 minimum (Canva)');
    includes(r.data.message, 'Minimum order of $10.00', 'minimum order message includes amount');

    r = await admin.patch('/api/admin/coupons/' + S.smokeCoupon.id, { active: false });
    eq(r.status, 200, 'pause coupon → 200');
    eq(r.data.coupon.active, false, 'coupon paused');
    r = await demo.post('/api/user/coupons/validate', { productId: 3, qty: 1, code: 'SMOKE20' });
    eq(r.data.ok, false, 'paused coupon rejected');
    includes(r.data.message, 'no longer active', 'paused coupon message');
    r = await admin.post('/api/user/checkout', { slug: 'jetbrains-all-products-1y', qty: 1, couponCode: 'SMOKE20' });
    eq(r.status, 400, 'checkout with paused coupon → 400');
    eq(r.data.code, 'COUPON_INVALID', 'paused coupon surfaces COUPON_INVALID at checkout');
    r = await admin.patch('/api/admin/coupons/' + S.smokeCoupon.id, { active: true });
    eq(r.data.coupon.active, true, 'coupon resumed');
    r = await demo.post('/api/user/coupons/validate', { productId: 3, qty: 1, code: 'SMOKE20' });
    eq(r.data.ok, true, 'resumed coupon valid again');

    r = await admin.del('/api/admin/coupons/' + S.smokeCoupon.id);
    eq(r.status, 200, 'delete coupon → 200');
    r = await demo.post('/api/user/coupons/validate', { productId: 3, qty: 1, code: 'SMOKE20' });
    eq(r.data.ok, false, 'deleted coupon invalid');
    eq(r.data.message, 'Invalid coupon code.', 'deleted coupon message');
    r = await admin.del('/api/admin/coupons/999999');
    eq(r.status, 404, 'delete unknown coupon → 404');

    // __PART2C__
    // =====================================================================
    section('K. Support console (customer + admin) and notifications');
    // =====================================================================
    r = await demo.get('/api/user/support/tickets');
    eq(r.status, 200, 'user tickets list → 200');
    ok(r.data.tickets.length >= 1 && r.data.tickets.some((t) => t.ticket_code === 'TKT-204'), 'demo sees seeded ticket TKT-204');
    r = await demo.get('/api/user/overview');
    const unreadBefore = r.data.stats.support_unread;

    r = await demo.post('/api/user/support/tickets', { subject: 'ab', message: 'Valid message body' });
    eq(r.status, 400, 'short ticket subject → 400');
    r = await demo.post('/api/user/support/tickets', { subject: 'Valid subject', message: 'hi' });
    eq(r.status, 400, 'short ticket message → 400');
    r = await demo.post('/api/user/support/tickets', { subject: 'Smoke support issue', message: 'My Canva invite link has expired.' });
    eq(r.status, 201, 'create support ticket → 201');
    S.ticket = r.data.ticket;
    ok(/^TKT-\d+$/.test(S.ticket.ticket_code), 'ticket code generated', S.ticket.ticket_code);
    eq(S.ticket.status, 'PROCESSING', 'new ticket starts PROCESSING');
    eq(S.ticket.messages.length, 1, 'ticket has the initial message');
    eq(S.ticket.messages[0].role, 'BUYER', 'initial message role BUYER');
    r = await demo.post('/api/user/support/tickets/' + S.ticket.id + '/messages', { message: 'Adding more detail: order ORD-9041.' });
    eq(r.status, 201, 'user reply on ticket → 201');
    eq(r.data.ticket.messages.length, 2, 'ticket now has 2 messages');
    r = await demo.post('/api/user/support/tickets/' + S.ticket.id + '/messages', { message: '' });
    eq(r.status, 400, 'empty user reply rejected');
    r = await buyer1.post('/api/user/support/tickets/' + S.ticket.id + '/messages', { message: 'hijack' });
    eq(r.status, 404, 'other user cannot post to this ticket');

    r = await admin.get('/api/admin/support/tickets?search=' + encodeURIComponent(S.ticket.ticket_code));
    eq(r.status, 200, 'admin ticket search → 200');
    eq(r.data.tickets.length, 1, 'admin search finds the ticket');
    ok(r.data.tickets[0].last_message.length > 0, 'ticket row includes last message preview');
    ok(r.data.counts && typeof r.data.counts.unread_total === 'number', 'ticket counts present');
    const unreadAfterList = r.data.counts.unread_total;
    r = await admin.get('/api/admin/support/tickets/' + S.ticket.id);
    eq(r.status, 200, 'admin ticket detail → 200');
    ok(r.data.ticket.messages.length === 2, 'detail returns all messages');
    ok(r.data.ticket.messages.every((m) => m.read_by_admin === 1 || m.read_by_admin === true), 'messages marked read for admin');
    ok(r.data.ticket.account && r.data.ticket.account.email === 'demo@accspoint.io', 'detail includes linked account');
    eq(r.data.unread_total, unreadAfterList - 1, 'unread_total drops by 1 after opening the ticket');
    r = await admin.get('/api/admin/support/tickets/' + S.ticket.id);
    eq(r.data.unread_total, unreadAfterList - 1, 'reopening does not decrease unread twice');

    r = await admin.post('/api/admin/support/tickets/' + S.ticket.id + '/messages', { message: 'Thanks — a fresh invite link is on the way.' });
    eq(r.status, 201, 'admin reply → 201');
    eq(r.data.ticket.messages.length, 3, 'ticket has 3 messages after admin reply');
    eq(r.data.ticket.messages[2].role, 'ADMIN', 'admin reply role ADMIN');
    ok(!!r.data.ticket.messages[2].read_by_admin, 'admin reply read by admin');
    eq(r.data.ticket.messages[2].read_by_user, 0, 'admin reply unread for user');
    r = await admin.post('/api/admin/support/tickets/' + S.ticket.id + '/messages', { message: '   ' });
    eq(r.status, 400, 'empty admin reply rejected');

    r = await demo.get('/api/user/overview');
    eq(r.data.stats.support_unread, unreadBefore + 1, 'customer sees 1 new unread support reply');
    r = await demo.get('/api/user/support/tickets');
    const myTicket = r.data.tickets.find((t) => t.id === S.ticket.id);
    eq(myTicket.messages[2].read_by_user, false, 'new admin message is unread for user');
    r = await demo.post('/api/user/support/tickets/' + S.ticket.id + '/read', {});
    eq(r.status, 200, 'mark ticket read → 200');
    r = await demo.get('/api/user/overview');
    eq(r.data.stats.support_unread, unreadBefore, 'support_unread returns to previous count');

    r = await admin.post('/api/admin/support/tickets/' + S.ticket.id + '/status', { status: 'NOPE' });
    eq(r.status, 400, 'invalid ticket status → 400');
    r = await admin.post('/api/admin/support/tickets/' + S.ticket.id + '/status', { status: 'RESOLVED' });
    eq(r.status, 200, 'set ticket RESOLVED → 200');
    eq(r.data.ticket.status, 'RESOLVED', 'ticket status RESOLVED');
    r = await admin.get('/api/admin/support/tickets?status=RESOLVED');
    ok(r.data.tickets.some((t) => t.id === S.ticket.id), 'status filter finds resolved ticket');
    r = await admin.post('/api/admin/support/tickets/' + S.ticket.id + '/status', { status: 'CLOSED' });
    eq(r.data.ticket.status, 'CLOSED', 'ticket CLOSED');
    r = await demo.post('/api/user/support/tickets/' + S.ticket.id + '/messages', { message: 'Reply after close' });
    eq(r.status, 409, 'customer cannot reply to closed ticket');
    r = await admin.get('/api/admin/support/tickets?search=TKT-NOPE');
    eq(r.data.tickets.length, 0, 'ticket search with no match returns empty');
    r = await admin.get('/api/admin/support/tickets/999999');
    eq(r.status, 404, 'unknown ticket → 404');
    r = await admin.get('/api/admin/support/tickets?search=' + encodeURIComponent(S.warrantyTicketCode));
    eq(r.data.tickets.length, 1, 'warranty replacement ticket is visible in admin support console');

    r = await anon.post('/api/public/contact', { email: 'guest@example.com', subject: 'Presales question', message: 'Do you offer bulk pricing?' });
    eq(r.status, 201, 'guest contact form → 201');
    ok(/^TKT-\d+$/.test(r.data.ticket_code || ''), 'guest contact creates ticket');
    r = await anon.post('/api/public/contact', { email: 'bad-email', subject: 'Presales question', message: 'Do you offer bulk pricing?' });
    eq(r.status, 400, 'guest contact invalid email → 400');

    // =====================================================================
    section('L. Blog CMS, notices and CMS pages');
    // =====================================================================
    r = await admin.get('/api/admin/blog');
    eq(r.status, 200, 'admin blog list → 200');
    eq(r.data.posts.length, 2, '2 seeded posts');
    eq(r.data.stats.total, 2, 'blog stats total 2');
    r = await admin.post('/api/admin/blog', { title: 'ab', body: 'x' });
    eq(r.status, 400, 'short blog title → 400');
    r = await admin.post('/api/admin/blog', { title: 'Smoke Guide', slug: seededSlug, body: 'x' });
    eq(r.status, 409, 'duplicate blog slug → 409');
    r = await admin.post('/api/admin/blog', { title: 'Smoke Guide', slug: 'smoke-guide-bad', body: 'x', coverImage: 'javascript:alert(1)' });
    eq(r.status, 400, 'unsafe blog cover URL rejected');

    r = await admin.post('/api/admin/blog', { title: 'Smoke Test Guide', slug: 'smoke-test-guide', excerpt: 'Excerpt text', body: '# Hello smoke', bodyIsCode: false, author: 'QA Bot', showDate: true, coverImage: '', published: false });
    eq(r.status, 201, 'create draft post → 201');
    S.blogPost = r.data.post;
    eq(S.blogPost.slug, 'smoke-test-guide', 'draft slug stored');
    eq(S.blogPost.published, false, 'draft is unpublished');
    eq(S.blogPost.published_at, null, 'draft has no published_at');
    r = await anon.get('/api/public/blog/smoke-test-guide');
    eq(r.status, 404, 'draft hidden from public blog detail');
    r = await admin.get('/api/admin/blog?status=draft');
    ok(r.data.posts.some((p) => p.id === S.blogPost.id), 'draft filter includes the draft');
    r = await admin.get('/api/admin/blog?status=published');
    ok(!r.data.posts.some((p) => p.id === S.blogPost.id), 'published filter excludes the draft');

    r = await admin.put('/api/admin/blog/' + S.blogPost.id, { title: 'Smoke Test Guide (Updated)', slug: 'smoke-test-guide', excerpt: 'Updated excerpt', body: '<p>Rich body</p>', bodyIsCode: true, author: 'QA Bot', showDate: false, coverImage: S.uploadedImageUrl, published: true });
    eq(r.status, 200, 'update + publish post → 200');
    eq(r.data.post.title, 'Smoke Test Guide (Updated)', 'title updated');
    eq(r.data.post.body_is_code, true, 'body_is_code flag saved');
    eq(r.data.post.show_date, false, 'show_date flag saved');
    ok(typeof r.data.post.published_at === 'string', 'published_at set on publish');
    r = await anon.get('/api/public/blog/smoke-test-guide');
    eq(r.status, 200, 'published post visible to public');
    eq(r.data.post.body, '<p>Rich body</p>', 'public post returns body');
    eq(r.data.post.body_is_code, true, 'public post exposes body_is_code for sandboxed rendering');
    r = await anon.get('/api/public/blog');
    eq(r.data.pagination.total, 3, 'public blog list now has 3 posts');

    r = await admin.patch('/api/admin/blog/' + S.blogPost.id + '/publish', { published: false });
    eq(r.status, 200, 'hide post → 200');
    eq(r.data.post.published, false, 'post unpublished');
    r = await anon.get('/api/public/blog/smoke-test-guide');
    eq(r.status, 404, 'hidden post no longer public');
    r = await admin.patch('/api/admin/blog/' + S.blogPost.id + '/publish', { published: true });
    eq(r.data.post.published, true, 'post re-published');
    r = await admin.del('/api/admin/blog/' + S.blogPost.id);
    eq(r.status, 200, 'delete post → 200');
    r = await admin.get('/api/admin/blog/' + S.blogPost.id);
    eq(r.status, 404, 'deleted post → 404');
    r = await admin.del('/api/admin/blog/999999');
    eq(r.status, 404, 'delete unknown post → 404');

    // --- notices ---
    r = await admin.get('/api/admin/notices');
    eq(r.status, 200, 'admin notices → 200');
    ok(r.data.notices.top_bar && r.data.notices.community_popup, 'notices payload has both keys');

    r = await admin.put('/api/admin/notices/top_bar', { bg_color: 'red' });
    eq(r.status, 400, 'non-hex top bar background rejected');
    r = await admin.put('/api/admin/notices/top_bar', { text: '', image_url: '', enabled: true });
    eq(r.status, 400, 'enabling top bar without text or image rejected');
    r = await admin.put('/api/admin/notices/top_bar', { link_url: 'javascript:alert(1)' });
    eq(r.status, 400, 'unsafe notice link rejected');
    r = await admin.put('/api/admin/notices/nope', { enabled: false });
    eq(r.status, 404, 'unknown notice key → 404');

    r = await admin.put('/api/admin/notices/top_bar', { text: 'Smoke sale live now', link_url: '/deals', bg_color: '#18181b', enabled: true });
    eq(r.status, 200, 'save text top bar → 200');
    eq(r.data.notices.top_bar.text, 'Smoke sale live now', 'top bar text saved');
    eq(r.data.notices.top_bar.bg_color, '#18181b', 'top bar colour saved');
    r = await anon.get('/api/public/config');
    eq(r.data.notices.top_bar.text, 'Smoke sale live now', 'storefront config exposes new top bar immediately');
    eq(r.data.notices.top_bar.enabled, true, 'top bar enabled in public config');

    r = await admin.put('/api/admin/notices/top_bar', { text: '', image_url: S.uploadedImageUrl, link_url: 'https://accspoint.com/deals', enabled: true });
    eq(r.status, 200, 'save image top bar → 200');
    eq(r.data.notices.top_bar.image_url, S.uploadedImageUrl, 'top bar image URL saved');
    r = await anon.get('/api/public/config');
    eq(r.data.notices.top_bar.image_url, S.uploadedImageUrl, 'public config returns banner image');

    r = await admin.put('/api/admin/notices/community_popup', { title: '', enabled: true });
    eq(r.status, 400, 'enabling popup without title rejected');
    r = await admin.put('/api/admin/notices/community_popup', { enabled: true, title: 'Smoke Community', message: 'Join the smoke test channel', button_text: 'Join Now', link_url: 'https://t.me/accspoint', image_url: '' });
    eq(r.status, 200, 'save community popup → 200');
    eq(r.data.notices.community_popup.title, 'Smoke Community', 'popup title saved');
    eq(r.data.notices.community_popup.button_text, 'Join Now', 'popup button saved');
    r = await anon.get('/api/public/config');
    eq(r.data.notices.community_popup.enabled, true, 'popup enabled in public config');
    eq(r.data.notices.community_popup.message, 'Join the smoke test channel', 'public popup message');
    r = await admin.put('/api/admin/notices/community_popup', { enabled: false });
    eq(r.status, 200, 'disable community popup → 200');
    eq(r.data.notices.community_popup.enabled, false, 'popup disabled');

    // =====================================================================
    section('M. Settings validation, registration toggle, admin password, CMS pages');
    // =====================================================================
    r = await admin.get('/api/admin/settings');
    eq(r.status, 200, 'GET admin settings → 200');
    eq(r.data.settings.require_manual_approval, true, 'manual approval ON initially');
    eq(r.data.settings.min_deposit_cents, 100, 'min deposit 100 cents');
    eq(r.data.settings.ga4_id, 'G-AP982341KL', 'seeded GA4 id');
    ok(typeof r.data.settings.google_oauth_enabled === 'boolean', 'google_oauth_enabled exposed');

    r = await admin.put('/api/admin/settings', {
      ga4_id: 'GA-BAD', gtm_id: 'WRONG', meta_pixel_id: '12345', min_deposit: '0.50',
      support_email: 'not-an-email', google_client_id: 'bad-client-id',
      trc20_fallback_address: 'short', bep20_fallback_address: '0x123', site_name: 'x'
    });
    eq(r.status, 400, 'invalid settings → 400');
    ok(Array.isArray(r.data.errors) && r.data.errors.length === 9, 'errors array lists all 9 invalid fields', r.data.errors);
    r = await admin.get('/api/admin/settings');
    eq(r.data.settings.ga4_id, 'G-AP982341KL', 'invalid save left settings untouched');
    eq(r.data.settings.min_deposit_cents, 100, 'invalid save left min deposit untouched');
    r = await admin.put('/api/admin/settings', {});
    eq(r.status, 400, 'empty settings update → 400');

    r = await admin.put('/api/admin/settings', { ga4_id: 'G-TEST12345', gtm_id: 'GTM-AB12CD3', meta_pixel_id: '123456789012345678', min_deposit: '2.50' });
    eq(r.status, 200, 'valid settings update → 200');
    eq(r.data.settings.ga4_id, 'G-TEST12345', 'GA4 updated');
    eq(r.data.settings.gtm_id, 'GTM-AB12CD3', 'GTM updated');
    eq(r.data.settings.meta_pixel_id, '123456789012345678', 'Meta pixel updated');
    eq(r.data.settings.min_deposit_cents, 250, 'min deposit updated to 250 cents');
    ok(r.data.changed.includes('ga4_id') && r.data.changed.includes('min_deposit_cents'), 'changed keys reported');
    r = await anon.get('/api/public/config');
    eq(r.data.tracking.ga4, 'G-TEST12345', 'public config tracking.ga4 updated');
    eq(r.data.tracking.gtm, 'GTM-AB12CD3', 'public config tracking.gtm updated');
    eq(r.data.min_deposit_cents, 250, 'public config min deposit updated');
    r = await anon.get('/api/public/wallets');
    ok(r.data.wallets.every((w) => w.min_amount_cents >= 250), 'wallet effective minimum respects raised global minimum');
    r = await buyer1.post('/api/user/deposits', { network: 'USDT_BEP20', amount: '2.25', txHash: 'TX-SMOKE-BELOW-GLOBAL-0001' });
    eq(r.status, 400, 'deposit below raised global minimum rejected');
    includes(r.data.error, '$2.50', 'error names raised global minimum');

    r = await admin.put('/api/admin/settings', { require_manual_approval: false });
    eq(r.status, 200, 'disable manual approval → 200');
    eq(r.data.settings.require_manual_approval, false, 'manual approval OFF');
    r = await anon.get('/api/public/config');
    eq(r.data.require_manual_approval, false, 'public config reflects manual approval OFF');
    const buyer2 = makeClient(base);
    r = await buyer2.get('/api/auth/captcha');
    r = await buyer2.post('/api/auth/register', { name: 'Auto Active User', email: 'autoactive@test.local', password: 'Passw0rd!23', captchaAnswer: solveCaptcha(r.data.question) });
    eq(r.status, 201, 'register with manual approval OFF → 201');
    eq(r.data.pending, false, 'pending=false when manual approval OFF');
    eq(r.data.user.status, 'ACTIVE', 'new user ACTIVE immediately');
    r = await buyer2.get('/api/user/overview');
    eq(r.status, 200, 'auto-active user can access dashboard APIs right away');
    r = await admin.put('/api/admin/settings', { require_manual_approval: true });
    eq(r.data.settings.require_manual_approval, true, 'manual approval restored ON');
    r = await admin.put('/api/admin/settings', { ga4_id: 'G-AP982341KL', gtm_id: '', meta_pixel_id: '', min_deposit: '1.00' });
    eq(r.status, 200, 'restore tracking + min deposit');
    eq(r.data.settings.min_deposit_cents, 100, 'min deposit restored to $1');

    // --- admin password ---
    r = await admin.post('/api/admin/settings/password', { currentPassword: 'wrong', newPassword: 'NewAdmin!2026' });
    eq(r.status, 400, 'admin password change wrong current → 400');
    r = await admin.post('/api/admin/settings/password', { currentPassword: 'Admin!2026', newPassword: 'short' });
    eq(r.status, 400, 'admin password change weak new → 400');
    r = await admin.post('/api/admin/settings/password', { currentPassword: 'Admin!2026', newPassword: 'Admin!2026' });
    eq(r.status, 400, 'admin password change same password → 400');
    const admin2 = makeClient(base);
    r = await admin2.post('/api/auth/login', { email: 'admin@accspoint.io', password: 'Admin!2026' });
    eq(r.status, 200, 'second admin session logged in');
    r = await admin.post('/api/admin/settings/password', { currentPassword: 'Admin!2026', newPassword: 'NewAdmin!2026' });
    eq(r.status, 200, 'admin password change → 200');
    eq(r.data.ok, true, 'password change ok flag');
    r = await admin2.get('/api/admin/summary');
    eq(r.status, 401, 'other admin sessions signed out after password change');
    r = await admin.get('/api/admin/summary');
    eq(r.status, 200, 'current admin session still valid');
    r = await admin2.post('/api/auth/login', { email: 'admin@accspoint.io', password: 'Admin!2026' });
    eq(r.status, 401, 'old admin password no longer works');
    r = await admin2.post('/api/auth/login', { email: 'admin@accspoint.io', password: 'NewAdmin!2026' });
    eq(r.status, 200, 'login with new admin password works');
    r = await admin2.post('/api/admin/settings/password', { currentPassword: 'NewAdmin!2026', newPassword: 'Admin!2026' });
    eq(r.status, 200, 'admin password restored for remaining checks');
    r = await admin.post('/api/auth/login', { email: 'admin@accspoint.io', password: 'Admin!2026' });
    eq(r.status, 200, 'primary admin client signs back in with the restored password');

    // --- CMS pages ---
    r = await admin.put('/api/admin/pages/about', { body: 'Smoke about page body' });
    eq(r.status, 200, 'save about page → 200');
    r = await anon.get('/api/public/pages/about');
    eq(r.data.body, 'Smoke about page body', 'public about page updated immediately');
    eq(r.data.is_code, false, 'about page plain text');
    r = await admin.put('/api/admin/pages/contact', { body: '<b>Smoke contact</b>', is_code: true, image_url: 'https://example.com/contact.png' });
    eq(r.status, 200, 'save contact page (code mode + image) → 200');
    r = await anon.get('/api/public/pages/contact');
    eq(r.data.body, '<b>Smoke contact</b>', 'public contact body updated');
    eq(r.data.is_code, true, 'contact is_code flag stored');
    eq(r.data.image_url, 'https://example.com/contact.png', 'contact image stored');
    r = await admin.put('/api/admin/pages/contact', { body: 'x', is_code: false, image_url: 'javascript:alert(1)' });
    eq(r.status, 400, 'unsafe contact image URL rejected');
    r = await admin.put('/api/admin/pages/nope', { body: 'x' });
    eq(r.status, 404, 'unknown CMS page → 404');

    // =====================================================================
    section('N. Live chat: guest threads, greetings, unread badges, merge-on-login, Direct Contact');
    // =====================================================================
    const guest = makeClient(base);
    const GUEST_GREETING = 'Hi! 👋 Can we help you? Login for purchase. For any kind of info, let us know.';
    const APPROVED_GREETING = '🎉 Congratulations! Your account is approved. If anything is wrong, let us know.';
    const chatTok = () => ({ headers: { 'X-Chat-Token': S.chatToken } });

    r = await guest.get('/api/chat/bootstrap');
    eq(r.status, 200, 'guest bootstrap → 200');
    eq(r.data.role, 'GUEST', 'bootstrap role GUEST');
    ok(/^[a-f0-9]{64}$/.test(r.data.token || ''), 'guest token is 64 hex chars (crypto-random)');
    eq(r.data.created, true, 'first bootstrap creates the thread');
    eq(r.data.thread.user_type, 'GUEST', 'thread user_type GUEST');
    ok(r.data.thread.user_id === null || r.data.thread.user_id === undefined, 'guest thread has no user_id');
    ok(/^G-[A-Z0-9]{4}$/.test(r.data.thread.guest_code || ''), 'guest console label like G-8F2A', r.data.thread.guest_code);
    eq(r.data.unread, 1, 'new guest starts with unread=1 (greeting)');
    eq(r.data.messages.length, 1, 'exactly one greeting message');
    eq(r.data.messages[0].sender_type, 'SYSTEM', 'greeting sender_type SYSTEM');
    eq(r.data.messages[0].sender_name, 'AccsPoint Support', 'greeting sender_name "AccsPoint Support"');
    eq(r.data.messages[0].body, GUEST_GREETING, 'exact guest greeting text');
    S.chatToken = r.data.token;
    S.chatThreadId = r.data.thread.id;

    r = await guest.get('/api/chat/bootstrap', chatTok());
    eq(r.data.created, false, 'reload does not create a new thread');
    eq(r.data.thread.id, S.chatThreadId, 'reload returns the same thread');
    eq(r.data.messages.length, 1, 'returning guest is not re-greeted on reload');
    eq(r.data.unread, 1, 'greeting still unread until the panel opens');

    r = await guest.get('/api/chat/status', chatTok());
    eq(r.data.unread, 1, 'status reports unread=1 for polling badge');
    r = await guest.post('/api/chat/read', {}, chatTok());
    eq(r.data.unread, 0, 'opening chat (mark read) clears the badge');

    r = await guest.patch('/api/chat/guest', { guest_name: 'Gia Guest', guest_email: 'gia@guest.local' }, chatTok());
    eq(r.status, 200, 'guest profile update → 200');
    eq(r.data.thread.guest_name, 'Gia Guest', 'guest name saved');
    eq(r.data.thread.guest_email, 'gia@guest.local', 'guest email saved');
    r = await guest.patch('/api/chat/guest', { guest_email: 'not-an-email' }, chatTok());
    eq(r.status, 400, 'invalid guest email → 400');

    r = await guest.post('/api/chat/messages', { body: 'Hello, I need help with a license key' }, chatTok());
    eq(r.status, 201, 'guest message → 201');
    eq(r.data.message.sender_type, 'GUEST', 'guest message sender_type GUEST');
    eq(r.data.message.sender_name, 'Gia Guest', 'guest display name used as sender_name');
    eq(r.data.unread, 0, 'own message does not create unread');
    r = await guest.post('/api/chat/messages', { body: '   ' }, chatTok());
    eq(r.status, 400, 'empty/whitespace message → 400');
    r = await guest.post('/api/chat/messages', { body: 'x'.repeat(1001) }, chatTok());
    eq(r.status, 400, '1001-char message rejected (cap 1000)');

    // --- admin console: merged inbox ---
    r = await admin.get('/api/admin/support/threads');
    eq(r.status, 200, 'GET /api/admin/support/threads → 200');
    ok(Array.isArray(r.data.items) && r.data.items.some((x) => x.kind === 'TICKET'), 'merged inbox still lists legacy tickets');
    const chatItem = r.data.items.find((x) => x.kind === 'CHAT' && x.id === S.chatThreadId);
    ok(!!chatItem, 'merged inbox lists the live chat thread');
    eq(chatItem && chatItem.type, 'GUEST', 'chat item carries GUEST type badge data');
    eq(chatItem && chatItem.unread_count, 1, 'admin unread count sees the guest message');
    ok(r.data.unread_total >= 1, 'combined unread_total includes chat');

    r = await admin.get('/api/admin/support/threads/chat:' + S.chatThreadId);
    eq(r.status, 200, 'GET chat thread detail → 200');
    eq(r.data.kind, 'CHAT', 'detail kind CHAT');
    eq(r.data.chat.unread_count, 0, 'opening a thread in the console marks its customer messages read');
    eq(r.data.chat.guest_name, 'Gia Guest', 'thread detail shows optional guest name');
    ok(r.data.chat.account === null, 'guest thread has no linked account');

    r = await admin.post('/api/admin/support/chat/' + S.chatThreadId + '/messages', { message: 'Hi Gia! Which product do you need help with?' });
    eq(r.status, 201, 'admin reply to chat → 201');
    eq(r.data.chat.messages[r.data.chat.messages.length - 1].sender_type, 'ADMIN', 'admin reply stored as ADMIN');
    r = await admin.post('/api/admin/support/chat/' + S.chatThreadId + '/messages', { message: '' });
    eq(r.status, 400, 'empty admin reply → 400');

    r = await guest.get('/api/chat/status', chatTok());
    eq(r.data.unread, 1, 'admin reply increments guest unread in real time (polling payload)');
    r = await guest.post('/api/chat/read', {}, chatTok());
    eq(r.data.unread, 0, 'guest read clears admin reply unread');

    r = await admin.post('/api/admin/support/chat/' + S.chatThreadId + '/status', { status: 'BOGUS' });
    eq(r.status, 400, 'invalid thread status → 400');
    r = await admin.post('/api/admin/support/chat/' + S.chatThreadId + '/status', { status: 'CLOSED' });
    eq(r.status, 200, 'admin closes thread → 200');
    eq(r.data.chat.status, 'CLOSED', 'thread status CLOSED');
    r = await guest.get('/api/chat/status', chatTok());
    eq(r.data.thread.status, 'CLOSED', 'guest sees CLOSED thread');
    r = await guest.post('/api/chat/messages', { body: 'Reopening — I still need help' }, chatTok());
    eq(r.status, 201, 'guest message reopens a closed thread → 201');
    eq(r.data.thread.status, 'OPEN', 'customer reply reopens the thread');

    // --- rate limit: max 5 messages per 30s per token+IP (2 sent above in-window) ---
    r = await guest.post('/api/chat/messages', { body: 'Rate probe 3' }, chatTok());
    eq(r.status, 201, 'third in-window message allowed');
    r = await guest.post('/api/chat/messages', { body: 'Rate probe 4' }, chatTok());
    eq(r.status, 201, 'fourth in-window message allowed');
    r = await guest.post('/api/chat/messages', { body: 'Rate probe 5' }, chatTok());
    eq(r.status, 201, 'fifth in-window message allowed');
    r = await guest.post('/api/chat/messages', { body: 'Rate probe 6' }, chatTok());
    eq(r.status, 429, 'sixth message within 30s → 429 rate limited');
    ok((r.data.retry_after_ms || 0) > 0, '429 carries retry_after_ms');

    // --- per-guest isolation ---
    const guest2 = makeClient(base);
    r = await guest2.get('/api/chat/bootstrap');
    S.chatToken2 = r.data.token;
    ok(r.data.thread.id !== S.chatThreadId, 'second guest gets a separate thread');
    const guestUnreadBefore = (await guest.get('/api/chat/status', chatTok())).data.unread;
    await guest2.post('/api/chat/read', {}, { headers: { 'X-Chat-Token': S.chatToken2 } });
    r = await guest.get('/api/chat/status', chatTok());
    eq(r.data.unread, guestUnreadBefore, 'one guest cannot mark another guest thread read');
    r = await guest2.post('/api/chat/messages', { body: 'spoof' }, { headers: { 'X-Chat-Token': 'deadbeef'.repeat(8) } });
    eq(r.status, 404, 'unknown guest token cannot post → 404');
    eq(r.data.code, 'CHAT_TOKEN_INVALID', 'CHAT_TOKEN_INVALID code returned');
    r = await guest2.get('/api/chat/bootstrap', { headers: { 'X-Chat-Token': 'cafe' } });
    eq(r.data.created, true, 'bootstrap with malformed token starts a fresh guest session');
    ok(r.data.token !== 'cafe', 'server issues a fresh token (never echoes client token)');

    // --- merge guest history on register/login ---
    const chatBuyer = makeClient(base);
    r = await chatBuyer.get('/api/auth/captcha');
    r = await chatBuyer.post('/api/auth/register', { name: 'Chat Buyer', email: 'chatBuyer@test.local', password: 'Passw0rd!23', captchaAnswer: solveCaptcha(r.data.question), chat_token: S.chatToken });
    eq(r.status, 201, 'guest registers with chat token → 201');
    S.chatBuyerId = r.data.user.id;
    r = await guest.get('/api/chat/status', chatTok());
    eq(r.data.thread, null, 'guest token is dead after merge into the account');
    ok(r.data.invalid === true, 'status flags the merged token invalid');

    r = await chatBuyer.get('/api/chat/bootstrap');
    eq(r.data.role, 'USER', 'registered bootstrap role USER');
    eq(r.data.thread.user_type, 'REGISTERED', 'merged thread is REGISTERED');
    eq(r.data.thread.user_id, S.chatBuyerId, 'thread attached to the user account');
    const conv = r.data.messages.filter((m) => m.sender_type === 'USER');
    ok(conv.length >= 5, 'guest history migrated into the account thread (GUEST → USER)', conv.length);
    ok(conv.every((m) => m.sender_name === 'Chat Buyer'), 'migrated messages show the account name');
    eq(r.data.unread, 0, 'read history stays read after merge (no context loss, no fake unread)');
    r = await chatBuyer.patch('/api/chat/guest', { guest_name: 'Nope' });
    eq(r.status, 400, 'guest profile endpoint blocked for logged-in users');

    r = await admin.post('/api/admin/users/' + S.chatBuyerId + '/approve', {});
    eq(r.status, 200, 'admin approves chatBuyer');
    r = await chatBuyer.get('/api/chat/bootstrap');
    eq(r.data.unread, 1, 'approved account starts with unread=1');
    eq(r.data.messages[r.data.messages.length - 1].sender_type, 'SYSTEM', 'approved greeting is SYSTEM');
    eq(r.data.messages[r.data.messages.length - 1].body, APPROVED_GREETING, 'exact approved-account greeting text');
    r = await chatBuyer.post('/api/chat/read', {});
    eq(r.data.unread, 0, 'chatBuyer reads the congrats greeting');

    const chatBuyerB = makeClient(base);
    r = await chatBuyerB.post('/api/auth/login', { email: 'chatBuyer@test.local', password: 'Passw0rd!23' });
    eq(r.status, 200, 'chatBuyer signs in again');
    r = await chatBuyerB.get('/api/chat/bootstrap');
    const lastMsg = r.data.messages[r.data.messages.length - 1];
    eq(lastMsg.body, 'Welcome back, Chat! How can we help you today?', 'every login inserts a fresh welcome-back greeting');
    eq(lastMsg.sender_type, 'SYSTEM', 'welcome-back is SYSTEM');
    eq(r.data.unread, 1, 'welcome-back greeting sets unread=1');
    S.chatBuyerThreadId = r.data.thread.id;

    // --- Direct Contact from other admin screens ---
    r = await admin.post('/api/admin/users/' + S.chatBuyerId + '/chat-thread', {});
    eq(r.status, 200, 'Direct Contact resolves the user chat thread → 200');
    ok(r.data.key === 'chat:' + S.chatBuyerThreadId, 'Direct Contact key opens the same console thread');
    r = await admin.post('/api/admin/users/' + S.demoId + '/chat-thread', {});
    eq(r.status, 200, 'Direct Contact lazily creates a thread for a user without one');
    ok(/^chat:\d+$/.test(r.data.key || ''), 'created thread returns console key');
    r = await admin.post('/api/admin/users/1/chat-thread', {});
    eq(r.status, 400, 'Direct Contact rejected for admin accounts');
    r = await admin.post('/api/admin/users/999999/chat-thread', {});
    eq(r.status, 404, 'Direct Contact unknown user → 404');

    // --- console filters ---
    r = await admin.get('/api/admin/support/threads?type=GUEST');
    { const chats = r.data.items.filter((x) => x.kind === 'CHAT'); ok(chats.length >= 1 && chats.every((x) => x.type === 'GUEST'), 'type=GUEST filter returns only guest live chats'); }
    r = await admin.get('/api/admin/support/threads?type=REGISTERED');
    { const chats = r.data.items.filter((x) => x.kind === 'CHAT'); ok(chats.some((x) => x.id === S.chatBuyerThreadId) && chats.every((x) => x.type === 'REGISTERED'), 'type=REGISTERED filter returns only registered live chats'); }
    r = await admin.get('/api/admin/support/threads?search=' + encodeURIComponent('chatBuyer@test.local'));
    ok(r.data.items.some((x) => x.kind === 'CHAT' && x.id === S.chatBuyerThreadId), 'console search by email finds the chat thread');

    // =====================================================================
    // =====================================================================
    section('P. Admin-managed content: hero, footer, socials, nav, contact, features, warranty overrides');
    // =====================================================================
    // --- Auth + CSRF guards ---
    r = await anon.put('/api/admin/settings', { hero_heading: 'Hacked' });
    eq(r.status, 401, 'content: anonymous settings update → 401');
    r = await demo.put('/api/admin/settings', { hero_heading: 'Hacked' });
    eq(r.status, 403, 'content: non-admin settings update → 403');
    r = await admin.put('/api/admin/settings', { hero_heading: 'No CSRF' }, { csrf: false });
    eq(r.status, 403, 'content: settings update without X-Requested-With → 403');
    r = await admin.put('/api/admin/settings', { hero_heading: 'No CSRF' }, { origin: 'http://evil.example' });
    eq(r.status, 403, 'content: settings update cross-origin → 403');

    // --- Defaults in public config ---
    r = await anon.get('/api/public/config');
    eq(r.status, 200, 'content: GET /api/public/config → 200');
    ok(/no-store/.test(r.headers.get('cache-control') || ''), 'content: config served no-store');
    const defaultsC = r.data.content || {};
    eq(defaultsC.hero && defaultsC.hero.eyebrow, 'Instant digital delivery', 'content: default hero eyebrow present');
    eq(defaultsC.hero && defaultsC.hero.stats.length, 3, 'content: default hero has 3 stat cards');
    eq(defaultsC.hero && defaultsC.hero.stats[0].dynamic, 'listings', 'content: default stat 1 auto Listings');
    eq(defaultsC.hero && defaultsC.hero.stats[1].dynamic, 'keys', 'content: default stat 2 auto Keys shown');
    eq(defaultsC.footer && defaultsC.footer.brand_name, 'AccsPoint', 'content: default footer brand AccsPoint');
    ok(defaultsC.footer && defaultsC.footer.socials.length >= 3, 'content: default social links present');
    ok(defaultsC.footer && defaultsC.footer.columns.length >= 3, 'content: default footer navigation columns present');
    ok(Array.isArray(defaultsC.features) && defaultsC.features.length === 3, 'content: default 3 feature cards');
    ok(defaultsC.warranty && /warranty_expiry/.test(defaultsC.warranty.message), 'content: default warranty message includes {warranty_expiry}');
    eq(defaultsC.contact && defaultsC.contact.email, r.data.support_email, 'content: contact email mirrors support_email');

    // --- Validation errors ---
    r = await admin.put('/api/admin/settings', { hero_heading: 'A' });
    eq(r.status, 400, 'content: hero heading too short → 400');
    r = await admin.put('/api/admin/settings', { hero_stats: [{ label: 'Bad auto', mode: 'auto', dynamic: '' }] });
    eq(r.status, 400, 'content: auto stat without dynamic source → 400');
    r = await admin.put('/api/admin/settings', { hero_stats: new Array(7).fill({ label: 'X', mode: 'manual', value: '1' }) });
    eq(r.status, 400, 'content: more than 6 hero stats → 400');
    r = await admin.put('/api/admin/settings', { footer_socials: [{ label: 'Bad', icon: 'globe', url: 'javascript:alert(1)', enabled: true }] });
    eq(r.status, 400, 'content: javascript: social URL rejected → 400');
    r = await admin.put('/api/admin/settings', { footer_columns: [{ title: 'Bad', enabled: true, links: [{ label: 'Bad', url: 'data:text/html,x', enabled: true }] }] });
    eq(r.status, 400, 'content: data: navigation URL rejected → 400');
    r = await admin.put('/api/admin/settings', { footer_logo: 'javascript:alert(1)' });
    eq(r.status, 400, 'content: invalid footer logo URL → 400');
    r = await admin.put('/api/admin/settings', { contact_whatsapp: 'not-a-link' });
    eq(r.status, 400, 'content: invalid WhatsApp value → 400');
    r = await admin.put('/api/admin/settings', { contact_phone: '<script>' });
    eq(r.status, 400, 'content: invalid phone rejected → 400');
    r = await admin.put('/api/admin/settings', { feature_cards: new Array(13).fill({ heading: 'X', description: '' }) });
    eq(r.status, 400, 'content: more than 12 feature cards → 400');
    r = await admin.put('/api/admin/settings', {});
    eq(r.status, 400, 'content: empty update rejected → 400');

    // --- Hero settings ---
    const newStats = [
      { label: 'Instant delivery', value: '99.9%', mode: 'manual', dynamic: '', icon: 'zap', enabled: true },
      { label: 'Total listings', value: '', mode: 'auto', dynamic: 'listings', icon: 'package-check', enabled: true },
      { label: 'Keys in stock', value: '', mode: 'auto', dynamic: 'keys', icon: 'key-round', enabled: true },
      { label: 'Hidden card', value: 'Nope', mode: 'manual', dynamic: '', icon: 'star', enabled: false }
    ];
    r = await admin.put('/api/admin/settings', {
      hero_eyebrow: 'Trusted digital marketplace', hero_eyebrow_enabled: true,
      hero_heading: 'Fast keys,\nreal support.', hero_description: 'First line\nSecond line', hero_stats: newStats
    });
    eq(r.status, 200, 'content: update hero settings → 200');
    eq(r.data.settings.hero_heading, 'Fast keys,\nreal support.', 'content: hero heading line break persisted');
    eq(r.data.settings.hero_eyebrow_enabled, true, 'content: hero eyebrow enabled flag persisted');
    eq(r.data.settings.hero_stats.length, 4, 'content: all 4 hero stat cards persisted');
    eq(r.data.settings.hero_stats[1].mode, 'auto', 'content: hero stat 2 saved auto mode');
    eq(r.data.settings.hero_stats[3].enabled, false, 'content: hidden stat card saved disabled');
    eq((await db.prepare("SELECT value FROM settings WHERE key = 'hero_heading'").get()).value, 'Fast keys,\nreal support.', 'content: hero heading stored in existing settings table');
    r = await anon.get('/api/public/config');
    eq(r.data.content.hero.heading, 'Fast keys,\nreal support.', 'content: public config serves updated hero heading');
    eq(r.data.content.hero.stats.length, 4, 'content: public config serves updated hero stats');
    ok(r.data.content.hero.stats.some((x) => x.dynamic === 'keys' && x.mode === 'auto'), 'content: public config preserves dynamic stat metadata');

    // --- Footer brand/description/logo ---
    let uploadUrl = '/uploads/smoke-footer-logo.png';
    const fdLogo = new FormData();
    fdLogo.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'smoke-footer-logo.png');
    r = await admin.raw('POST', '/api/admin/upload?type=image', { form: fdLogo });
    eq(r.status, 201, 'content: footer logo upload → 201');
    if (r.data && r.data.url) { uploadUrl = r.data.url; S.uploadedFiles.push(path.basename(r.data.url)); }
    r = await admin.put('/api/admin/settings', {
      footer_brand_name: 'AccsPoint Labs', footer_description: 'Managed footer description',
      footer_description_enabled: false, footer_logo: uploadUrl
    });
    eq(r.status, 200, 'content: update footer content → 200');
    r = await anon.get('/api/public/config');
    eq(r.data.content.footer.brand_name, 'AccsPoint Labs', 'content: public footer brand updated');
    eq(r.data.content.footer.description, 'Managed footer description', 'content: public footer description updated');
    eq(r.data.content.footer.description_enabled, false, 'content: footer description disable flag persisted');
    eq(r.data.content.footer.logo, uploadUrl, 'content: footer logo URL persisted');

    // --- Social links CRUD + reorder ---
    const socials = [
      { label: 'Telegram', icon: 'send', url: 'https://t.me/accspoint_help', enabled: true },
      { label: 'Facebook', icon: 'facebook', url: 'https://facebook.com/accspoint', enabled: true },
      { label: 'Instagram', icon: 'instagram', url: 'https://instagram.com/accspoint', enabled: true },
      { label: 'X', icon: 'twitter', url: 'https://x.com/accspoint', enabled: true },
      { label: 'WhatsApp', icon: 'whatsapp', url: 'https://wa.me/15550102030', enabled: false },
      { label: 'YouTube', icon: 'youtube', url: 'https://youtube.com/@accspoint', enabled: true },
      { label: 'Email', icon: 'mail', url: 'mailto:support@accspoint.io', enabled: true },
      { label: 'Website', icon: 'globe', url: 'https://accspoint.example', enabled: true }
    ];
    r = await admin.put('/api/admin/settings', { footer_socials: socials });
    eq(r.status, 200, 'content: save social links → 200');
    r = await anon.get('/api/public/config');
    const pubSocials = r.data.content.footer.socials;
    eq(pubSocials.length, socials.length, 'content: all 8 social links persisted');
    ok(pubSocials.some((x) => x.label === 'Telegram' && x.icon === 'send' && /t\.me/.test(x.url)), 'content: Telegram social persisted');
    ok(pubSocials.some((x) => x.icon === 'youtube' && x.url.includes('youtube.com')), 'content: YouTube social persisted');
    ok(pubSocials.some((x) => x.url.startsWith('mailto:')), 'content: Email mailto social persisted');
    eq(pubSocials.find((x) => x.label === 'WhatsApp').enabled, false, 'content: disabled social link flag persisted');
    r = await admin.put('/api/admin/settings', { footer_socials: socials.slice().reverse() });
    eq(r.status, 200, 'content: reorder social links → 200');
    r = await anon.get('/api/public/config');
    eq(r.data.content.footer.socials[0].label, 'Website', 'content: social reorder persisted (first = Website)');
    eq(r.data.content.footer.socials[r.data.content.footer.socials.length - 1].label, 'Telegram', 'content: social reorder persisted (last = Telegram)');
    r = await admin.put('/api/admin/settings', { footer_socials: socials });

    // --- Footer navigation CRUD + reorder ---
    const cols = [
      { title: 'Marketplace', enabled: true, links: [
        { label: 'All Products', url: '/', enabled: true },
        { label: 'Special Deals', url: '/deals', enabled: true },
        { label: 'External Blog', url: 'https://example.com/blog', enabled: true }
      ] },
      { title: 'Support', enabled: true, links: [
        { label: 'Support Messenger', url: '#chat', enabled: true },
        { label: 'My Dashboard', url: '/dashboard', enabled: true }
      ] },
      { title: 'Hidden Column', enabled: false, links: [{ label: 'Hidden Link', url: '/privacy', enabled: true }] }
    ];
    r = await admin.put('/api/admin/settings', { footer_columns: cols });
    eq(r.status, 200, 'content: save footer navigation → 200');
    r = await anon.get('/api/public/config');
    const pubCols = r.data.content.footer.columns;
    eq(pubCols.length, 3, 'content: all nav columns persisted');
    eq(pubCols[0].title, 'Marketplace', 'content: nav column order preserved');
    eq(pubCols[0].links[2].url, 'https://example.com/blog', 'content: external nav link persisted');
    eq(pubCols[1].links[0].url, '#chat', 'content: Support Messenger #chat action persisted');
    eq(pubCols[2].enabled, false, 'content: disabled nav column persisted');
    cols[0].links.unshift({ label: 'Featured', url: '/?featured=1', enabled: true });
    cols[0].links.pop();
    cols.reverse();
    r = await admin.put('/api/admin/settings', { footer_columns: cols });
    eq(r.status, 200, 'content: add/delete/reorder footer nav → 200');
    r = await anon.get('/api/public/config');
    eq(r.data.content.footer.columns[0].title, 'Hidden Column', 'content: nav column reorder persisted');
    ok(r.data.content.footer.columns[r.data.content.footer.columns.length - 1].links.some((l) => l.label === 'Featured' && l.url === '/?featured=1'), 'content: nav link added persisted');
    ok(!r.data.content.footer.columns.some((c) => c.links.some((l) => l.label === 'External Blog')), 'content: nav link deleted persisted');

    // --- Contact information ---
    r = await admin.put('/api/admin/settings', {
      contact_heading: 'Need Help?', contact_email_enabled: false, contact_telegram_enabled: true,
      contact_extra_enabled: true, contact_phone_enabled: true, contact_whatsapp_enabled: true,
      contact_extra_text: '24/7 support', contact_phone: '+1 555 010 2030', contact_whatsapp: 'https://wa.me/15550102030',
      support_email: 'Support+New@AccsPoint.io', support_telegram: 'https://t.me/accspoint_help'
    });
    eq(r.status, 200, 'content: update contact info → 200');
    r = await anon.get('/api/public/config');
    eq(r.data.support_email, 'support+new@accspoint.io', 'content: support email lowercased and exposed top-level');
    eq(r.data.content.contact.email, 'support+new@accspoint.io', 'content: contact email exposed in content');
    eq(r.data.content.contact.heading, 'Need Help?', 'content: contact heading updated');
    eq(r.data.content.contact.email_enabled, false, 'content: contact email disabled flag saved');
    eq(r.data.content.contact.telegram, 'https://t.me/accspoint_help', 'content: contact Telegram updated');
    eq(r.data.content.contact.phone, '+1 555 010 2030', 'content: contact phone saved');
    eq(r.data.content.contact.phone_enabled, true, 'content: contact phone enabled');
    eq(r.data.content.contact.whatsapp, 'https://wa.me/15550102030', 'content: contact WhatsApp saved');
    eq(r.data.content.contact.whatsapp_enabled, true, 'content: contact WhatsApp enabled');
    eq(r.data.content.contact.extra_text, '24/7 support', 'content: contact extra text saved');
    r = await admin.put('/api/admin/settings', { support_telegram: 'https://evil.example/x' });
    eq(r.status, 400, 'content: invalid Telegram URL → 400');

    // --- Marketplace feature cards ---
    const cards = [
      { heading: 'Wallet top-ups', description: 'Crypto deposits verified fast.', icon: 'wallet', enabled: true },
      { heading: 'Instant delivery', description: 'Keys revealed after purchase.', icon: 'zap', enabled: true },
      { heading: 'Warranty', description: 'Replacement in one click.', icon: 'shield-check', enabled: true },
      { heading: 'Disabled card', description: 'Should not render.', icon: 'star', enabled: false }
    ];
    r = await admin.put('/api/admin/settings', { feature_cards: cards });
    eq(r.status, 200, 'content: save feature cards → 200');
    r = await anon.get('/api/public/config');
    eq(r.data.content.features.length, 4, 'content: 4 feature cards persisted');
    eq(r.data.content.features[0].heading, 'Wallet top-ups', 'content: feature card heading persisted');
    eq(r.data.content.features[0].icon, 'wallet', 'content: feature card icon persisted');
    eq(r.data.content.features[3].enabled, false, 'content: feature card disabled flag persisted');
    const cards2 = cards.slice(0, 3).reverse();
    cards2.splice(1, 1);
    cards2.push({ heading: 'New Card', description: 'Added later', icon: 'sparkles', enabled: true });
    r = await admin.put('/api/admin/settings', { feature_cards: cards2 });
    eq(r.status, 200, 'content: add/delete feature card → 200');
    r = await anon.get('/api/public/config');
    eq(r.data.content.features.length, 3, 'content: feature card add/delete persisted count');
    ok(r.data.content.features.some((f) => f.heading === 'New Card'), 'content: feature card added persisted');
    ok(!r.data.content.features.some((f) => f.heading === 'Instant delivery'), 'content: feature card deleted persisted');

    // --- Global warranty settings (placeholders, toggles) ---
    r = await admin.put('/api/admin/settings', {
      warranty_heading: 'Warranty for {product_name}',
      warranty_heading_enabled: true,
      warranty_message: 'Bought {purchase_date}. Expires {warranty_expiry} ({warranty_duration}). Unknown {does_not_exist} token.',
      warranty_message_enabled: true,
      warranty_key_security: 'Keep {product_name} keys safe, {customer_name}.',
      warranty_key_security_enabled: true,
      warranty_replacement: 'Need a replacement? Email {support_email}.',
      warranty_replacement_enabled: true,
      warranty_support: 'Support: {support_email}',
      warranty_support_enabled: true
    });
    eq(r.status, 200, 'content: save global warranty settings → 200');
    r = await anon.get('/api/public/config');
    ok(r.data.content.warranty.message.includes('{warranty_expiry}'), 'content: public warranty template keeps placeholders unresolved');
    eq(r.data.content.warranty.heading, 'Warranty for {product_name}', 'content: warranty heading persisted');
    eq(r.data.content.warranty.support_enabled, true, 'content: warranty support enabled persisted');

    // --- Per-product creation with default global fallback + product duration override ---
    r = await admin.post('/api/admin/products', {
      name: 'Warranty Test Product', slug: 'warranty-test-product', categoryName: 'Warranty Test Cat',
      price: '2.50', format: 'KEY', warranty: '10 Days', shortDesc: 'Smoke test product', initialKeys: 'WARR-KEY-ONE-0001\nWARR-KEY-TWO-0002'
    });
    eq(r.status, 201, 'content: create warranty test product → 201');
    const wp = r.data.product;
    ok(!!wp && wp.id > 0, 'content: product id returned');
    eq(wp.warranty_custom_enabled, false, 'content: new product custom warranty disabled by default');
    eq(wp.warranty, '10 Days', 'content: product warranty duration saved');
    r = await anon.get('/api/public/products/warranty-test-product');
    eq(r.status, 200, 'content: public product detail → 200');
    let wi = r.data.product.warranty_info;
    ok(!!wi, 'content: public product includes warranty_info');
    eq(wi.custom, false, 'content: product without override uses global (custom false)');
    eq(wi.heading, 'Warranty for Warranty Test Product', 'content: product warranty {product_name} resolved');
    eq(wi.duration, '10 Days', 'content: product duration overrides global rule');
    eq(wi.warranty_days, 10, 'content: warranty_days reflects product duration 10');
    includes(wi.message, 'the end of your warranty period', 'content: product page expiry placeholder has safe fallback');
    includes(wi.message, 'your purchase date', 'content: product page purchase date placeholder has safe fallback');
    ok(!/\{[a-zA-Z0-9_]+\}/.test(JSON.stringify(wi)), 'content: no raw unresolved placeholders on product warranty_info', JSON.stringify(wi));
    ok(!JSON.stringify(wi).includes('does_not_exist'), 'content: unknown placeholder token stripped');
    includes(wi.key_security, 'valued customer', 'content: customer_name fallback applied');
    ok(wi.replacement.includes('support+new@accspoint.io'), 'content: support_email placeholder resolved from contact email');

    // --- Per-product custom override + persisted fields ---
    r = await admin.put('/api/admin/products/' + wp.id, {
      name: 'Warranty Test Product', slug: 'warranty-test-product', categoryId: wp.category_id,
      price: '2.50', format: 'KEY', warranty: '2 Years', shortDesc: 'Smoke test product',
      isActive: true, warrantyCustomEnabled: true,
      warrantyHeading: 'Custom heading for {product_name}',
      warrantyMessage: 'Custom expiry {warranty_expiry} / {warranty_duration} / {purchase_date}',
      warrantyInstructions: 'Custom instructions shown only for this product.',
      warrantyKeySecurity: 'Custom key security for {product_name}',
      warrantyReplacement: ''
    });
    eq(r.status, 200, 'content: update product with custom warranty override → 200');
    eq(r.data.product.warranty_custom_enabled, true, 'content: product custom warranty enabled persisted');
    eq(r.data.product.warranty_heading, 'Custom heading for {product_name}', 'content: product custom heading persisted');
    eq(r.data.product.warranty_instructions, 'Custom instructions shown only for this product.', 'content: product custom instructions persisted');
    eq(r.data.product.warranty_replacement, '', 'content: custom replacement saved blank');
    r = await anon.get('/api/public/products/warranty-test-product');
    wi = r.data.product.warranty_info;
    eq(wi.custom, true, 'content: product warranty_info custom true');
    eq(wi.heading, 'Custom heading for Warranty Test Product', 'content: custom product heading resolved with product name');
    includes(wi.message, 'Custom expiry', 'content: custom product message used');
    includes(wi.message, '2 Years', 'content: custom product message shows product duration override');
    eq(wi.instructions, 'Custom instructions shown only for this product.', 'content: product warranty instructions rendered');
    eq(wi.key_security, 'Custom key security for Warranty Test Product', 'content: custom key security rendered');
    includes(wi.replacement, 'Need a replacement?', 'content: blank custom field falls back to global replacement');
    includes(wi.replacement, 'support+new@accspoint.io', 'content: fallback replacement resolves {support_email}');
    includes(wi.support, 'Support: support+new@accspoint.io', 'content: global support line always applied when enabled');

    // --- Global update must never overwrite product-specific data ---
    r = await admin.put('/api/admin/settings', { warranty_message: 'Global message changed later', warranty_heading: 'Global heading changed later' });
    eq(r.status, 200, 'content: update global warranty after product override → 200');
    r = await admin.get('/api/admin/products/' + wp.id);
    eq(r.data.product.warranty_message, 'Custom expiry {warranty_expiry} / {warranty_duration} / {purchase_date}', 'content: global warranty update left product custom message intact');
    eq(r.data.product.warranty_heading, 'Custom heading for {product_name}', 'content: global warranty update left product custom heading intact');
    r = await anon.get('/api/public/products/warranty-test-product');
    includes(r.data.product.warranty_info.message, 'Custom expiry', 'content: product still renders custom message after global change');

    // --- Global element disable only hides global fields, custom fields keep working; fallback fields remain hidden ---
    r = await admin.put('/api/admin/settings', { warranty_key_security_enabled: false, warranty_support_enabled: false, warranty_message_enabled: false, warranty_replacement_enabled: false });
    eq(r.status, 200, 'content: disable global warranty elements → 200');
    r = await anon.get('/api/public/products/warranty-test-product');
    wi = r.data.product.warranty_info;
    includes(wi.key_security, 'Custom key security', 'content: custom key security still shown when global disabled');
    includes(wi.message, 'Custom expiry', 'content: custom message still shown when global message disabled');
    eq(wi.support, '', 'content: disabled global support hidden');
    eq(wi.replacement, '', 'content: disabled global replacement hidden when product blank (fallback respects global toggle)');

    // --- Custom override disabled: fallback to global, product-specific data preserved ---
    r = await admin.put('/api/admin/products/' + wp.id, {
      name: 'Warranty Test Product', slug: 'warranty-test-product', categoryId: wp.category_id,
      price: '2.50', format: 'KEY', warranty: '2 Years', shortDesc: 'Smoke test product',
      isActive: true, warrantyCustomEnabled: false
    });
    eq(r.status, 200, 'content: disable product custom warranty override → 200');
    eq(r.data.product.warranty_custom_enabled, false, 'content: product override disabled persisted');
    eq(r.data.product.warranty_heading, 'Custom heading for {product_name}', 'content: disabling override preserves stored custom heading');
    eq(r.data.product.warranty_instructions, 'Custom instructions shown only for this product.', 'content: disabling override preserves stored custom instructions');
    r = await admin.put('/api/admin/settings', { warranty_heading_enabled: true, warranty_message_enabled: true, warranty_key_security_enabled: true, warranty_replacement_enabled: true, warranty_support_enabled: true });
    eq(r.status, 200, 'content: re-enable global warranty elements → 200');
    r = await anon.get('/api/public/products/warranty-test-product');
    wi = r.data.product.warranty_info;
    eq(wi.custom, false, 'content: disabled product override falls back to global');
    eq(wi.heading, 'Global heading changed later', 'content: fallback uses global heading');
    eq(wi.message, 'Global message changed later', 'content: fallback uses global message');
    eq(wi.instructions, '', 'content: product custom instructions not shown when override disabled');
    includes(wi.key_security, 'Keep Warranty Test Product keys safe', 'content: fallback uses global key security');
    includes(wi.replacement, 'support+new@accspoint.io', 'content: fallback uses global replacement');

    // Re-enable override for purchase test, with placeholders including purchase date and expiry
    r = await admin.put('/api/admin/products/' + wp.id, {
      name: 'Warranty Test Product', slug: 'warranty-test-product', categoryId: wp.category_id,
      price: '2.50', format: 'KEY', warranty: '2 Years', shortDesc: 'Smoke test product',
      isActive: true, warrantyCustomEnabled: true,
      warrantyHeading: 'Custom heading for {product_name}',
      warrantyMessage: 'Custom expiry {warranty_expiry} / {warranty_duration} / {purchase_date} / {customer_name}',
      warrantyInstructions: 'Custom instructions shown only for this product.',
      warrantyKeySecurity: 'Custom key security for {product_name}',
      warrantyReplacement: ''
    });
    eq(r.status, 200, 'content: re-enable product override → 200');

    // --- Purchase flow: warranty_info on checkout response, order detail and persisted expiry ---
    r = await buyer1.get('/api/auth/me');
    const b1PrevBalance = r.data.user.balance_cents;
    r = await admin.put('/api/admin/users/' + S.buyer1Id, { balance: '50.00' });
    eq(r.status, 200, 'content: top up buyer1 for warranty purchase → 200');
    const beforePurchase = Date.now();
    r = await buyer1.post('/api/user/checkout', { slug: 'warranty-test-product', qty: 1 });
    const afterPurchase = Date.now();
    eq(r.status, 201, 'content: checkout warranty test product → 201');
    const wo = r.data.order;
    ok(!!wo && wo.warranty_info, 'content: checkout response includes warranty_info');
    eq(wo.warranty_info.custom, true, 'content: purchased order warranty_info flags custom product');
    eq(wo.warranty_info.duration, '2 Years', 'content: order uses product duration override');
    eq(wo.warranty_info.warranty_days, 730, 'content: order warranty days 730 for 2 Years');
    ok(!!wo.warranty_info.purchase_date, 'content: order warranty_info has purchase_date');
    ok(!!wo.warranty_info.expiry, 'content: order warranty_info has computed expiry');
    includes(wo.warranty_info.message, 'Custom expiry', 'content: order warranty message uses product custom copy');
    includes(wo.warranty_info.heading, 'Custom heading for Warranty Test Product', 'content: order warranty heading resolved');
    ok(!/\{[a-zA-Z0-9_]+\}/.test(JSON.stringify(wo.warranty_info)), 'content: order warranty_info has no raw placeholders');
    const expMs = new Date(wo.warranty_info.expiry).getTime();
    const pdateMs = new Date(wo.warranty_info.purchase_date).getTime();
    eq(Math.round((expMs - pdateMs) / 86400000), 730, 'content: expiry is purchase date + 730 days (not current date + something else)');
    ok(pdateMs >= beforePurchase - 2000 && pdateMs <= afterPurchase + 2000, 'content: order purchase_date matches actual purchase time');
    const persistedUntil = (await db.prepare('SELECT warranty_until FROM orders WHERE id = ?').get(wo.id)).warranty_until;
    ok(!!persistedUntil, 'content: orders.warranty_until persisted');
    eq(new Date(persistedUntil).toISOString(), new Date(wo.warranty_info.expiry).toISOString(), 'content: persisted warranty_until matches resolved expiry');
    ok(Math.abs(new Date(persistedUntil).getTime() - (pdateMs + 730 * 86400000)) < 1000, 'content: persisted warranty expiry derived from purchase date + product duration');
    const expLabel = new Date(wo.warranty_info.expiry).toISOString();
    const fmtMonths = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const expD = new Date(wo.warranty_info.expiry);
    includes(wo.warranty_info.message, fmtMonths[expD.getUTCMonth()] + ' ' + expD.getUTCDate() + ', ' + expD.getUTCFullYear(), 'content: order warranty message contains computed expiry date');
    includes(wo.warranty_info.message, '2 Years', 'content: order warranty message contains duration');
    includes(wo.warranty_info.message, 'Test Buyer QA', 'content: order warranty message contains customer_name');

    r = await buyer1.get('/api/user/orders/' + wo.id);
    eq(r.status, 200, 'content: fetch purchased order → 200');
    ok(!!r.data.order.warranty_info && r.data.order.warranty_info.expiry === wo.warranty_info.expiry, 'content: order detail returns same resolved warranty_info');
    r = await buyer1.get('/api/user/orders');
    const listWo = (r.data.orders || []).find((o) => o.id === wo.id);
    ok(!!listWo && !!listWo.warranty_info && !!listWo.warranty_info.heading, 'content: orders list includes warranty_info');
    r = await buyer1.get('/api/user/overview');
    ok(!!r.data && !!r.data.recent_orders && r.data.recent_orders.every((o) => !o.warranty_info || !/\{[a-zA-Z0-9_]+\}/.test(JSON.stringify(o.warranty_info))), 'content: overview recent orders contain no raw placeholders');

    // --- Global fallback purchase (custom disabled) still gets dynamic expiry from own product duration ---
    r = await admin.put('/api/admin/products/' + wp.id, {
      name: 'Warranty Test Product', slug: 'warranty-test-product', categoryId: wp.category_id,
      price: '2.50', format: 'KEY', warranty: '45 Days', shortDesc: 'Smoke test product',
      isActive: true, warrantyCustomEnabled: false
    });
    eq(r.status, 200, 'content: set product to 45 Days global fallback → 200');
    r = await buyer1.post('/api/user/checkout', { slug: 'warranty-test-product', qty: 1 });
    eq(r.status, 201, 'content: second checkout with global warranty fallback → 201');
    const wo2 = r.data.order;
    eq(wo2.warranty_info.custom, false, 'content: fallback order custom false');
    eq(wo2.warranty_info.duration, '45 Days', 'content: fallback order still uses product 45 Days duration');
    eq(wo2.warranty_info.warranty_days, 45, 'content: fallback order warranty_days 45');
    eq(Math.round((new Date(wo2.warranty_info.expiry).getTime() - new Date(wo2.warranty_info.purchase_date).getTime()) / 86400000), 45, 'content: fallback order expiry = purchase date + 45 days');
    includes(wo2.warranty_info.message, 'Global message changed later', 'content: fallback order uses global warranty message');
    ok(!/\{[a-zA-Z0-9_]+\}/.test(JSON.stringify(wo2.warranty_info)), 'content: fallback order warranty_info has no raw placeholders');

    // Restore buyer1 wallet balance for later tests
    r = await admin.put('/api/admin/users/' + S.buyer1Id, { balance: (b1PrevBalance / 100).toFixed(2) });
    eq(r.status, 200, 'content: restore buyer1 balance → 200');

    // =====================================================================
    section('O. Audit trail, exports, bids, account security and final consistency');
    // =====================================================================
    r = await admin.get('/api/admin/audit');
    eq(r.status, 200, 'audit list → 200');
    ok(r.data.logs.length === 15, 'default audit page size 15');
    ok(r.data.pagination.total > 25, 'audit log accumulated many entries', r.data.pagination.total);
    ok(Array.isArray(r.data.actions) && r.data.actions.includes('DEPOSIT_APPROVE') && r.data.actions.includes('ORDER_REFUND'), 'distinct actions list includes new actions');
    r = await admin.get('/api/admin/audit?action=DEPOSIT_APPROVE');
    ok(r.data.logs.length >= 1 && r.data.logs.every((l) => l.action === 'DEPOSIT_APPROVE'), 'action filter applied');
    ok(r.data.logs.some((l) => l.target === S.dep1.ref), 'deposit approve log targets the deposit ref');
    r = await admin.get('/api/admin/audit?action=LOGIN&status=FAILED');
    ok(r.data.logs.length >= 1 && r.data.logs.every((l) => l.status === 'FAILED' && l.action === 'LOGIN'), 'status filter applied (failed logins)');
    r = await admin.get('/api/admin/audit?action=ORDER_REFUND&sort=OLDEST');
    ok(r.data.logs.length >= 1 && r.data.logs[0].action === 'ORDER_REFUND', 'refund audit entry exists');
    r = await admin.get('/api/admin/audit?search=' + encodeURIComponent(S.dep1.ref));
    ok(r.data.logs.some((l) => l.target === S.dep1.ref), 'search matches target');
    r = await admin.get('/api/admin/audit?page=2&limit=5');
    eq(r.data.logs.length, 5, 'limit=5 page 2 returns 5 rows');
    eq(r.data.pagination.page, 2, 'pagination page 2 echoed');
    ok(r.data.pagination.pages >= 5, 'pagination pages computed');
    r = await admin.get('/api/admin/audit?sort=OLDEST&limit=50');
    ok(r.data.logs[0].created_at <= r.data.logs[r.data.logs.length - 1].created_at, 'OLDEST sort orders ascending');
    r = await admin.get('/api/admin/audit?from=2020-01-01&to=2020-01-02');
    eq(r.data.logs.length, 0, 'date range filter excludes out-of-range logs');

    r = await admin.get('/api/admin/audit/export?action=ORDER_REFUND');
    eq(r.status, 200, 'audit export → 200');
    includes(r.headers.get('content-type') || '', 'text/csv', 'audit export is CSV');
    includes(r.text, 'ID,Date,Actor,Action,Status,Target,Details,IP', 'audit CSV header');
    includes(r.text, 'ORDER_REFUND', 'audit CSV contains filtered rows');
    ok(!r.text.includes('DEPOSIT_APPROVE'), 'audit CSV respects action filter');
    r = await admin.get('/api/admin/audit/export?status=FAILED&action=LOGIN');
    includes(r.text, 'FAILED', 'audit CSV status filter');

    // --- bids ---
    const auc = S.auctions.find((a) => a.code === 'AUC-1');
    ok(!!auc, 'seeded auction AUC-1 present');
    if (auc) {
      r = await demo.get('/api/user/bids');
      eq(r.status, 200, 'user bids → 200');
      ok(Array.isArray(r.data.bids) && r.data.bids.length >= 1, 'demo has seeded bids');
      r = await demo.post('/api/user/bids', { auctionId: auc.id, amount: (auc.next_bid_cents - 1) / 100 });
      eq(r.status, 400, 'bid below next minimum → 400');
      includes(r.data.error, 'at least', 'bid error states minimum');
      r = await demo.post('/api/user/bids', { auctionId: 99999, amount: 100 });
      eq(r.status, 404, 'bid on unknown auction → 404');
      r = await demo.post('/api/user/bids', { auctionId: auc.id, amount: auc.next_bid_cents / 100 });
      eq(r.status, 201, 'minimum valid bid accepted → 201');
      eq(r.data.bid.amount_cents, auc.next_bid_cents, 'bid amount stored in cents');
      eq(r.data.bid.next_bid_cents, auc.next_bid_cents + auc.min_increment_cents, 'response returns next required bid');
      r = await anon.get('/api/public/auctions');
      eq(r.data.auctions.find((a) => a.id === auc.id).current_cents, auc.next_bid_cents, 'auction current bid updated');
      r = await demo.get('/api/user/bids');
      const topBid = r.data.bids.find((b) => b.auction_id === auc.id && b.amount_cents === auc.next_bid_cents);
      ok(!!topBid && topBid.status === 'ACTIVE', 'new bid is ACTIVE and top');
      const over = auc.next_bid_cents + auc.min_increment_cents;
      r = await buyer1.post('/api/user/bids', { auctionId: auc.id, amount: over / 100 });
      eq(r.status, 201, 'second bidder overbids → 201');
      r = await demo.get('/api/user/bids');
      eq(r.data.bids.find((b) => b.auction_id === auc.id && b.amount_cents === auc.next_bid_cents).status, 'OUTBID', 'previous top bid now OUTBID');
      r = await demo.get('/api/user/notifications');
      ok(r.data.notifications.some((n) => /outbid/i.test(n.title)), 'outbid notification sent to previous leader');
    }

    // --- buyer account security ---
    r = await buyer1.post('/api/user/change-password', { currentPassword: 'wrong-pass', newPassword: 'NewPass!234' });
    eq(r.status, 400, 'change password wrong current → 400');
    r = await buyer1.post('/api/user/change-password', { currentPassword: 'Passw0rd!23', newPassword: 'short' });
    eq(r.status, 400, 'change password weak new → 400');
    r = await buyer1.post('/api/user/change-password', { currentPassword: 'Passw0rd!23', newPassword: 'Passw0rd!23' });
    eq(r.status, 400, 'change password same as current → 400');
    const buyer1b = makeClient(base);
    r = await buyer1b.post('/api/auth/login', { email: 'buyer1@test.local', password: 'Passw0rd!23' });
    eq(r.status, 200, 'buyer1 second device login → 200');
    r = await buyer1.post('/api/user/change-password', { currentPassword: 'Passw0rd!23', newPassword: 'NewPass!234' });
    eq(r.status, 200, 'buyer change password → 200');
    r = await buyer1b.get('/api/user/overview');
    eq(r.status, 401, 'other buyer sessions signed out after password change');
    r = await buyer1.get('/api/user/overview');
    eq(r.status, 200, 'current buyer session still valid');
    r = await buyer1b.post('/api/auth/login', { email: 'buyer1@test.local', password: 'Passw0rd!23' });
    eq(r.status, 401, 'old buyer password rejected');
    r = await buyer1b.post('/api/auth/login', { email: 'buyer1@test.local', password: 'NewPass!234' });
    eq(r.status, 200, 'new buyer password works');

    r = await buyer1.post('/api/user/two-factor', { enabled: true });
    eq(r.status, 200, 'enable 2FA → 200');
    eq(r.data.two_factor, true, 'two_factor true');
    r = await buyer1.get('/api/auth/me');
    eq(r.data.user.two_factor, true, '/auth/me reflects 2FA enabled');
    r = await buyer1.post('/api/user/two-factor', { enabled: false });
    eq(r.data.two_factor, false, '2FA disabled again');

    r = await buyer1.get('/api/user/notifications');
    ok(r.data.unread_count >= 2, 'buyer1 has unread notifications', r.data.unread_count);
    r = await buyer1.post('/api/user/notifications/read-all', {});
    eq(r.status, 200, 'mark all notifications read → 200');
    r = await buyer1.get('/api/user/notifications');
    eq(r.data.unread_count, 0, 'unread count 0 after read-all');
    ok(r.data.notifications.every((n) => n.is_read === true), 'all notifications flagged read');
    r = await buyer1.get('/api/user/activity');
    eq(r.status, 200, 'user activity → 200');
    ok(r.data.activity.length > 0 && Array.isArray(r.data.actions), 'activity rows + action filter list');
    ok(r.data.actions.includes('ORDER_COMPLETE'), 'activity actions include ORDER_COMPLETE');
    r = await buyer1.get('/api/user/activity?action=ORDER_COMPLETE');
    ok(r.data.activity.every((a) => a.action === 'ORDER_COMPLETE'), 'activity action filter applied');
    r = await anon.get('/api/user/activity');
    eq(r.status, 401, 'anonymous activity → 401');

    // --- final consistency ---
    r = await admin.get('/api/admin/summary');
    eq(r.status, 200, 'final admin summary → 200');
    eq(r.data.pending_deposits, 1, 'only seeded pending deposit remains');
    eq(r.data.pending_users, 1, 'only seeded pending user (Rafi) remains');
    eq(r.data.require_manual_approval, true, 'manual approval ON at the end');
    const fkCount = (await db.prepare("SELECT COUNT(*) c FROM pg_constraint WHERE contype = 'f' AND connamespace = current_schema()::regnamespace").get()).c;
    ok(fkCount > 10, 'PostgreSQL foreign keys defined (' + fkCount + ')');
    eq((await db.prepare('SELECT COUNT(*) c FROM (SELECT LOWER(TRIM(tx_hash)) t, COUNT(*) n FROM deposits GROUP BY LOWER(TRIM(tx_hash)) HAVING COUNT(*) > 1)').get()).c, 0, 'no duplicate normalized tx hashes exist');

    // =====================================================================
    section('Q. Special Deals: admin CRUD, storefront listing and server-validated deal checkout');
    // =====================================================================
    // --- admin-only guards ---
    r = await anon.get('/api/admin/deals');
    eq(r.status, 401, 'deals: anonymous admin list → 401');
    r = await demo.get('/api/admin/deals');
    eq(r.status, 403, 'deals: non-admin admin list → 403');
    r = await demo.post('/api/admin/deals', { productId: 1, dealPrice: '5.00' });
    eq(r.status, 403, 'deals: non-admin create → 403');
    r = await admin.post('/api/admin/deals', { productId: 1, dealPrice: '5.00' }, { csrf: false });
    eq(r.status, 403, 'deals: admin create without CSRF header → 403');

    // --- seeded deals + public storefront shape ---
    r = await admin.get('/api/admin/deals');
    eq(r.status, 200, 'deals: admin list → 200');
    const seededDeals = r.data.deals || [];
    ok(seededDeals.length >= 2, 'deals: existing discounted listings backfilled/seeded', seededDeals.length);
    const winDeal = seededDeals.find((d) => d.product_id === 1);
    ok(!!winDeal, 'deals: seeded Windows deal present');
    eq(winDeal.original_price_cents, 1299, 'deals: Windows original price = product price 1299');
    eq(winDeal.deal_price_cents, 1039, 'deals: Windows deal price 1039 from 20% off');
    eq(winDeal.discount_badge, '20% OFF', 'deals: auto badge computed for Windows');
    eq(winDeal.badge_is_custom, false, 'deals: auto badge not flagged custom');
    eq(winDeal.product_name, 'Windows 11 Pro Retail Activation Key (Global 32/64-bit)', 'deals: joined product name present');
    ok(seededDeals.every((d) => !(r.data.available_products || []).some((p) => p.id === d.product_id)), 'deals: available candidates exclude already-assigned products');

    r = await anon.get('/api/public/deals');
    eq(r.status, 200, 'deals: public /api/public/deals → 200');
    ok(r.data.products.length >= 2, 'deals: active deals returned');
    ok(!('auctions' in r.data), 'deals: public payload exposes no auctions');
    const pubWin = r.data.products.find((p) => p.product_id === 1);
    ok(!!pubWin, 'deals: Windows active deal on public page');
    ok(!!pubWin.deal_id && pubWin.deal_id === winDeal.id, 'deals: public deal carries deal_id selector');
    eq(pubWin.original_price_cents, 1299, 'deals: public original price');
    eq(pubWin.deal_price_cents, 1039, 'deals: public promotional price');
    eq(pubWin.discount_badge, '20% OFF', 'deals: public badge');
    ok(typeof pubWin.name === 'string' && pubWin.name.length > 0, 'deals: public title present');
    ok(typeof pubWin.category === 'string' && pubWin.category.length > 0, 'deals: public category present');
    ok(typeof pubWin.description === 'string' && pubWin.description.length > 0, 'deals: public description present');
    ok(typeof pubWin.image_url === 'string' || typeof pubWin.emoji === 'string', 'deals: public image/icon present');
    eq(pubWin.stock, 2, 'deals: public live stock present');
    ok(typeof pubWin.warranty === 'string' && pubWin.warranty.length > 0, 'deals: public warranty present');
    ok(/^\/[^/]+\//.test(pubWin.path || ''), 'deals: public details path present');

    // --- create a dedicated product with keys + warranty ---
    r = await admin.post('/api/admin/products', {
      name: 'Special Deal Smoke Product', categoryName: 'Deal Smoke Category',
      price: '20.00', discountPercent: 0, emoji: '🎯',
      shortDesc: 'Original product short description', fullDesc: 'Original product full description',
      format: 'KEY', warranty: '45 Days', region: 'Global', delivery: 'Instant',
      isInstant: true, isPinned: false, isFeatured: false, isActive: true,
      initialKeys: 'DEAL-KEY-0001\nDEAL-KEY-0002\nDEAL-KEY-0003'
    });
    eq(r.status, 201, 'deals: create dedicated product with keys → 201');
    const dealProd = r.data.product;
    eq(dealProd.price_cents, 2000, 'deals: product original price 2000');
    eq(dealProd.final_cents, 2000, 'deals: product marketplace price 2000');
    eq(dealProd.stock, 3, 'deals: dedicated product has 3 keys');

    // --- validation on create ---
    r = await admin.post('/api/admin/deals', { productId: dealProd.id, dealPrice: '0' });
    eq(r.status, 400, 'deals: promotional price 0 rejected');
    r = await admin.post('/api/admin/deals', { productId: dealProd.id, dealPrice: '-5.00' });
    eq(r.status, 400, 'deals: negative promotional price rejected');
    r = await admin.post('/api/admin/deals', { productId: dealProd.id, dealPrice: 'abc' });
    eq(r.status, 400, 'deals: non-numeric promotional price rejected');
    r = await admin.post('/api/admin/deals', { productId: dealProd.id, dealPrice: '12.345' });
    eq(r.status, 400, 'deals: >2 decimal promotional price rejected');
    r = await admin.post('/api/admin/deals', { productId: dealProd.id, dealPrice: '20.01' });
    eq(r.status, 400, 'deals: promotional price above original rejected');
    r = await admin.post('/api/admin/deals', { productId: 99999, dealPrice: '10.00' });
    eq(r.status, 404, 'deals: unknown product → 404');
    r = await admin.post('/api/admin/deals', { productId: dealProd.id, dealPrice: '15.00', sortOrder: 'abc' });
    eq(r.status, 400, 'deals: invalid display order rejected');

    // --- create with auto badge, title/description override, featured, sort order ---
    r = await admin.post('/api/admin/deals', {
      productId: dealProd.id, title: 'Smoke Deal Title', description: 'Smoke deal description override',
      dealPrice: '12.50', discountBadge: '', isFeatured: true, sortOrder: -5, active: true
    });
    eq(r.status, 201, 'deals: create assignment → 201');
    const smokeDeal = r.data.deal;
    eq(smokeDeal.product_id, dealProd.id, 'deals: assignment linked to existing product id');
    eq(smokeDeal.original_price_cents, 2000, 'deals: original price auto-retrieved from product');
    eq(smokeDeal.deal_price_cents, 1250, 'deals: promotional price stored');
    eq(smokeDeal.title, 'Smoke Deal Title', 'deals: title override stored');
    eq(smokeDeal.description, 'Smoke deal description override', 'deals: description override stored');
    eq(smokeDeal.discount_badge, '38% OFF', 'deals: blank badge auto-calculated to 38% OFF');
    eq(smokeDeal.badge_is_custom, false, 'deals: auto badge flagged non-custom');
    eq(smokeDeal.is_featured, true, 'deals: featured stored');
    eq(smokeDeal.sort_order, -5, 'deals: display order stored');
    eq(smokeDeal.active, true, 'deals: active stored');
    eq((await db.prepare('SELECT COUNT(*) c FROM products WHERE name = ?').get('Special Deal Smoke Product')).c, 1, 'deals: assignment did not duplicate product');

    // --- duplicate assignment blocked ---
    r = await admin.post('/api/admin/deals', { productId: dealProd.id, dealPrice: '10.00' });
    eq(r.status, 409, 'deals: duplicate assignment for same product → 409');

    // --- Marketplace unaffected by deal assignment ---
    r = await anon.get('/api/public/products/special-deal-smoke-product');
    eq(r.status, 200, 'deals: product still visible in Marketplace → 200');
    eq(r.data.product.price_cents, 2000, 'deals: Marketplace product original price unchanged');
    eq(r.data.product.final_cents, 2000, 'deals: Marketplace final price unchanged by deal');
    eq(r.data.product.discount_percent, 0, 'deals: Marketplace discount untouched');
    r = await anon.get('/api/public/products?search=Special%20Deal%20Smoke');
    ok(r.data.products.some((p) => p.id === dealProd.id && p.final_cents === 2000), 'deals: Marketplace listing still normal price');

    // --- public active deal listing + ordering ---
    r = await anon.get('/api/public/deals');
    const pubSmoke = r.data.products.find((p) => p.product_id === dealProd.id);
    ok(!!pubSmoke, 'deals: active assignment appears on public Special Deals page');
    eq(pubSmoke.deal_id, smokeDeal.id, 'deals: public deal_id matches assignment');
    eq(pubSmoke.name, 'Smoke Deal Title', 'deals: public title override shown');
    eq(pubSmoke.description, 'Smoke deal description override', 'deals: public description override shown');
    eq(pubSmoke.original_price_cents, 2000, 'deals: public original price shown');
    eq(pubSmoke.deal_price_cents, 1250, 'deals: public promotional price shown');
    eq(pubSmoke.discount_badge, '38% OFF', 'deals: public auto discount badge');
    eq(pubSmoke.stock, 3, 'deals: public stock shown');
    eq(pubSmoke.warranty, '45 Days', 'deals: public warranty shown');
    eq(pubSmoke.category, 'Deal Smoke Category', 'deals: public category shown');
    eq(r.data.products[0].product_id, dealProd.id, 'deals: featured + lower order appears first');

    // --- update: promo price, title/description, manual badge, featured, order, inactive ---
    r = await admin.put('/api/admin/deals/' + smokeDeal.id, {
      title: 'Updated Deal Title', description: 'Updated deal description',
      dealPrice: '10.00', discountBadge: 'HALF OFF', isFeatured: false, sortOrder: 7, active: false
    });
    eq(r.status, 200, 'deals: update assignment inactive → 200');
    ok(r.data.deal.title === 'Updated Deal Title' && r.data.deal.description === 'Updated deal description', 'deals: title + description updated');
    eq(r.data.deal.deal_price_cents, 1000, 'deals: promotional price updated');
    eq(r.data.deal.discount_badge, 'HALF OFF', 'deals: manual badge stored');
    eq(r.data.deal.badge_is_custom, true, 'deals: manual badge flagged custom');
    eq(r.data.deal.is_featured, false, 'deals: featured toggled off');
    eq(r.data.deal.sort_order, 7, 'deals: display order updated');
    eq(r.data.deal.active, false, 'deals: active toggled off');

    // --- inactive deal hidden from public, quote falls back to Marketplace pricing ---
    r = await anon.get('/api/public/deals');
    ok(!r.data.products.some((p) => p.product_id === dealProd.id), 'deals: inactive assignment hidden from public deals');
    r = await demo.get('/api/user/checkout/special-deal-smoke-product?qty=1&deal=' + smokeDeal.id);
    eq(r.status, 200, 'deals: quote with inactive deal still returns 200');
    eq(r.data.unit_cents, 2000, 'deals: inactive deal falls back to Marketplace price 2000');
    eq(r.data.deal, null, 'deals: inactive deal not returned in quote');
    eq(r.data.deal_unavailable, true, 'deals: quote signals deal unavailable');

    // --- update validation: price above original / zero rejected even while inactive ---
    r = await admin.put('/api/admin/deals/' + smokeDeal.id, { dealPrice: '20.01' });
    eq(r.status, 400, 'deals: update price above original rejected');
    r = await admin.put('/api/admin/deals/' + smokeDeal.id, { dealPrice: '0' });
    eq(r.status, 400, 'deals: update price 0 rejected');

    // --- reactivate preserves values; quote + public visible again ---
    r = await admin.put('/api/admin/deals/' + smokeDeal.id, { active: true });
    eq(r.status, 200, 'deals: reactivate assignment → 200');
    eq(r.data.deal.title, 'Updated Deal Title', 'deals: reactivate preserves title');
    eq(r.data.deal.deal_price_cents, 1000, 'deals: reactivate preserves promo price');
    eq(r.data.deal.discount_badge, 'HALF OFF', 'deals: reactivate preserves manual badge');
    r = await anon.get('/api/public/deals');
    ok(r.data.products.some((p) => p.product_id === dealProd.id && p.deal_price_cents === 1000), 'deals: reactivated deal visible again');

    r = await demo.get('/api/user/checkout/special-deal-smoke-product?qty=1&deal=' + smokeDeal.id + '&price=0.01&unitPrice=1');
    eq(r.status, 200, 'deals: active deal quote → 200');
    eq(r.data.unit_cents, 1000, 'deals: active deal uses promotional price 1000');
    eq(r.data.deal.id, smokeDeal.id, 'deals: quote returns active deal info');
    eq(r.data.deal.title, 'Updated Deal Title', 'deals: quote carries deal title override');
    eq(r.data.deal.description, 'Updated deal description', 'deals: quote carries deal description override');
    eq(r.data.deal.original_price_cents, 2000, 'deals: quote carries original price');
    eq(r.data.deal.discount_badge, 'HALF OFF', 'deals: quote carries discount badge');
    eq(r.data.deal_unavailable, false, 'deals: active deal not flagged unavailable');

    // --- deal id from another product and unknown deal id fall back to Marketplace ---
    r = await demo.get('/api/user/checkout/special-deal-smoke-product?qty=1&deal=' + winDeal.id);
    eq(r.data.unit_cents, 2000, 'deals: mismatched deal id falls back to Marketplace price');
    eq(r.data.deal_unavailable, true, 'deals: mismatched deal flagged unavailable');
    r = await demo.get('/api/user/checkout/special-deal-smoke-product?qty=1&deal=999999');
    eq(r.data.unit_cents, 2000, 'deals: unknown deal id falls back to Marketplace price');
    eq(r.data.deal_unavailable, true, 'deals: unknown deal flagged unavailable');

    // --- checkout with active deal ignores client-supplied price fields ---
    r = await admin.get('/api/admin/users?search=demo@accspoint.io');
    const dealDemoUser = (r.data.users || []).find((u) => u.email === 'demo@accspoint.io');
    ok(!!dealDemoUser, 'deals: found demo user for checkout top-up');
    r = await admin.put('/api/admin/users/' + dealDemoUser.id, { balance: '50.00' });
    eq(r.status, 200, 'deals: top up demo wallet → 200');

    r = await demo.post('/api/user/checkout', {
      slug: 'special-deal-smoke-product', qty: 1, dealId: smokeDeal.id,
      price: '0.01', unitPrice: '1', total: '1', unit_price_cents: 1, total_cents: 1
    });
    eq(r.status, 201, 'deals: deal checkout → 201');
    const dealOrder = r.data.order;
    eq(dealOrder.unit_price_cents, 1000, 'deals: order unit price from active deal (1000)');
    eq(dealOrder.subtotal_cents, 1000, 'deals: order subtotal from active deal');
    eq(dealOrder.total_cents, 1000, 'deals: order total from active deal');
    eq(dealOrder.balance_before_cents, 5000, 'deals: deal order balance before 5000');
    eq(dealOrder.balance_after_cents, 4000, 'deals: deal order balance after 4000');
    eq(dealOrder.keys.length, 1, 'deals: deal order delivered 1 key');
    ok(/^DEAL-KEY-/.test(dealOrder.keys[0].key_value), 'deals: deal order delivered real product key');

    // --- checkout without deal uses normal Marketplace price ---
    r = await demo.post('/api/user/checkout', { slug: 'special-deal-smoke-product', qty: 1 });
    eq(r.status, 201, 'deals: Marketplace checkout of same product → 201');
    const marketOrder = r.data.order;
    eq(marketOrder.unit_price_cents, 2000, 'deals: Marketplace checkout charges unchanged price 2000');
    eq(marketOrder.total_cents, 2000, 'deals: Marketplace checkout total 2000');
    eq(marketOrder.balance_after_cents, 2000, 'deals: Marketplace checkout balance after 2000');

    // --- delete assignment: product, keys, orders and Marketplace preserved ---
    r = await admin.del('/api/admin/deals/' + smokeDeal.id);
    eq(r.status, 200, 'deals: delete assignment → 200');
    eq(r.data.product_id, dealProd.id, 'deals: delete reports linked product id');
    r = await admin.del('/api/admin/deals/' + smokeDeal.id);
    eq(r.status, 404, 'deals: deleting already-removed deal → 404');

    r = await admin.get('/api/admin/deals');
    ok(!(r.data.deals || []).some((d) => d.product_id === dealProd.id), 'deals: assignment gone from admin list');
    ok((r.data.available_products || []).some((p) => p.id === dealProd.id), 'deals: product available to assign again after delete');
    r = await anon.get('/api/public/deals');
    ok(!r.data.products.some((p) => p.product_id === dealProd.id), 'deals: removed assignment hidden from public deals');
    r = await anon.get('/api/public/products/special-deal-smoke-product');
    eq(r.status, 200, 'deals: product preserved in Marketplace after deal delete');
    eq(r.data.product.price_cents, 2000, 'deals: product original price preserved');
    eq(r.data.product.final_cents, 2000, 'deals: product Marketplace price preserved');
    eq(r.data.product.stock, 1, 'deals: remaining inventory preserved (1 key unsold)');
    eq(r.data.product.warranty, '45 Days', 'deals: product warranty preserved');
    r = await admin.get('/api/admin/products/' + dealProd.id + '/keys');
    eq(r.data.counts.ALL, 3, 'deals: all product keys still exist');
    eq(r.data.counts.SOLD, 2, 'deals: sold keys remain linked to orders');
    eq(r.data.counts.UNSOLD, 1, 'deals: unsold stock remains available');
    r = await demo.get('/api/user/orders/' + dealOrder.id);
    eq(r.status, 200, 'deals: old deal order still accessible');
    eq(r.data.order.unit_price_cents, 1000, 'deals: old order keeps purchased deal price 1000');
    eq(r.data.order.total_cents, 1000, 'deals: old order total unchanged');
    r = await demo.get('/api/user/orders/' + marketOrder.id);
    eq(r.data.order.unit_price_cents, 2000, 'deals: old Marketplace order keeps its price');

    r = await demo.get('/api/user/checkout/special-deal-smoke-product?qty=1&deal=' + smokeDeal.id);
    eq(r.data.unit_cents, 2000, 'deals: removed deal returns to Marketplace pricing');
    eq(r.data.deal_unavailable, true, 'deals: removed deal flagged unavailable');
    r = await demo.post('/api/user/checkout', { slug: 'special-deal-smoke-product', qty: 1, dealId: smokeDeal.id });
    eq(r.status, 201, 'deals: checkout with removed deal id still completes at normal price');
    eq(r.data.order.unit_price_cents, 2000, 'deals: removed deal checkout charges Marketplace price 2000');

    // --- new Special Deals-only product (mode=new) ---
    r = await admin.post('/api/admin/deals', {
      mode: 'new', name: 'Bad Special Only Product', categoryName: 'Bad Deal Only Category',
      price: '20.00', dealPrice: '20.01', initialKeys: 'BAD-KEY-1'
    });
    eq(r.status, 400, 'deals-new: selling price above original rejected');
    eq((await db.prepare('SELECT COUNT(*) c FROM products WHERE name = ?').get('Bad Special Only Product')).c, 0, 'deals-new: rejected create rolls back product');
    r = await admin.post('/api/admin/deals', {
      mode: 'new', name: 'Missing Price Special Only', categoryName: 'Deal Only Smoke Category',
      price: '20.00', initialKeys: 'MISS-KEY-1'
    });
    eq(r.status, 400, 'deals-new: missing Special Deals price rejected');
    r = await admin.post('/api/admin/deals', {
      mode: 'new', name: 'Special Only Smoke Product', categoryName: 'Deal Only Smoke Category',
      price: '80.00', dealPrice: '49.99', discountBadge: '', emoji: '🎁',
      shortDesc: 'Special-only short description', fullDesc: 'Special-only full description',
      format: 'ACCOUNT', warranty: '90 Days', region: 'Global', delivery: 'Instant',
      isInstant: true, isPinned: false, isFeatured: true, active: true, sortOrder: -3,
      initialKeys: 'ONLY-KEY-0001\nONLY-KEY-0002'
    });
    eq(r.status, 201, 'deals-new: create Special Deals-only product → 201');
    const specialOnlyDeal = r.data.deal;
    const specialOnlyProductId = r.data.product_id;
    eq(r.data.keys_added, 2, 'deals-new: initial keys counted');
    eq(specialOnlyDeal.product_id, specialOnlyProductId, 'deals-new: deal linked to newly created product');
    eq(specialOnlyDeal.is_special_only, true, 'deals-new: admin deal reports is_special_only');
    eq(specialOnlyDeal.original_price_cents, 8000, 'deals-new: original/reference price stored 8000');
    eq(specialOnlyDeal.deal_price_cents, 4999, 'deals-new: Special Deals selling price stored 4999');
    eq(specialOnlyDeal.discount_badge, '38% OFF', 'deals-new: discount badge auto-calculated');
    eq(specialOnlyDeal.is_featured, true, 'deals-new: featured status stored');
    eq(specialOnlyDeal.sort_order, -3, 'deals-new: display order stored');
    eq(specialOnlyDeal.active, true, 'deals-new: active status stored');
    const specialOnlyRow = await db.prepare('SELECT * FROM products WHERE id = ?').get(specialOnlyProductId);
    ok(!!specialOnlyRow, 'deals-new: product row created');
    eq(specialOnlyRow.is_special_only, 1, 'deals-new: product flagged is_special_only');
    eq(specialOnlyRow.is_active, 1, 'deals-new: active special product is active');
    eq(specialOnlyRow.discount_percent, 0, 'deals-new: marketplace discount column untouched (deal controls price)');
    eq(specialOnlyRow.price_cents, 8000, 'deals-new: product price holds reference price');
    eq((await db.prepare("SELECT COUNT(*) c FROM product_keys WHERE product_id = ? AND status = 'UNSOLD'").get(specialOnlyProductId)).c, 2, 'deals-new: keys stored in inventory');

    // --- admin listing + existing-product selector excludes special-only orphans ---
    r = await admin.get('/api/admin/products/' + specialOnlyProductId);
    eq(r.status, 200, 'deals-new: special-only product visible to admin products');
    eq(r.data.product.is_special_only, true, 'deals-new: admin product flags special-only');
    eq(r.data.product.stock, 2, 'deals-new: admin product stock 2');
    r = await admin.get('/api/admin/deals');
    ok(!(r.data.available_products || []).some((p) => p.id === specialOnlyProductId), 'deals-new: special-only product not offered as existing Marketplace product');
    ok((r.data.deals || []).some((d) => d.id === specialOnlyDeal.id && d.is_special_only === true), 'deals-new: special-only deal listed in admin');

    // --- Marketplace exclusion + Special Deals listing shape ---
    r = await anon.get('/api/public/products?search=Special%20Only%20Smoke');
    eq(r.data.products.length, 0, 'deals-new: special-only product excluded from Marketplace listing');
    r = await anon.get('/api/public/categories');
    ok(!(r.data.categories || []).some((c) => c.name === 'Deal Only Smoke Category'), 'deals-new: special-only-only category hidden from Marketplace');
    r = await anon.get('/api/public/products/special-only-smoke-product');
    eq(r.status, 200, 'deals-new: special-only product details accessible');
    eq(r.data.product.is_special_only, true, 'deals-new: detail flags special-only');
    ok(!!r.data.product.special_deal && r.data.product.special_deal.id === specialOnlyDeal.id, 'deals-new: detail links active special deal');
    eq(r.data.product.special_deal.deal_price_cents, 4999, 'deals-new: detail exposes deal price');
    r = await anon.get('/api/public/deals');
    const pubSpecial = r.data.products.find((p) => p.product_id === specialOnlyProductId);
    ok(!!pubSpecial, 'deals-new: special-only product appears on public Special Deals');
    eq(pubSpecial.deal_id, specialOnlyDeal.id, 'deals-new: public deal id selector present');
    eq(pubSpecial.is_special_only, true, 'deals-new: public deal flags special-only');
    eq(pubSpecial.name, 'Special Only Smoke Product', 'deals-new: public title present');
    eq(pubSpecial.description, 'Special-only short description', 'deals-new: public description present');
    eq(pubSpecial.category, 'Deal Only Smoke Category', 'deals-new: public category present');
    eq(pubSpecial.original_price_cents, 8000, 'deals-new: public reference price present');
    eq(pubSpecial.deal_price_cents, 4999, 'deals-new: public selling price present');
    eq(pubSpecial.final_cents, 4999, 'deals-new: public final price equals deal price');
    eq(pubSpecial.discount_percent, 38, 'deals-new: public discount percent computed');
    eq(pubSpecial.discount_badge, '38% OFF', 'deals-new: public badge present');
    eq(pubSpecial.stock, 2, 'deals-new: public stock present');
    eq(pubSpecial.warranty, '90 Days', 'deals-new: public warranty present');
    eq(pubSpecial.format, 'ACCOUNT', 'deals-new: public product type present');
    eq(pubSpecial.path, '/deal-only-smoke-category/special-only-smoke-product', 'deals-new: details path present');
    ok(pubSpecial.emoji === '🎁' || typeof pubSpecial.image_url === 'string', 'deals-new: public image/icon present');
    ok(r.data.products[0].product_id === specialOnlyProductId, 'deals-new: featured/sorted special-only deal appears first');
    ok(!JSON.stringify(pubSpecial).includes('ONLY-KEY'), 'deals-new: public deal never leaks key values');

    // --- checkout + key delivery + warranty via existing systems ---
    r = await admin.get('/api/admin/users?search=demo@accspoint.io');
    const specialBuyer = (r.data.users || []).find((u) => u.email === 'demo@accspoint.io');
    r = await admin.put('/api/admin/users/' + specialBuyer.id, { balance: '100.00' });
    eq(r.status, 200, 'deals-new: top up buyer wallet → 200');
    r = await demo.get('/api/user/checkout/special-only-smoke-product?qty=1');
    eq(r.status, 200, 'deals-new: quote without deal selector succeeds');
    eq(r.data.unit_cents, 4999, 'deals-new: quote uses active Special Deals price automatically');
    eq(r.data.deal.id, specialOnlyDeal.id, 'deals-new: quote returns special deal info');
    eq(r.data.deal_unavailable, false, 'deals-new: quote not marked unavailable');
    r = await demo.post('/api/user/checkout', {
      slug: 'special-only-smoke-product', qty: 1, dealId: specialOnlyDeal.id,
      price: '0.01', unitPrice: '1', total_cents: 1
    });
    eq(r.status, 201, 'deals-new: checkout succeeds through existing checkout');
    const specialOrder = r.data.order;
    eq(specialOrder.unit_price_cents, 4999, 'deals-new: order charges Special Deals price despite client prices');
    eq(specialOrder.subtotal_cents, 4999, 'deals-new: order subtotal from deal price');
    eq(specialOrder.total_cents, 4999, 'deals-new: order total from deal price');
    eq(specialOrder.balance_before_cents, 10000, 'deals-new: wallet balance before 10000');
    eq(specialOrder.balance_after_cents, 5001, 'deals-new: wallet balance after 5001');
    eq(specialOrder.keys.length, 1, 'deals-new: 1 key delivered');
    ok(/^ONLY-KEY-/.test(specialOrder.keys[0].key_value), 'deals-new: real key from special-only inventory delivered');
    ok(!!(await db.prepare('SELECT warranty_until FROM orders WHERE id = ?').get(specialOrder.id)).warranty_until, 'deals-new: warranty expiry persisted on order');
    ok(!!specialOrder.warranty_info, 'deals-new: serialized order carries resolved warranty info');
    r = await admin.get('/api/admin/products/' + specialOnlyProductId + '/keys');
    eq(r.data.counts.SOLD, 1, 'deals-new: sold key marked SOLD');
    eq(r.data.counts.UNSOLD, 1, 'deals-new: unsold key remains in inventory');
    r = await demo.get('/api/user/orders/' + specialOrder.id);
    eq(r.status, 200, 'deals-new: buyer can access order details');
    eq(r.data.order.unit_price_cents, 4999, 'deals-new: order detail keeps purchased deal price');

    // --- edit + visibility toggle on deal-only product ---
    r = await admin.put('/api/admin/deals/' + specialOnlyDeal.id, {
      dealPrice: '39.99', discountBadge: 'SPECIAL OFFER', isFeatured: false, sortOrder: 5, active: false
    });
    eq(r.status, 200, 'deals-new: update special-only deal → 200');
    eq(r.data.deal.deal_price_cents, 3999, 'deals-new: special-only deal price updated');
    eq(r.data.deal.discount_badge, 'SPECIAL OFFER', 'deals-new: custom badge updated');
    eq(r.data.deal.active, false, 'deals-new: special-only deal deactivated');
    eq(r.data.deal.is_special_only, true, 'deals-new: update preserves is_special_only');
    eq((await db.prepare('SELECT is_active FROM products WHERE id = ?').get(specialOnlyProductId)).is_active, 0, 'deals-new: deactivating deal hides special-only product');
    r = await anon.get('/api/public/deals');
    ok(!r.data.products.some((p) => p.product_id === specialOnlyProductId), 'deals-new: inactive special-only product hidden from public deals');
    r = await anon.get('/api/public/products/special-only-smoke-product');
    eq(r.status, 404, 'deals-new: inactive special-only product detail unavailable');
    r = await demo.get('/api/user/checkout/special-only-smoke-product?qty=1');
    eq(r.status, 404, 'deals-new: inactive special-only product checkout quote unavailable');
    r = await admin.put('/api/admin/deals/' + specialOnlyDeal.id, { active: true });
    eq(r.status, 200, 'deals-new: reactivate special-only deal → 200');
    eq(r.data.deal.deal_price_cents, 3999, 'deals-new: reactivate preserves new price');
    eq(r.data.deal.discount_badge, 'SPECIAL OFFER', 'deals-new: reactivate preserves custom badge');
    eq((await db.prepare('SELECT is_active FROM products WHERE id = ?').get(specialOnlyProductId)).is_active, 1, 'deals-new: reactivating deal restores product visibility');
    r = await anon.get('/api/public/deals');
    const pubSpecial2 = r.data.products.find((p) => p.product_id === specialOnlyProductId);
    ok(!!pubSpecial2 && pubSpecial2.deal_price_cents === 3999 && pubSpecial2.discount_badge === 'SPECIAL OFFER', 'deals-new: reactivated special-only deal shows updated price/badge');
    eq(pubSpecial2.stock, 1, 'deals-new: public stock reflects sold key');
    r = await demo.get('/api/user/checkout/special-only-smoke-product?qty=1');
    eq(r.status, 200, 'deals-new: reactivated special-only quote → 200');
    eq(r.data.unit_cents, 3999, 'deals-new: quote uses updated special-only price');

    // --- delete special-only product with order history: hide, preserve history ---
    r = await admin.del('/api/admin/deals/' + specialOnlyDeal.id);
    eq(r.status, 200, 'deals-new: delete special-only deal with history → 200');
    eq(r.data.product_deleted, false, 'deals-new: product with history not deleted');
    eq(r.data.hidden_for_history, true, 'deals-new: product with history hidden instead');
    eq((await db.prepare('SELECT is_active FROM products WHERE id = ?').get(specialOnlyProductId)).is_active, 0, 'deals-new: history product deactivated');
    r = await demo.get('/api/user/orders/' + specialOrder.id);
    eq(r.status, 200, 'deals-new: past order survives special-only deal delete');
    eq(r.data.order.unit_price_cents, 4999, 'deals-new: past order price preserved');
    r = await anon.get('/api/public/deals');
    ok(!r.data.products.some((p) => p.product_id === specialOnlyProductId), 'deals-new: deleted special-only deal hidden');

    // --- delete special-only product without orders: full cleanup ---
    r = await admin.post('/api/admin/deals', {
      mode: 'new', name: 'Special Only Delete Me', categoryName: 'Deal Only Smoke Category',
      price: '15.00', dealPrice: '9.99', emoji: '🧹', shortDesc: 'Will be deleted',
      format: 'KEY', warranty: '30 Days', active: true, initialKeys: 'DEL-KEY-1'
    });
    eq(r.status, 201, 'deals-new: create second special-only product → 201');
    const delOnlyPid = r.data.product_id, delOnlyDeal = r.data.deal;
    r = await admin.del('/api/admin/deals/' + delOnlyDeal.id);
    eq(r.status, 200, 'deals-new: delete unused special-only product → 200');
    eq(r.data.product_deleted, true, 'deals-new: unused special-only product deleted');
    eq((await db.prepare('SELECT COUNT(*) c FROM products WHERE id = ?').get(delOnlyPid)).c, 0, 'deals-new: product row removed');
    eq((await db.prepare('SELECT COUNT(*) c FROM special_deals WHERE id = ?').get(delOnlyDeal.id)).c, 0, 'deals-new: deal row removed');
    eq((await db.prepare('SELECT COUNT(*) c FROM product_keys WHERE product_id = ?').get(delOnlyPid)).c, 0, 'deals-new: unsold keys removed with product');
    r = await admin.del('/api/admin/deals/' + delOnlyDeal.id);
    eq(r.status, 404, 'deals-new: deleting removed special-only deal → 404');

    r = await admin.get('/api/admin/audit?action=DEAL_CREATE');
    ok((r.data.logs || []).length >= 1, 'deals: DEAL_CREATE audited');
    r = await admin.get('/api/admin/audit?action=DEAL_UPDATE');
    ok((r.data.logs || []).length >= 1, 'deals: DEAL_UPDATE audited');
    r = await admin.get('/api/admin/audit?action=DEAL_DELETE');
    ok((r.data.logs || []).length >= 1, 'deals: DEAL_DELETE audited');

  } catch (err) {
    console.error('\nUnexpected test crash:', err && err.stack || err);
    failures.push('UNEXPECTED: ' + (err && err.message || err));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    try { await db.close(); } catch (_) {}
    for (const f of (S.uploadedFiles || [])) { try { fs.unlinkSync(path.join(__dirname, '..', 'uploads', f)); } catch (_) {} }
  }

  console.log('\n==================================================');
  console.log('Passed: ' + pass + '   Failed: ' + failures.length);
  if (failures.length) {
    console.log('\nFailures:');
    failures.forEach((f, i) => console.log('  ' + (i + 1) + '. ' + f));
    process.exitCode = 1;
  } else {
    console.log('All smoke tests passed.');
  }
}

main().catch((err) => {
  console.error('Smoke test failed to start:', err && err.stack || err);
  process.exitCode = 1;
});

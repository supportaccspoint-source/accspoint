// Database connection, schema bootstrap and seed entry point.
//   node db/init.js            create schema and seed when the database is empty
//   node db/init.js --reset    drop everything, recreate the schema and reseed demo data
'use strict';
require('dotenv').config({ quiet: true });
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const SCHEMA = require('./schema');
const { seedDatabase } = require('./seed');

const DB_PATH = process.env.ACCS_DB_PATH ? path.resolve(process.env.ACCS_DB_PATH) : path.join(__dirname, '..', 'accspoint.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

function tableExists(name) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?").get(name);
}

function createSchema() {
  const hadSpecialDeals = tableExists('special_deals');
  db.exec(SCHEMA);
  ensureProductColumns();
  if (!hadSpecialDeals) backfillSpecialDeals();
}

// Additive migration for databases created before admin-managed Special Deals existed:
// promote existing discounted listings once so the storefront keeps its current deals.
function backfillSpecialDeals() {
  if (!tableExists('products') || !tableExists('special_deals')) return;
  const products = db.prepare('SELECT id, price_cents, discount_percent, is_featured, sort_order FROM products WHERE discount_percent > 0 ORDER BY sort_order ASC, id ASC').all();
  if (!products.length) return;
  const now = new Date().toISOString();
  const insert = db.prepare('INSERT OR IGNORE INTO special_deals (product_id, title, description, deal_price_cents, discount_badge, is_featured, sort_order, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const run = db.transaction(() => {
    products.forEach((p, i) => {
      const dealPrice = Math.round(p.price_cents * (100 - p.discount_percent) / 100);
      insert.run(p.id, '', '', dealPrice, '', p.is_featured ? 1 : 0, i, 1, now, now);
    });
  });
  run();
}

// Additive migration for databases created before per-product warranty settings existed.
function ensureProductColumns() {
  if (!tableExists('products')) return;
  const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
  const additions = [
    ['warranty_custom_enabled', 'INTEGER NOT NULL DEFAULT 0'],
    ['warranty_heading', "TEXT NOT NULL DEFAULT ''"],
    ['warranty_message', "TEXT NOT NULL DEFAULT ''"],
    ['warranty_instructions', "TEXT NOT NULL DEFAULT ''"],
    ['warranty_key_security', "TEXT NOT NULL DEFAULT ''"],
    ['warranty_replacement', "TEXT NOT NULL DEFAULT ''"],
    ['is_special_only', 'INTEGER NOT NULL DEFAULT 0']
  ];
  for (const [name, ddl] of additions) {
    if (!cols.includes(name)) db.exec('ALTER TABLE products ADD COLUMN ' + name + ' ' + ddl);
  }
}

// One-time navigation cleanup for databases created while the Special Deals page hosted auctions:
// drop the retired Auctions footer link from stored admin footer settings.
function removeLegacyAuctionFooterLink() {
  if (!tableExists('settings')) return;
  const row = db.prepare("SELECT value FROM settings WHERE key = 'footer_columns'").get();
  if (!row || !row.value) return;
  try {
    const cols = JSON.parse(row.value);
    if (!Array.isArray(cols)) return;
    let changed = false;
    const next = cols.map((col) => {
      if (!col || !Array.isArray(col.links)) return col;
      const links = col.links.filter((link) => {
        if (!link || typeof link !== 'object') return true;
        const url = typeof link.url === 'string' ? link.url.trim().toLowerCase() : '';
        const label = typeof link.label === 'string' ? link.label.trim().toLowerCase() : '';
        const legacy = url === '/deals#auctions' || (label === 'auctions' && (url === '/auctions' || url === '/deals'));
        if (legacy) changed = true;
        return !legacy;
      });
      return { ...col, links };
    });
    if (changed) db.prepare("UPDATE settings SET value = ? WHERE key = 'footer_columns'").run(JSON.stringify(next));
  } catch (_) { /* leave malformed admin settings untouched for validation */ }
}

function isEmpty() {
  return !tableExists('users') || db.prepare('SELECT COUNT(*) AS c FROM users').get().c === 0;
}

function initDb({ force = false, verbose = false } = {}) {
  if (force) {
    db.pragma('foreign_keys = OFF');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    const drop = db.transaction(() => {
      for (const t of tables) db.exec('DROP TABLE IF EXISTS "' + t.name.replace(/"/g, '""') + '"');
    });
    drop();
    db.pragma('foreign_keys = ON');
  }
  createSchema();
  // Storefront pages live in their own table; make sure the four system pages exist.
  try { require('../lib/pages').ensureDefaultPages(db, () => new Date().toISOString()); } catch (e) { console.error('Page seed skipped:', e.message); }
  // Make sure .env has a stable SESSION_SECRET; if absent, generate one into .env (never a hard-coded production secret).
  ensureSessionSecret();
  if (isEmpty()) {
    seedDatabase(db);
    if (verbose) console.log('Seeded demo data into ' + DB_PATH);
  }
  removeLegacyAuctionFooterLink();
  return db;
}

function ensureSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) return;
  const envPath = path.join(__dirname, '..', '.env');
  let existing = '';
  try { existing = fs.readFileSync(envPath, 'utf8'); } catch (_) {}
  const m = /^SESSION_SECRET=(.+)$/m.exec(existing);
  if (m && m[1].trim().length >= 16) { process.env.SESSION_SECRET = m[1].trim(); return; }
  const secret = crypto.randomBytes(32).toString('hex');
  // Reuse or create the .env file, preserving any other keys.
  let next = existing;
  if (!next) next = '# Generated by AccsPoint. Edit as needed.\nPORT=3000\nNODE_ENV=development\n';
  if (/^SESSION_SECRET=/m.test(next)) next = next.replace(/^SESSION_SECRET=.*$/m, 'SESSION_SECRET=' + secret);
  else next += (next.endsWith('\n') ? '' : '\n') + 'SESSION_SECRET=' + secret + '\n';
  try { fs.writeFileSync(envPath, next); } catch (_) {}
  process.env.SESSION_SECRET = secret;
}

function closeDb() {
  try { db.close(); } catch (_) {}
}

module.exports = { db, DB_PATH, initDb, seedDatabase, closeDb };

if (require.main === module) {
  const force = process.argv.includes('--reset');
  initDb({ force, verbose: true });
  const counts = {
    users: db.prepare('SELECT COUNT(*) c FROM users').get().c,
    products: db.prepare('SELECT COUNT(*) c FROM products').get().c,
    keys: db.prepare('SELECT COUNT(*) c FROM product_keys').get().c,
    orders: db.prepare('SELECT COUNT(*) c FROM orders').get().c
  };
  console.log('Database ready:', DB_PATH, counts);
  closeDb();
}

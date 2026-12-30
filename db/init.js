// Database connection, schema bootstrap and seed entry point (PostgreSQL / Neon).
//   node db/init.js            create schema and seed when the database is empty
//   node db/init.js --reset    ONLY allowed with ACCS_ALLOW_RESET=1 and a non-public ACCS_PG_SCHEMA
'use strict';
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db, schema: PG_SCHEMA } = require('./pg');
const SCHEMA_SQL = require('./schema');
const { seedDatabase } = require('./seed');

// Additive migration for databases created before per-product warranty settings existed.
const PRODUCT_COLUMNS = [
  ['warranty_custom_enabled', 'integer NOT NULL DEFAULT 0'],
  ['warranty_heading', "text NOT NULL DEFAULT ''"],
  ['warranty_message', "text NOT NULL DEFAULT ''"],
  ['warranty_instructions', "text NOT NULL DEFAULT ''"],
  ['warranty_key_security', "text NOT NULL DEFAULT ''"],
  ['warranty_replacement', "text NOT NULL DEFAULT ''"],
  ['is_special_only', 'integer NOT NULL DEFAULT 0']
];

async function tableExists(name) {
  const row = await db.prepare(
    "SELECT 1 AS x FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ?"
  ).get(name);
  return !!row;
}

async function createSchema() {
  const hadSpecialDeals = await tableExists('special_deals');
  await db.exec(SCHEMA_SQL);
  await ensureProductColumns();
  if (!hadSpecialDeals) await backfillSpecialDeals();
}

// Promote existing discounted listings once so the special deals section keeps its content.
async function backfillSpecialDeals() {
  if (!(await tableExists('products')) || !(await tableExists('special_deals'))) return;
  const products = await db.prepare('SELECT id, price_cents, discount_percent, is_featured, sort_order FROM products WHERE discount_percent > 0 ORDER BY sort_order ASC, id ASC').all();
  if (!products.length) return;
  const now = new Date().toISOString();
  const insert = db.prepare('INSERT INTO special_deals (product_id, title, description, deal_price_cents, discount_badge, is_featured, sort_order, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT (product_id) DO NOTHING');
  await db.transaction(async () => {
    let i = 0;
    for (const p of products) {
      const dealPrice = Math.round(p.price_cents * (100 - p.discount_percent) / 100);
      await insert.run(p.id, '', '', dealPrice, '', p.is_featured ? 1 : 0, i++, 1, now, now);
    }
  })();
}

async function ensureProductColumns() {
  if (!(await tableExists('products'))) return;
  for (const [name, ddl] of PRODUCT_COLUMNS) {
    await db.exec('ALTER TABLE products ADD COLUMN IF NOT EXISTS ' + name + ' ' + ddl);
  }
}

// One-time navigation cleanup for databases created while the Special Deals page hosted auctions:
// drop the retired Auctions footer link from stored admin footer settings.
async function removeLegacyAuctionFooterLink() {
  if (!(await tableExists('settings'))) return;
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'footer_columns'").get();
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
    if (changed) await db.prepare("UPDATE settings SET value = ? WHERE key = 'footer_columns'").run(JSON.stringify(next));
  } catch (_) { /* leave malformed admin settings untouched for validation */ }
}

async function isEmpty() {
  if (!(await tableExists('users'))) return true;
  const row = await db.prepare('SELECT COUNT(*) AS c FROM users').get();
  return !row || Number(row.c) === 0;
}

// Destructive helper for local development and the test schema only.
// It refuses to run against the public schema of the production database.
async function resetSchema() {
  const allow = process.env.ACCS_ALLOW_RESET === '1';
  const safeSchema = PG_SCHEMA && PG_SCHEMA !== 'public' && /_test$|_dev$/.test(PG_SCHEMA);
  if (!allow || !safeSchema) {
    throw new Error('Refusing to reset the database. Set ACCS_ALLOW_RESET=1 and ACCS_PG_SCHEMA to a *_test or *_dev schema to use --reset.');
  }
  await db.exec('DROP SCHEMA IF EXISTS "' + PG_SCHEMA + '" CASCADE');
  await db.exec('CREATE SCHEMA "' + PG_SCHEMA + '"');
}

async function initDb({ force = false, verbose = false } = {}) {
  if (force) await resetSchema();
  await createSchema();
  // Storefront pages live in their own table; make sure the four system pages exist.
  try {
    const { ensureDefaultPages } = require('../lib/pages');
    await ensureDefaultPages(db, () => new Date().toISOString());
  } catch (e) {
    console.error('Page seed skipped:', e.message);
  }
  // Make sure .env has a stable SESSION_SECRET; if absent, generate one into .env (never a hard-coded production secret).
  ensureSessionSecret();
  if (await isEmpty()) {
    await seedDatabase(db);
    if (verbose) console.log('Seeded demo data into PostgreSQL (' + PG_SCHEMA + ' schema)');
  }
  await removeLegacyAuctionFooterLink();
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
  let next = existing;
  if (!next) next = '# Generated by AccsPoint. Edit as needed.\nPORT=3000\nNODE_ENV=development\n';
  if (/^SESSION_SECRET=/m.test(next)) next = next.replace(/^SESSION_SECRET=.*$/m, 'SESSION_SECRET=' + secret);
  else next += (next.endsWith('\n') ? '' : '\n') + 'SESSION_SECRET=' + secret + '\n';
  try { fs.writeFileSync(envPath, next); } catch (_) {}
  process.env.SESSION_SECRET = secret;
}

async function closeDb() {
  await db.close();
}

// Serverless entry point (Vercel / Netlify): every cold start shares this promise. An already
// provisioned database costs a single catalog lookup; a fresh one gets the full schema + seed.
let readyPromise = null;
function ensureDbReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      if (await tableExists('users')) return db;
      await initDb({ verbose: true });
      return db;
    })().catch((err) => { readyPromise = null; throw err; });
  }
  return readyPromise;
}

module.exports = { db, PG_SCHEMA, initDb, ensureDbReady, seedDatabase, closeDb, resetSchema, tableExists };

if (require.main === module) {
  (async () => {
    const force = process.argv.includes('--reset');
    await initDb({ force, verbose: true });
    const counts = {
      users: (await db.prepare('SELECT COUNT(*) c FROM users').get()).c,
      products: (await db.prepare('SELECT COUNT(*) c FROM products').get()).c,
      keys: (await db.prepare('SELECT COUNT(*) c FROM product_keys').get()).c,
      orders: (await db.prepare('SELECT COUNT(*) c FROM orders').get()).c
    };
    console.log('Database ready: PostgreSQL schema ' + PG_SCHEMA, counts);
    await closeDb();
  })().catch((err) => { console.error(err); process.exit(1); });
}

#!/usr/bin/env node
/*
 * AccsPoint: copy every row from the legacy SQLite database into PostgreSQL (Neon).
 *
 * Safety rules built into this script:
 *   - The SQLite file is opened READ ONLY and is copied to backups/ before anything runs.
 *   - Only INSERT ... ON CONFLICT DO NOTHING statements are sent to PostgreSQL.
 *     There is no DROP, TRUNCATE, DELETE or UPDATE of application data anywhere.
 *   - The schema is created with CREATE TABLE IF NOT EXISTS, so existing tables and rows stay.
 *   - Running the script again inserts nothing twice (primary keys and unique indexes win).
 *   - After importing, identity sequences are moved past the highest imported id.
 *   - Counts, keys and foreign keys are compared and reported; a mismatch exits with code 1.
 *
 * Usage:
 *   node scripts/migrate-sqlite-to-pg.js                 migrate, then verify
 *   node scripts/migrate-sqlite-to-pg.js --dry-run       read + report only, no writes
 *   node scripts/migrate-sqlite-to-pg.js --verify-only   compare counts only
 *   node scripts/migrate-sqlite-to-pg.js --source=custom.db --schema=public
 */
'use strict';
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes('--' + name);
const argValue = (name, fallback) => {
  const hit = args.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const SOURCE = path.resolve(argValue('source', process.env.ACCS_SQLITE_PATH || 'accspoint.db'));
const SCHEMA = argValue('schema', process.env.ACCS_PG_SCHEMA || 'public');
const DRY_RUN = hasFlag('dry-run');
const VERIFY_ONLY = hasFlag('verify-only');
const CHUNK = Math.max(1, parseInt(argValue('chunk', '200'), 10) || 200);

if (!/^[a-z_][a-z0-9_]*$/i.test(SCHEMA)) {
  console.error('Invalid schema name: ' + SCHEMA);
  process.exit(1);
}
// db/pg.js reads ACCS_PG_SCHEMA when it loads, so set it before the require below.
process.env.ACCS_PG_SCHEMA = SCHEMA;

let Database;
try {
  Database = require('better-sqlite3');
} catch (err) {
  console.error('The SQLite migration needs the optional "better-sqlite3" package. Install it with: npm install --no-save better-sqlite3');
  process.exit(1);
}
const { db } = require('../db/pg');
const SCHEMA_SQL = require('../db/schema');

// Parents before children so foreign keys always find their rows.
const TABLES = [
  'users',
  'categories',
  'coupons',
  'crypto_wallets',
  'settings',
  'sessions',
  'subcategories',
  'products',
  'orders',
  'product_keys',
  'special_deals',
  'order_keys',
  'coupon_redemptions',
  'deposits',
  'tickets',
  'ticket_messages',
  'notifications',
  'blog_posts',
  'auctions',
  'bids',
  'notices',
  'audit_logs',
  'chat_threads',
  'chat_messages',
  'chat_reads',
  'pages',
  'password_reset_tokens'
];

function openSqlite() {
  if (!fs.existsSync(SOURCE)) {
    throw new Error('SQLite source not found: ' + SOURCE);
  }
  const source = new Database(SOURCE, { readonly: true, fileMustExist: true });
  // Never write to the source, and do not create -wal/-shm files next to it.
  source.pragma('query_only = ON');
  return source;
}

function backupSource() {
  if (hasFlag('no-backup') || DRY_RUN) return null;
  const dir = path.join(__dirname, '..', 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(dir, 'accspoint-sqlite-' + stamp + '.db');
  fs.copyFileSync(SOURCE, target);
  return target;
}

function sqliteTables(source) {
  return source.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
}

function pgColumns(table) {
  return db.prepare(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? ORDER BY ordinal_position"
  ).all(table).then((rows) => rows.map((r) => r.column_name));
}

async function countRows(table) {
  return (await db.prepare('SELECT COUNT(*) c FROM "' + table + '"').get()).c;
}

async function migrateTable(source, table, available) {
  const cols = available.filter((c) => c !== undefined);
  if (!cols.length) return { inserted: 0, read: 0, skipped: true };
  const rows = source.prepare('SELECT * FROM "' + table + '"').all();
  let inserted = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const slice = rows.slice(i, i + CHUNK);
    const values = [];
    const groups = [];
    slice.forEach((row) => {
      // The db layer turns each ? into $n, so the script stays driver-neutral.
      const placeholders = cols.map(() => '?');
      groups.push('(' + placeholders.join(',') + ')');
      cols.forEach((col) => {
        const v = row[col];
        values.push(v === undefined ? null : v);
      });
    });
    const sql = 'INSERT INTO "' + table + '" (' + cols.map((c) => '"' + c + '"').join(',') + ') VALUES ' +
      groups.join(',') + ' ON CONFLICT DO NOTHING';
    const res = await db.prepare(sql).run(...values);
    inserted += res.changes;
  }
  return { inserted, read: rows.length, skipped: false };
}

async function resetSequences() {
  const done = [];
  for (const table of TABLES) {
    const cols = await pgColumns(table);
    if (!cols.includes('id')) continue;
    const row = await db.prepare(
      "SELECT (SELECT COUNT(*) FROM \"" + table + "\") AS n, COALESCE((SELECT MAX(id) FROM \"" + table + "\"), 0) AS max_id"
    ).get();
    if (!row.n) continue;
    const seq = await db.prepare('SELECT pg_get_serial_sequence(?, ?) AS s').get('"' + table + '"', 'id');
    if (!seq || !seq.s) continue;
    await db.prepare('SELECT setval(?, ?, true) AS v').get(seq.s, row.max_id);
    done.push(table + '→' + row.max_id);
  }
  return done;
}

async function verify(source) {
  const problems = [];
  const report = [];
  for (const table of TABLES) {
    let sqliteCount = 0;
    try {
      sqliteCount = source.prepare('SELECT COUNT(*) c FROM "' + table + '"').get().c;
    } catch (_) {
      continue; // table does not exist in the old file
    }
    const pgCount = await countRows(table);
    report.push({ table, sqlite: sqliteCount, postgres: pgCount });
    if (pgCount < sqliteCount) problems.push(table + ': PostgreSQL has ' + pgCount + ' rows, SQLite has ' + sqliteCount);
  }
  // Every SQLite primary key must exist in PostgreSQL.
  for (const table of TABLES) {
    let rows = [];
    try {
      rows = source.prepare('SELECT id FROM "' + table + '"').all();
    } catch (_) {
      continue;
    }
    if (!rows.length) continue;
    const ids = rows.map((r) => r.id);
    for (let i = 0; i < ids.length; i += 500) {
      const slice = ids.slice(i, i + 500);
      const found = await db.prepare('SELECT COUNT(*) c FROM "' + table + '" WHERE id IN (' + slice.map(() => '?').join(',') + ')').get(...slice);
      if (found.c !== slice.length) problems.push(table + ': ' + (slice.length - found.c) + ' id(s) missing in PostgreSQL');
    }
  }
  // Relationship checks.
  const orphans = await db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE c.id IS NULL) AS products_without_category,
      (SELECT COUNT(*) FROM product_keys k LEFT JOIN products p ON p.id = k.product_id WHERE p.id IS NULL) AS keys_without_product,
      (SELECT COUNT(*) FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE u.id IS NULL) AS orders_without_user,
      (SELECT COUNT(*) FROM order_keys ok LEFT JOIN orders o ON o.id = ok.order_id WHERE o.id IS NULL) AS order_keys_without_order,
      (SELECT COUNT(*) FROM special_deals d LEFT JOIN products p ON p.id = d.product_id WHERE p.id IS NULL) AS deals_without_product,
      (SELECT COUNT(*) FROM deposits d LEFT JOIN users u ON u.id = d.user_id WHERE u.id IS NULL) AS deposits_without_user,
      (SELECT COUNT(*) FROM bids b LEFT JOIN auctions a ON a.id = b.auction_id WHERE a.id IS NULL) AS bids_without_auction,
      (SELECT COUNT(*) FROM ticket_messages m LEFT JOIN tickets t ON t.id = m.ticket_id WHERE t.id IS NULL) AS messages_without_ticket
  `).get();
  for (const [key, value] of Object.entries(orphans)) {
    if (value > 0) problems.push(key + ': ' + value);
  }
  const dupEmails = await db.prepare('SELECT COUNT(*) c FROM (SELECT LOWER(email) e FROM users GROUP BY LOWER(email) HAVING COUNT(*) > 1) x').get();
  if (dupEmails.c > 0) problems.push('duplicate email addresses (case-insensitive): ' + dupEmails.c);

  const users = await db.prepare('SELECT COUNT(*) c FROM users').get();
  const admins = await db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'SUPER_ADMIN'").get();
  const hashes = await db.prepare("SELECT COUNT(*) c FROM users WHERE password_hash IS NOT NULL AND password_hash <> ''").get();
  const keysUnsold = await db.prepare("SELECT COUNT(*) c FROM product_keys WHERE status = 'UNSOLD'").get();
  const walletTotal = await db.prepare('SELECT COALESCE(SUM(balance_cents),0) s FROM users').get();

  return { problems, report, summary: { users: users.c, admins: admins.c, password_hashes: hashes.c, unsold_keys: keysUnsold.c, wallet_balance_cents: walletTotal.s }, orphans };
}

function printReport(result) {
  console.log('\nTable                SQLite   PostgreSQL');
  console.log('-------------------  ------   ----------');
  for (const r of result.report) {
    const flag = r.postgres < r.sqlite ? '  <-- MISSING' : '';
    console.log(r.table.padEnd(20) + String(r.sqlite).padStart(7) + String(r.postgres).padStart(12) + flag);
  }
  const s = result.summary;
  console.log('\nUsers: ' + s.users + ' (admins ' + s.admins + ', password hashes ' + s.password_hashes + ')');
  console.log('Unsold product keys: ' + s.unsold_keys);
  console.log('Wallet balance total: $' + (s.wallet_balance_cents / 100).toFixed(2));
}

(async () => {
  console.log('AccsPoint SQLite → PostgreSQL migration');
  console.log('  source : ' + SOURCE);
  console.log('  target : PostgreSQL schema ' + SCHEMA + (DRY_RUN ? ' (dry run)' : ''));
  const source = openSqlite();
  const known = new Set(sqliteTables(source));
  const backup = backupSource();
  if (backup) console.log('  backup : ' + backup);

  if (!VERIFY_ONLY) {
    if (DRY_RUN) {
      console.log('\nDry run: schema and data are not changed.');
      console.log('\nRows that would be copied, in dependency order:');
    } else {
      await db.exec(SCHEMA_SQL); // CREATE TABLE IF NOT EXISTS only
      console.log('\nSchema ensured (existing tables and rows untouched).');
      console.log('\nImporting rows in dependency order:');
    }
    for (const table of TABLES) {
      if (!known.has(table)) { console.log('  ' + table.padEnd(22) + 'not in source, skipped'); continue; }
      const pgCols = await pgColumns(table);
      const sqliteCols = source.prepare('PRAGMA table_info("' + table + '")').all().map((c) => c.name);
      const cols = sqliteCols.filter((c) => pgCols.includes(c));
      if (!cols.length) { console.log('  ' + table.padEnd(22) + 'no shared columns, skipped'); continue; }
      if (DRY_RUN) {
        const n = source.prepare('SELECT COUNT(*) c FROM "' + table + '"').get().c;
        console.log('  ' + table.padEnd(22) + 'would copy ' + n + ' row(s)');
        continue;
      }
      const out = await migrateTable(source, table, cols);
      console.log('  ' + table.padEnd(22) + out.read + ' read, ' + out.inserted + ' inserted, ' + (out.read - out.inserted) + ' already present');
    }
    if (!DRY_RUN) {
      const seq = await resetSequences();
      console.log('\nIdentity sequences moved past imported ids: ' + seq.length + ' table(s).');
    }
  }

  if (DRY_RUN) {
    source.close();
    await db.close();
    return;
  }

  const result = await verify(source);
  printReport(result);
  source.close();
  await db.close();

  if (result.problems.length) {
    console.error('\nVERIFICATION FAILED:');
    result.problems.forEach((p) => console.error('  - ' + p));
    process.exitCode = 1;
  } else {
    console.log('\nVerification passed: every SQLite row is present, keys and relationships match.');
  }
})().catch((err) => {
  console.error('\nMigration stopped:', err && err.message || err);
  process.exitCode = 1;
});

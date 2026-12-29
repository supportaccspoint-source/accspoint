// PostgreSQL (Neon) data-access layer. Replaces better-sqlite3.
//
// The rest of the application keeps its familiar calls --
//   await db.prepare(sql).get(...args) / .all(...args) / .run(...args)
//   await db.transaction(async () => { ... })()
// -- but every call is now asynchronous and runs on the `pg` driver.
//
// SQL text may keep SQLite-style `?` placeholders (numbered automatically) or named
// `@name` / `:name` placeholders bound from an object, exactly like better-sqlite3.
// A small translation layer also accepts the two SQLite insert modifiers used by the
// code base (`INSERT OR IGNORE`) and returns `lastInsertRowid` for tables with an id.
'use strict';
const { AsyncLocalStorage } = require('async_hooks');
const { Pool, types } = require('pg');

// COUNT(*) and SUM() come back as strings (int8) and NUMERIC as strings by default.
// The application (and its JSON responses) expects plain numbers.
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));        // int8
types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));            // numeric

const SCHEMA_RE = /^[a-z_][a-z0-9_]*$/i;
const SCHEMA = SCHEMA_RE.test(process.env.ACCS_PG_SCHEMA || '') ? process.env.ACCS_PG_SCHEMA : 'public';

// Tables whose primary key is an identity column named `id`.
const ID_TABLES = new Set([
  'users', 'sessions', 'categories', 'subcategories', 'products', 'product_keys', 'special_deals',
  'coupons', 'orders', 'order_keys', 'coupon_redemptions', 'crypto_wallets', 'deposits', 'tickets',
  'ticket_messages', 'notifications', 'blog_posts', 'auctions', 'bids', 'notices', 'audit_logs',
  'chat_threads', 'chat_messages', 'pages', 'password_reset_tokens'
]);

const txStore = new AsyncLocalStorage();
let pool = null;

function connectionString() {
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
  if (!raw) {
    throw new Error('DATABASE_URL is not set. Add your Neon PostgreSQL connection string to .env (see .env.example).');
  }
  return raw;
}

// pg v8 warns about sslmode=require/prefer. Strip it and pass an explicit ssl option.
function poolConfig() {
  const raw = connectionString();
  let url = raw;
  let ssl = { rejectUnauthorized: true };
  try {
    const u = new URL(raw);
    const mode = u.searchParams.get('sslmode');
    if (mode) {
      url = raw.replace(/([?&])sslmode=[^&]*/i, '$1').replace(/[?&]$/, '').replace(/\?&/, '?');
      if (mode === 'disable' || mode === 'allow') ssl = false;
      else if (mode === 'no-verify') ssl = { rejectUnauthorized: false };
    }
    if (!u.searchParams.get('sslmode') && !/[?&]ssl=/i.test(raw)) ssl = { rejectUnauthorized: true };
  } catch (_) { /* let pg report a bad URL */ }
  return {
    connectionString: url,
    ssl,
    max: Math.max(1, parseInt(process.env.PG_POOL_MAX, 10) || 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS) || 20000,
    application_name: 'accspoint'
  };
}

function getPool() {
  if (!pool) {
    pool = new Pool(poolConfig());
    pool.on('error', (err) => console.error('[db] idle client error:', err.message));
  }
  return pool;
}

async function acquire() {
  const client = await getPool().connect();
  if (SCHEMA !== 'public' && !client.__apSchemaSet) {
    await client.query('SET search_path TO "' + SCHEMA + '"');
    client.__apSchemaSet = true;
  }
  return client;
}

// ---------------------------------------------------------------------------
// SQL translation
// ---------------------------------------------------------------------------

// Walk the SQL and replace `?`, `@name` and `:name` placeholders outside of
// quoted literals, dollar-quoted blocks and comments.
function bind(sql, params) {
  const named = params && !Array.isArray(params) && typeof params === 'object';
  const values = [];
  let out = '';
  let i = 0;
  let positional = 0;
  const s = String(sql);
  while (i < s.length) {
    const ch = s[i];
    // single-quoted literal ('' escapes a quote)
    if (ch === "'") {
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === "'" && s[j + 1] === "'") { j += 2; continue; }
        if (s[j] === "'") break;
        j++;
      }
      out += s.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    // double-quoted identifier
    if (ch === '"') {
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === '"' && s[j + 1] === '"') { j += 2; continue; }
        if (s[j] === '"') break;
        j++;
      }
      out += s.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    // line comment
    if (ch === '-' && s[i + 1] === '-') {
      let j = s.indexOf('\n', i);
      if (j === -1) j = s.length;
      out += s.slice(i, j);
      i = j;
      continue;
    }
    // block comment
    if (ch === '/' && s[i + 1] === '*') {
      let j = s.indexOf('*/', i + 2);
      j = j === -1 ? s.length : j + 2;
      out += s.slice(i, j);
      i = j;
      continue;
    }
    if (ch === '?') {
      positional += 1;
      values.push(params && Array.isArray(params) ? params[positional - 1] : null);
      out += '$' + values.length;
      i += 1;
      continue;
    }
    if (named && (ch === '@' || ch === ':') && /^[A-Za-z_][A-Za-z0-9_]*/.test(s.slice(i + 1))) {
      const prev = i > 0 ? s[i - 1] : '';
      if (ch === ':' && (prev === ':' || prev === '$')) { out += ch; i += 1; continue; }
      if (ch === ':' && prev === '\\') { out += ch; i += 1; continue; }
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i + 1));
      const name = m[0];
      values.push(params[name] === undefined ? null : params[name]);
      out += '$' + values.length;
      i += 1 + name.length;
      continue;
    }
    out += ch;
    i += 1;
  }
  if (Array.isArray(params) && positional !== params.length) {
    // SQLite threw on a placeholder/parameter mismatch; keep that behaviour.
    throw new Error('Query parameter mismatch: ' + positional + ' placeholders, ' + params.length + ' values');
  }
  return { text: out, values };
}

// SQLite-only syntax that the application still writes.
function translateDml(sql) {
  let text = String(sql);
  let ignoring = false;
  if (/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i.test(text)) {
    ignoring = true;
    text = text.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT INTO');
  }
  return { text, ignoring };
}

function normalise(params) {
  if (params.length === 0) return [];
  if (params.length === 1 && params[0] !== null && typeof params[0] === 'object' && !Array.isArray(params[0]) && !(params[0] instanceof Date) && !Buffer.isBuffer(params[0])) {
    return params[0];
  }
  return params;
}

async function query(text, params) {
  const client = txStore.getStore();
  if (client) return client.query(text, params);
  const conn = await acquire();
  try {
    return await conn.query(text, params);
  } finally {
    conn.release();
  }
}

async function prepareRun(sql, params) {
  let { text, ignoring } = translateDml(sql);
  const m = /^\s*INSERT\s+INTO\s+"?([A-Za-z_][A-Za-z0-9_]*)"?/i.exec(text);
  const wantsId = !!(m && ID_TABLES.has(m[1].toLowerCase()));
  const hasReturning = /\bRETURNING\b/i.test(text);
  let suffix = '';
  if (m && ignoring && !/\bON\s+CONFLICT\b/i.test(text)) suffix += ' ON CONFLICT DO NOTHING';
  if (m && wantsId && !hasReturning) suffix += ' RETURNING id';
  if (suffix) text = text.replace(/;\s*$/, '') + suffix;
  const bound = bind(text, params);
  return query(bound.text, bound.values);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
function prepare(sql) {
  return {
    async get(...args) {
      const b = bind(String(sql), normalise(args));
      const res = await query(b.text, b.values);
      return res.rows[0] || undefined;
    },
    async all(...args) {
      const b = bind(String(sql), normalise(args));
      const res = await query(b.text, b.values);
      return res.rows;
    },
    async run(...args) {
      const res = await prepareRun(String(sql), normalise(args));
      const row = res.rows && res.rows[0];
      return {
        changes: res.rowCount || 0,
        rowCount: res.rowCount || 0,
        lastInsertRowid: row && row.id !== undefined ? row.id : undefined
      };
    }
  };
}

// DDL and script execution. Multiple statements are allowed.
async function exec(sql) {
  const client = txStore.getStore() || (await acquire());
  const release = !txStore.getStore();
  try {
    return await client.query(String(sql));
  } finally {
    if (release) client.release();
  }
}

// db.transaction(fn) keeps the better-sqlite3 shape: it returns a function to call.
// The callback must be async; every query inside it automatically uses the same
// client through AsyncLocalStorage, so nested helpers join the transaction.
function transaction(fn) {
  return async function runInTransaction(...args) {
    if (txStore.getStore()) return fn(...args); // nested call: join the outer transaction
    const client = await acquire();
    try {
      await client.query('BEGIN');
      const result = await txStore.run(client, () => fn(...args));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (_) { /* connection may be gone */ }
      throw err;
    } finally {
      client.release();
    }
  };
}

async function close() {
  if (!pool) return;
  const p = pool;
  pool = null;
  await p.end().catch(() => {});
}

// Simple wait-for-connection probe used by startup and the health check.
async function ping() {
  const res = await query('SELECT 1 AS ok');
  return !!(res.rows[0] && res.rows[0].ok === 1);
}

const db = { prepare, exec, transaction, close, ping, schema: SCHEMA };

module.exports = {
  db,
  query,
  bind,
  exec,
  close,
  ping,
  schema: SCHEMA,
  poolConfig,
  ID_TABLES
};

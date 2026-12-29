'use strict';
const os = require('os');
const path = require('path');

const WEAK_SESSION_SECRETS = new Set([
  'replace-with-a-long-random-hex-string',
  'accspoint-reset',
  'secret',
  'changeme'
]);
const KNOWN_DEFAULT_PASSWORDS = new Set(['Admin!2026', 'Demo!2026']);

function isProduction(env) {
  return ((env || process.env).NODE_ENV || 'development') === 'production';
}

function isInsideDir(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function parseTrustProxy(env) {
  return String((env || process.env).TRUST_PROXY || '') === '1';
}

function validateEnv(env) {
  env = env || process.env;
  const errors = [];
  const production = isProduction(env);
  const trustRaw = env.TRUST_PROXY;
  if (production) {
    if (trustRaw !== '0' && trustRaw !== '1') {
      errors.push('TRUST_PROXY must be explicitly set to 0 or 1 in production.');
    }
  } else if (trustRaw !== undefined && trustRaw !== '' && trustRaw !== '0' && trustRaw !== '1') {
    errors.push('TRUST_PROXY must be 0 or 1.');
  }

  const databaseUrl = String(env.DATABASE_URL || env.POSTGRES_URL || '');
  let databaseOk = false;
  try {
    const u = new URL(databaseUrl);
    databaseOk = /^postgres(ql)?:$/.test(u.protocol) && !!u.hostname && !/localhost|127\.0\.0\.1/.test(u.hostname);
  } catch (_) { databaseOk = false; }
  if (!databaseOk) errors.push('DATABASE_URL must be a PostgreSQL connection string (for example your Neon URL).');

  if (production) {
    const secret = String(env.SESSION_SECRET || '');
    if (secret.length < 32 || WEAK_SESSION_SECRETS.has(secret) || /^replace-with/i.test(secret)) {
      errors.push('SESSION_SECRET must be a random value of at least 32 characters in production.');
    }
    let appUrlOk = false;
    try {
      const u = new URL(String(env.APP_URL || ''));
      appUrlOk = /^https?:$/.test(u.protocol) && !u.username && !u.password;
    } catch (_) { appUrlOk = false; }
    if (!appUrlOk) errors.push('APP_URL must be set to the public http(s) base URL in production.');
    if (!String(env.SMTP_HOST || '').trim()) errors.push('SMTP_HOST must be set in production so reset emails can be delivered.');
    if (!String(env.MAIL_FROM || '').trim()) errors.push('MAIL_FROM must be set in production.');
    if (env.ADMIN_PASSWORD !== undefined && env.ADMIN_PASSWORD !== '') {
      const ap = String(env.ADMIN_PASSWORD);
      if (ap.length < 12 || KNOWN_DEFAULT_PASSWORDS.has(ap)) {
        errors.push('ADMIN_PASSWORD must be at least 12 characters and must not be a known default password in production.');
      }
    }
  } else if (env.SESSION_SECRET && String(env.SESSION_SECRET).length < 16) {
    errors.push('SESSION_SECRET must be at least 16 characters.');
  }

  return {
    ok: errors.length === 0,
    errors,
    production,
    trustProxy: trustRaw === '1',
    databaseUrl
  };
}

function validateSeedPassword(name, value, opts) {
  opts = opts || {};
  const production = opts.production !== undefined ? !!opts.production : isProduction();
  if (!value) throw new Error(name + ' is required to seed the database. Set it in the environment before seeding.');
  const v = String(value);
  if (production && KNOWN_DEFAULT_PASSWORDS.has(v)) {
    throw new Error(name + ' must not use a known default password in production.');
  }
  const minLen = production ? 12 : 8;
  if (v.length < minLen || v.length > 128 || !/[A-Za-z]/.test(v) || !/\d/.test(v)) {
    throw new Error(name + ' must be between ' + minLen + ' and 128 characters and include at least one letter and one number.');
  }
  return true;
}

module.exports = {
  isProduction,
  isInsideDir,
  parseTrustProxy,
  validateEnv,
  validateSeedPassword,
  KNOWN_DEFAULT_PASSWORDS
};

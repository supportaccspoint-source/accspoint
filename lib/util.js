'use strict';

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra || null;
  }
}

function nowIso() { return new Date().toISOString(); }

function slugify(s) {
  return String(s == null ? '' : s).toLowerCase().trim()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
}

function cleanStr(v, max = 500) {
  return String(v == null ? '' : v).replace(/\0/g, '').trim().slice(0, max);
}

function escapeLike(s) {
  return String(s || '').replace(/[\\%_]/g, (m) => '\\' + m);
}

// Parse a dollar amount into integer cents without floating point surprises.
function toCents(v, { allowZero = true } = {}) {
  if (v === '' || v == null) return NaN;
  const s = String(v).trim().replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  const [whole, frac = ''] = s.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents)) return NaN;
  if (!allowZero && cents <= 0) return NaN;
  return cents;
}

function centsFromNumber(n, { allowZero = true } = {}) {
  const num = Number(n);
  if (!Number.isFinite(num)) return NaN;
  const c = Math.round(num * 100);
  if (!allowZero && c <= 0) return NaN;
  return c;
}

function money(cents) { return '$' + (Number(cents || 0) / 100).toFixed(2); }

function pageParams(query, defaultLimit = 12, maxLimit = 100) {
  let page = parseInt(query.page, 10);
  if (!Number.isFinite(page) || page < 1) page = 1;
  let limit = parseInt(query.limit, 10);
  if (!Number.isFinite(limit) || limit < 1) limit = defaultLimit;
  limit = Math.min(limit, maxLimit);
  return { page, limit, offset: (page - 1) * limit };
}

function pageMeta(total, page, limit) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return { total, page, limit, pages, has_more: page < pages };
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  const ip = (typeof fwd === 'string' && fwd.split(',')[0].trim()) || req.ip || (req.socket && req.socket.remoteAddress) || '';
  return String(ip).slice(0, 80);
}

// Route wrapper that also forwards rejected promises from async handlers to Express.
function wrap(fn) {
  return function wrapped(req, res, next) {
    try {
      const result = fn(req, res, next);
      if (result && typeof result.then === 'function') result.catch(next);
      return result;
    } catch (err) {
      return next(err);
    }
  };
}

function csvEscape(v) {
  const s = String(v == null ? '' : v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) lines.push(row.map(csvEscape).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function isoDay(d) { return new Date(d).toISOString().slice(0, 10); }

function validDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const d = new Date(s + 'T00:00:00.000Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function parseBool(v) {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
}

module.exports = { HttpError, nowIso, slugify, cleanStr, escapeLike, toCents, centsFromNumber, money, pageParams, pageMeta, clientIp, wrap, toCsv, isoDay, validDateStr, parseBool };

'use strict';
const crypto = require('crypto');
const { nowIso, HttpError } = require('./util');

const COOKIE_NAME = 'ap_sid';
const SESSION_DAYS = 30;

function newToken() { return crypto.randomBytes(32).toString('hex'); }
function hashCaptcha(answer, token) {
  return crypto.createHash('sha256').update(String(answer).trim() + ':' + token).digest('hex');
}
function addDaysIso(days) { return new Date(Date.now() + days * 86400000).toISOString(); }
function addMinutesIso(mins) { return new Date(Date.now() + mins * 60000).toISOString(); }

function setSessionCookie(res, token, days) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    signed: true,
    maxAge: days * 86400000
  });
}

function makeAuth(db) {
  // Attaches req.sessionRow, req.sessionUser (raw DB row) and req.user (sanitized). Never throws on bad cookies.
  async function loadSession(req, res, next) {
    req.sessionRow = null;
    req.sessionUser = null;
    req.user = null;
    try {
      const token = (req.signedCookies && req.signedCookies[COOKIE_NAME]) || null;
      if (!token || typeof token !== 'string' || token.length > 200) return next();
      const row = await db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
      if (!row) return next();
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        await db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
        return next();
      }
      req.sessionRow = row;
      req.sessionToken = token;
      if (row.user_id) {
        const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
        if (user) {
          req.sessionUser = user;
          req.user = sanitizeUser(user, true);
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  }

  async function ensureSession(req, res) {
    if (req.sessionRow && req.sessionToken) return req.sessionRow;
    const token = newToken();
    const expires_at = addDaysIso(1);
    const info = await db.prepare('INSERT INTO sessions (token, user_id, ip, user_agent, created_at, expires_at) VALUES (?,?,?,?,?,?)')
      .run(token, null, String(req.ip || '').slice(0, 80), String(req.headers['user-agent'] || '').slice(0, 250), nowIso(), expires_at);
    req.sessionToken = token;
    req.sessionRow = await db.prepare('SELECT * FROM sessions WHERE id = ?').get(info.lastInsertRowid);
    setSessionCookie(res, token, 1);
    return req.sessionRow;
  }

  async function startUserSession(req, res, userId) {
    if (req.sessionRow) await db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionRow.id);
    const token = newToken();
    const expires_at = addDaysIso(SESSION_DAYS);
    const info = await db.prepare('INSERT INTO sessions (token, user_id, ip, user_agent, created_at, expires_at) VALUES (?,?,?,?,?,?)')
      .run(token, userId, String(req.ip || '').slice(0, 80), String(req.headers['user-agent'] || '').slice(0, 250), nowIso(), expires_at);
    req.sessionToken = token;
    req.sessionRow = await db.prepare('SELECT * FROM sessions WHERE id = ?').get(info.lastInsertRowid);
    const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    req.sessionUser = user;
    req.user = sanitizeUser(user, true);
    setSessionCookie(res, token, SESSION_DAYS);
    return req.sessionRow;
  }

  async function destroySession(req, res) {
    if (req.sessionRow) await db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionRow.id);
    res.clearCookie(COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
    req.sessionRow = null; req.sessionToken = null; req.sessionUser = null; req.user = null;
  }

  async function issueCaptcha(req, res) {
    const row = await ensureSession(req, res);
    const ops = ['+', '+', '×', '-'];
    const op = ops[crypto.randomInt(ops.length)];
    let a = crypto.randomInt(3, 13), b = crypto.randomInt(2, 10);
    if (op === '-' && b > a) { const t = a; a = b; b = t; }
    const answer = op === '+' ? a + b : op === '×' ? a * b : a - b;
    const question = 'What is ' + a + ' ' + (op === '*' ? '×' : op) + ' ' + b + '?';
    const expires = addMinutesIso(5);
    await db.prepare('UPDATE sessions SET captcha_question = ?, captcha_answer = ?, captcha_expires_at = ?, captcha_used = 0 WHERE id = ?')
      .run(question, hashCaptcha(answer, row.token), expires, row.id);
    return { question, expires_in: 300 };
  }

  // One-time server-side check. Marks the challenge used whether or not the answer matches.
  async function verifyCaptcha(req, answer) {
    if (!req.sessionRow) return { ok: false, message: 'Captcha session expired. Please refresh the captcha and try again.' };
    const row = await db.prepare('SELECT * FROM sessions WHERE id = ?').get(req.sessionRow.id);
    if (!row || !row.captcha_answer) return { ok: false, message: 'Please request a new captcha.' };
    await db.prepare('UPDATE sessions SET captcha_used = 1, captcha_answer = NULL, captcha_question = NULL WHERE id = ?').run(row.id);
    if (row.captcha_used) return { ok: false, message: 'This captcha was already used. Please solve the new one.' };
    if (!row.captcha_expires_at || new Date(row.captcha_expires_at).getTime() < Date.now()) {
      return { ok: false, message: 'Captcha expired. Please solve the new one.' };
    }
    const given = String(answer == null ? '' : answer).trim();
    if (!/^-?\d{1,4}$/.test(given)) return { ok: false, message: 'Incorrect captcha answer. Please try the new one.' };
    if (hashCaptcha(given, row.token) !== row.captcha_answer) return { ok: false, message: 'Incorrect captcha answer. Please try the new one.' };
    return { ok: true };
  }

  function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    if (req.user.status === 'BANNED') return res.status(403).json({ error: 'Your account has been banned.' });
    if (req.user.status === 'PENDING') return res.status(403).json({ error: 'Your account is awaiting approval.', code: 'PENDING_APPROVAL' });
    next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    if (req.user.status !== 'ACTIVE' || req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Administrator access required.' });
    next();
  }

  async function cleanup() {
    try {
      await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso());
      // Anonymous sessions older than 2 days with no captcha are clutter.
      await db.prepare('DELETE FROM sessions WHERE user_id IS NULL AND created_at < ?').run(new Date(Date.now() - 2 * 86400000).toISOString());
    } catch (_) {}
  }

  return { loadSession, ensureSession, startUserSession, destroySession, issueCaptcha, verifyCaptcha, requireAuth, requireAdmin, cleanup };
}

function sanitizeUser(row, self = false) {
  if (!row) return null;
  const u = {
    id: row.id,
    name: row.name,
    username: row.username || '',
    email: row.email,
    role: row.role,
    provider: row.provider,
    status: row.status,
    muted: !!row.muted,
    balance_cents: row.balance_cents,
    two_factor: !!row.two_factor,
    created_at: row.created_at
  };
  if (self) u.has_password = !!row.password_hash;
  return u;
}

module.exports = { COOKIE_NAME, makeAuth, sanitizeUser, HttpError };

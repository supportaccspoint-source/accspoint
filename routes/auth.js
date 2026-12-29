'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const { sanitizeUser } = require('../lib/auth');
const { audit } = require('../lib/audit');
const { limiters } = require('../lib/limits');
const { nowIso, HttpError, wrap } = require('../lib/util');
const { makeChat, guestTokenFromRequest } = require('../lib/chat');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-' + crypto.randomBytes(8).toString('hex'), 10);
// One message for every failed sign-in: a real user still learns what to check, but it never says if the account exists.
const LOGIN_FAILED = 'Email, username, or password is not correct. Check them and try again, or use "Forgot?" to reset your password.';

function publicUser(row) {
  if (!row) return null;
  return sanitizeUser(row, true);
}

// ---------- Password reset token ----------
// Step 1 (lookup) hands the browser a short-lived signed token instead of the matched user's details.
// The token carries the user id, an expiry and a fingerprint of the current password hash, so it cannot
// be reused after a reset. The browser never sees a username, email or user id.
const RESET_TOKEN_TTL_SECONDS = 10 * 60;
function resetSecret() { return process.env.SESSION_SECRET || 'accspoint-reset'; }
function passwordFingerprint(hash) {
  return crypto.createHash('sha256').update(String(hash || '')).digest('hex').slice(0, 16);
}
function signResetToken(user) {
  const exp = Date.now() + RESET_TOKEN_TTL_SECONDS * 1000;
  const body = 'v1.' + user.id + '.' + exp + '.' + passwordFingerprint(user.password_hash);
  const mac = crypto.createHmac('sha256', resetSecret()).update(body).digest('base64url');
  return body + '.' + mac;
}
async function verifyResetToken(db, token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 5 || parts[0] !== 'v1') return null;
  const idStr = parts[1], expStr = parts[2], fp = parts[3], mac = parts[4];
  if (!/^\d{1,12}$/.test(idStr) || !/^\d{1,15}$/.test(expStr) || !/^[a-f0-9]{16}$/.test(fp)) return null;
  if (Number(expStr) <= Date.now()) return null;
  const body = 'v1.' + idStr + '.' + expStr + '.' + fp;
  const expect = crypto.createHmac('sha256', resetSecret()).update(body).digest('base64url');
  const given = Buffer.from(mac), wanted = Buffer.from(expect);
  if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) return null;
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(Number(idStr));
  if (!user) return null;
  if (passwordFingerprint(user.password_hash) !== fp) return null;
  return user;
}

async function makeUsername(db, name, email) {
  let base = String(name || email.split('@')[0]).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'user';
  let candidate = base, i = 1;
  while (await db.prepare('SELECT 1 FROM users WHERE username = ?').get(candidate)) candidate = base.slice(0, 16) + '_' + (++i);
  return candidate;
}

function makeAuthRouter({ db, auth, settings }) {
  const router = express.Router();
  const chat = makeChat(db);

  router.get('/captcha', limiters.captcha, wrap(async (req, res) => {
    const cap = await auth.issueCaptcha(req, res);
    res.json(cap);
  }));

  router.post('/register', limiters.register, wrap(async (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim().replace(/\s+/g, ' ');
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    let username = String(body.username || '').trim().toLowerCase().replace(/^@/, '');

    if (name.length < 2 || name.length > 80) throw new HttpError(400, 'Please enter your full name (2–80 characters).');
    if (!EMAIL_RE.test(email) || email.length > 190) throw new HttpError(400, 'Please enter a valid email address.');
    if (password.length < 8 || password.length > 128) throw new HttpError(400, 'Password must be between 8 and 128 characters.');
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new HttpError(400, 'Password must include at least one letter and one number.');
    if (username && !/^[a-z0-9_]{3,24}$/.test(username)) throw new HttpError(400, 'Username must be 3–24 characters (letters, numbers, underscores).');
    if (await db.prepare('SELECT 1 FROM users WHERE LOWER(email) = LOWER(?)').get(email)) throw new HttpError(409, 'An account with this email already exists.');

    const cap = await auth.verifyCaptcha(req, body.captchaAnswer);
    if (!cap.ok) throw new HttpError(400, cap.message, { captcha_invalid: true });

    const requireApproval = (await settings.get('require_manual_approval')) !== '0';
    const status = requireApproval ? 'PENDING' : 'ACTIVE';
    const now = nowIso();
    const hash = bcrypt.hashSync(password, 10);
    const info = await db.prepare('INSERT INTO users (name, username, email, password_hash, role, provider, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(name, username || await makeUsername(db, name, email), email, hash, 'BUYER', 'EMAIL', status, now, now);
    const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);

    await audit(db, req, 'REGISTER', { target: 'USER:' + user.id, details: { email, status }, actor: { id: user.id, email } });
    if (requireApproval) {
      const admins = await db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'").all();
      const note = db.prepare("INSERT INTO notifications (user_id, type, title, body, link, is_read, created_at) VALUES (?,?,?,?,?,0,?)");
      for (const a of admins) await note.run(a.id, 'USER', 'New registration pending approval', name + ' (' + email + ') is waiting for approval.', '/admin/users', now);
    }
    await auth.startUserSession(req, res, user.id);
    // Live chat: merge any guest conversation (optional chat token) and greet approved accounts.
    await chat.handleRegister(user, status, guestTokenFromRequest(req, body));
    res.status(201).json({
      user: publicUser(user),
      pending: status === 'PENDING',
      message: status === 'PENDING' ? 'Account created. It is waiting for manual approval.' : 'Account created and activated.'
    });
  }));

  router.post('/login', limiters.login, wrap(async (req, res) => {
    const identifier = String((req.body || {}).identifier || (req.body || {}).email || '').trim().toLowerCase();
    const password = String((req.body || {}).password || '');
    if (!identifier || !password) throw new HttpError(400, 'Email or username and password are required.');
    // One identifier field: matches email or username, both case-insensitive.
    const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)').get(identifier, identifier);
    const failLogin = async (reason, actor) => {
      await audit(db, req, 'LOGIN', { status: 'FAILED', target: 'SESSION', details: { identifier, reason }, actor });
      throw new HttpError(401, LOGIN_FAILED);
    };
    if (!user) {
      // Same hashing cost as a real check, so response time does not show that the account is missing.
      bcrypt.compareSync(password, DUMMY_HASH);
      await failLogin('not_found', { id: null, email: identifier });
    }
    if (!bcrypt.compareSync(password, user.password_hash)) await failLogin('wrong_password', user);
    if (user.status === 'BANNED') {
      await audit(db, req, 'LOGIN', { status: 'FAILED', target: 'SESSION', details: { reason: 'banned' }, actor: user });
      throw new HttpError(403, 'This account has been banned. Contact support for help.');
    }
    await auth.startUserSession(req, res, user.id);
    // Live chat: merge guest history, then append the returning-user welcome greeting (unread >= 1).
    await chat.handleLogin(user, guestTokenFromRequest(req, req.body || {}));
    await audit(db, req, 'LOGIN', { target: 'SESSION', details: { provider: user.provider, status: user.status }, actor: user });
    res.json({ user: publicUser(user), pending: user.status === 'PENDING' });
  }));

  router.post('/google', limiters.google, wrap(async (req, res) => {
    const clientId = (await settings.get('google_client_id')) || process.env.GOOGLE_CLIENT_ID || '';
    if (!clientId) throw new HttpError(503, 'Google sign-in is not configured on this server.');
    const credential = String((req.body || {}).credential || '');
    if (!credential) throw new HttpError(400, 'Missing Google credential.');
    const client = new OAuth2Client(clientId);
    let payload;
    try {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
      payload = ticket.getPayload();
    } catch (_) {
      throw new HttpError(401, 'Google sign-in could not be verified. Please try again.');
    }
    if (!payload || !payload.email || payload.email_verified !== true) throw new HttpError(401, 'Google account email is not verified.');
    const email = String(payload.email).trim().toLowerCase();
    let user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(email);
    let isNewGoogleUser = false;
    if (user) {
      if (user.status === 'BANNED') throw new HttpError(403, 'This account has been banned. Contact support for help.');
      if (user.provider !== 'GOOGLE') throw new HttpError(409, 'This email is registered with a password. Please sign in with your email and password.');
    } else {
      const now = nowIso();
      const name = String(payload.name || email.split('@')[0]).trim().slice(0, 80);
      const info = await db.prepare('INSERT INTO users (name, username, email, password_hash, role, provider, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(name, await makeUsername(db, name, email), email, bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10), 'BUYER', 'GOOGLE', 'ACTIVE', now, now);
      user = await db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
      isNewGoogleUser = true;
      await audit(db, req, 'REGISTER', { target: 'USER:' + user.id, details: { email, provider: 'GOOGLE', status: 'ACTIVE' }, actor: user });
    }
    await auth.startUserSession(req, res, user.id);
    const googleChatToken = guestTokenFromRequest(req, req.body || {});
    if (isNewGoogleUser) await chat.handleRegister(user, 'ACTIVE', googleChatToken);
    else await chat.handleLogin(user, googleChatToken);
    await audit(db, req, 'LOGIN', { target: 'SESSION', details: { provider: 'GOOGLE' }, actor: user });
    res.json({ user: publicUser(user), pending: false });
  }));

  // ---------- Forgot password (3-step: lookup → reset → success) ----------
  // Step 1: exact, case-insensitive lookup by email or username depending on whether the input contains '@'.
  // Only reveals username/email when the query matches; every attempt is rate-limited and audited.
  router.post('/forgot/lookup', limiters.forgot, wrap(async (req, res) => {
    const raw = String((req.body || {}).identifier || '').trim().toLowerCase().replace(/^@/, '');
    if (!raw) throw new HttpError(400, 'Please enter your username or email first.');
    if (raw.length > 190) throw new HttpError(400, 'Please enter a valid username or email.');
    const isEmail = raw.includes('@');
    const user = isEmail
      ? await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(raw)
      : await db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(raw);
    await audit(db, req, 'PASSWORD_LOOKUP', {
      status: user ? 'SUCCESS' : 'FAILED',
      target: user ? 'USER:' + user.id : 'UNKNOWN',
      details: { identifier_type: isEmail ? 'email' : 'username' },
      actor: { id: user ? user.id : null, email: user ? user.email : 'SYSTEM' }
    });
    if (!user) throw new HttpError(404, isEmail ? 'Your email not found.' : 'Your username not found.');
    // Only a short-lived token goes back to the browser: no username, email, name or user id.
    res.json({ found: true, reset_token: signResetToken(user), expires_in: RESET_TOKEN_TTL_SECONDS });
  }));

  // Step 2: reset. Needs the signed token from step 1, so the browser does not send any account details.
  // The token expires after 10 minutes and dies once the password changes. Clears all sessions afterwards.
  router.post('/forgot/reset', limiters.forgot, wrap(async (req, res) => {
    const body = req.body || {};
    const password = String(body.password || '');
    const token = String(body.reset_token || '').trim();
    if (!token) throw new HttpError(400, 'Account verification is missing. Please start again from Step 1.');
    if (password.length < 8 || password.length > 128) throw new HttpError(400, 'Password must be between 8 and 128 characters.');
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new HttpError(400, 'Password must include at least one letter and one number.');
    const user = await verifyResetToken(db, token);
    if (!user) throw new HttpError(400, 'This reset request expired or was already used. Please start again from Step 1.');
    const info = await db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(bcrypt.hashSync(password, 10), nowIso(), user.id);
    if (!info.changes) throw new HttpError(500, 'Could not update the password. Please try again.');
    // Security: every active session (any device) is invalidated after a password reset.
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    await audit(db, req, 'PASSWORD_RESET', { target: 'USER:' + user.id, details: { provider: user.provider }, actor: { id: user.id, email: user.email } });
    res.json({ ok: true, message: 'Password reset successful. You can now sign in with your new password.' });
  }));

  router.post('/logout', wrap(async (req, res) => {
    const actor = req.user ? { id: req.user.id, email: req.user.email } : null;
    if (actor) await audit(db, req, 'LOGOUT', { target: 'SESSION', actor });
    await auth.destroySession(req, res);
    res.json({ ok: true });
  }));

  router.get('/me', (req, res) => {
    const row = req.sessionUser;
    // Refresh balance/role/status from sessionUser loaded per request.
    res.json({ user: publicUser(row), pending: !!row && row.status === 'PENDING' });
  });

  return router;
}

module.exports = { makeAuthRouter };

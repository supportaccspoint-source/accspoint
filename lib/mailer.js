'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function smtpConfigured(env) {
  return !!String((env || process.env).SMTP_HOST || '').trim();
}

function appBaseUrl(env) {
  env = env || process.env;
  const raw = String(env.APP_URL || env.PUBLIC_URL || '').trim();
  if (raw) return raw.replace(/\/+$/, '');
  const port = parseInt(env.PORT, 10) || 3000;
  return 'http://localhost:' + port;
}

function outboxDir(env) {
  env = env || process.env;
  const dir = env.MAIL_OUTBOX_DIR ? path.resolve(env.MAIL_OUTBOX_DIR) : path.join(__dirname, '..', 'data', 'outbox');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dir, 0o700); } catch (_) {}
  return dir;
}

let cachedTransporter = null;
let cachedKey = '';
function getTransporter(env) {
  env = env || process.env;
  const key = [env.SMTP_HOST, env.SMTP_PORT, env.SMTP_SECURE, env.SMTP_USER, env.SMTP_PASS, env.SMTP_REQUIRE_TLS].join('|');
  if (cachedTransporter && cachedKey === key) return cachedTransporter;
  const nodemailer = require('nodemailer');
  const port = parseInt(env.SMTP_PORT, 10) || 587;
  const secure = String(env.SMTP_SECURE || '').toLowerCase() === 'true' || String(env.SMTP_SECURE) === '1' || port === 465;
  const opts = {
    host: env.SMTP_HOST,
    port,
    secure,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000
  };
  if (env.SMTP_USER || env.SMTP_PASS) {
    opts.auth = { user: env.SMTP_USER || '', pass: env.SMTP_PASS || '' };
  }
  if (String(env.SMTP_REQUIRE_TLS || '') === '1') opts.requireTLS = true;
  cachedTransporter = nodemailer.createTransport(opts);
  cachedKey = key;
  return cachedTransporter;
}

async function deliver({ to, subject, text, html }) {
  const env = process.env;
  const from = env.MAIL_FROM || 'AccsPoint <no-reply@localhost>';
  if (smtpConfigured(env)) {
    const info = await getTransporter(env).sendMail({ from, to, subject, text, html: html || '' });
    return { transport: 'smtp', messageId: info && info.messageId };
  }
  if (isProduction()) throw new Error('SMTP is not configured.');
  // Non-production fallback only: write to a private, non-public outbox directory.
  // Tokens are never written to logs or returned by an API response.
  const dir = outboxDir(env);
  const name = new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(6).toString('hex') + '.json';
  const file = path.join(dir, name);
  const payload = JSON.stringify({
    to,
    from,
    subject,
    text,
    html: html || '',
    created_at: new Date().toISOString()
  }, null, 2);
  fs.writeFileSync(file, payload, { mode: 0o600, flag: 'wx' });
  try { fs.chmodSync(file, 0o600); } catch (_) {}
  return { transport: 'outbox', file };
}

function resetLink(token) {
  return appBaseUrl() + '/forgot-password?token=' + encodeURIComponent(token);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function sendPasswordResetEmail(user, token) {
  const link = resetLink(token);
  const subject = 'Reset your AccsPoint password';
  const text = [
    'Hi ' + (user.name || 'there') + ',',
    '',
    'We received a request to reset your AccsPoint password.',
    'Open this link within 15 minutes to choose a new password:',
    link,
    '',
    'If you did not request this, you can ignore this email. Your password will not change.',
    'For security, this link can only be used once and expires soon.',
    '',
    'AccsPoint Support'
  ].join('\n');
  const html = '<p>Hi ' + escapeHtml(user.name || 'there') + ',</p>' +
    '<p>We received a request to reset your AccsPoint password. Open the link below within 15 minutes to choose a new password:</p>' +
    '<p><a href="' + escapeHtml(link) + '">Reset your password</a></p>' +
    '<p>If you did not request this, you can ignore this email. Your password will not change.</p>' +
    '<p>For security, this link can only be used once and expires soon.</p>';
  return deliver({ to: user.email, subject, text, html });
}

function _resetForTests() {
  cachedTransporter = null;
  cachedKey = '';
}

module.exports = {
  isProduction,
  smtpConfigured,
  appBaseUrl,
  outboxDir,
  deliver,
  resetLink,
  sendPasswordResetEmail,
  _resetForTests
};

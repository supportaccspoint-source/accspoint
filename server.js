'use strict';
require('dotenv').config({ quiet: true });
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');

// Database access (PostgreSQL / Neon). initDb() runs in start() and in the test harness.
const { db, initDb, ensureDbReady } = require('./db/init');
const { loadImage } = require('./lib/upload');

const { makeAuth } = require('./lib/auth');
const { makeSettings } = require('./lib/settings');
const { makeAuthRouter } = require('./routes/auth');
const { makePublicRouter } = require('./routes/public');
const { makeUserRouter } = require('./routes/user');
const { makeAdminRouter } = require('./routes/admin');
const { makeChatRouter } = require('./routes/chat');

// Locates the public directory at runtime. Serverless bundlers (Vercel / Netlify) move/rename the
// bundle, so walk up from __dirname until public/index.html is found instead of trusting one path.
function findPublicDir() {
  const candidates = [
    process.env.PUBLIC_DIR,
    path.join(__dirname, 'public'),
    path.join(__dirname, '..', 'public'),
    path.join(__dirname, '..', '..', 'public')
  ].filter(Boolean);
  for (const c of candidates) {
    try { if (fs.existsSync(path.join(c, 'index.html'))) return c; } catch (_) {}
  }
  return path.join(__dirname, 'public');
}
const fs = require('fs');
const PUBLIC_DIR = findPublicDir();

function createApp() {
  const SESSION_SECRET = process.env.SESSION_SECRET;
  if (!SESSION_SECRET) throw new Error('SESSION_SECRET could not be initialised.');
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        // 'unsafe-inline' is required for sandboxed srcdoc previews of admin-authored HTML/CSS/JS blocks.
        // The app ships no inline event handlers, and admin code is only rendered in <iframe sandbox="allow-scripts">.
        scriptSrc: ["'self'", "'unsafe-inline'", 'https://accounts.google.com', 'https://www.googletagmanager.com', 'https://connect.facebook.net'],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'https://www.google-analytics.com', 'https://region1.google-analytics.com', 'https://www.googletagmanager.com', 'https://connect.facebook.net', 'https://www.facebook.com'],
        frameSrc: ["'self'", 'https://accounts.google.com', 'https://www.googletagmanager.com'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"]
      }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  }));
  app.use(compression());
  app.use(cookieParser(SESSION_SECRET));

  const settings = makeSettings(db);
  const auth = makeAuth(db);

  // Static assets (no session lookup needed)
  app.use(express.static(PUBLIC_DIR, {
    index: false,
    maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0,
    setHeaders: (res, filePath) => {
      // App scripts and styles change often: always revalidate them, so a cached old file cannot pair with new HTML.
      if (/\.(js|css)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
    }
  }));
  // Uploaded images: disk cache first, then the PostgreSQL `uploads` table (serverless hosts have no
  // persistent disk, so the database is the source of truth there).
  const extOf = (mime) => ({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' }[mime] || '');
  app.get('/uploads/:name', async (req, res, next) => {
    const name = String(req.params.name || '');
    if (!/^img_[A-Za-z0-9_]+\.(png|jpe?g|gif|webp)$/.test(name)) return res.status(404).type('text/plain').send('Not found');
    const img = await loadImage(db, name);
    if (!img) return res.status(404).type('text/plain').send('Not found');
    res.set('Cache-Control', 'public, max-age=604800, immutable');
    res.type(String(img.mime || ('image/' + extOf(path.extname(name).slice(1))) || 'application/octet-stream').replace('image/jpg', 'image/jpeg'));
    res.send(img.data);
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));

  // CSRF hardening for state-changing API calls: custom header + same-origin check (in addition to SameSite=Lax cookies).
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (req.headers['x-requested-with'] !== 'XMLHttpRequest') return res.status(403).json({ error: 'Missing X-Requested-With header.' });
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'Cross-origin request blocked.' });
      } catch (_) { return res.status(403).json({ error: 'Invalid Origin header.' }); }
    }
    next();
  });

  app.use(auth.loadSession);

  app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

  app.use('/api/auth', makeAuthRouter({ db, auth, settings }));
  app.use('/api/public', makePublicRouter({ db, settings }));
  // Live chat works for guests (no login) and for signed-in customers; the router reads req.user when present.
  app.use('/api/chat', makeChatRouter({ db }));
  app.use('/api/user', auth.requireAuth, makeUserRouter({ db, settings }));
  app.use('/api/admin', auth.requireAdmin, makeAdminRouter({ db, settings, auth }));

  // Unknown API endpoints always return JSON.
  app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }));

  // ---------- Page routes (SPA shell with server-side guards for private areas) ----------
  function sendSpa(req, res) {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  }
  function guardDashboard(req, res, next) {
    if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
    if (req.user.status === 'PENDING') return res.redirect('/pending-approval');
    if (req.user.status === 'BANNED') return res.redirect('/login');
    next();
  }
  function guardAdminPage(req, res, next) {
    if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
    if (req.user.status === 'PENDING') return res.redirect('/pending-approval');
    if (req.user.status !== 'ACTIVE' || req.user.role !== 'SUPER_ADMIN') return res.redirect('/');
    next();
  }

  app.get(['/admin', '/admin/*'], guardAdminPage, sendSpa);
  app.get('/dashboard', guardDashboard, sendSpa);
  app.get(['/login', '/register', '/waiting-approval', '/pending-approval', '/forgot-password'], sendSpa);
  app.get(['/', '/deals', '/auctions', '/blog', '/blog/:slug', '/about', '/contact', '/terms', '/privacy'], sendSpa);
  // Custom pages created in the admin Pages Manager.
  app.get('/page/:slug', sendSpa);
  app.get(['/confirm-purchase/:slug', '/order-processing', '/order-success/:orderCode'], sendSpa);

  // Product URLs /<category>/<subcategory>/<slug> also fall through to the SPA.
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    if (req.path.startsWith('/uploads/')) return next();
    if (/\.(?:js|css|map|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|txt|json|xml)$/i.test(req.path)) return res.status(404).type('text/plain').send('Not found');
    sendSpa(req, res);
  });

  app.use((req, res) => {
    if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found.' });
    res.status(404).type('text/plain').send('Not found');
  });

  // ---------- Error handler ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    let status = err.status || err.statusCode || 500;
    let message = err.message || 'Internal server error.';
    const extra = err.extra || {};
    if (err.name === 'MulterError') {
      status = 400;
      message = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large. Images max 2 MB; TXT/CSV max 500 KB.' : 'Upload failed: ' + err.message;
    } else if (err.type === 'entity.too.large') {
      status = 413; message = 'Request body is too large.';
    } else if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400 && 'body' in err)) {
      status = 400; message = 'Invalid JSON body.';
    } else if (err.code === '23505' || err.code === '23503' || err.code === '23514' || err.code === '23502') {
      // PostgreSQL: unique, foreign key, check and not-null violations.
      status = 409; message = 'That action conflicts with existing data.';
    }
    if (status >= 500) {
      console.error('[error]', req.method, req.originalUrl, err);
      if (process.env.NODE_ENV === 'production') message = 'Internal server error.';
    }
    if (req.path.startsWith('/api')) {
      const payload = { error: message };
      for (const k of Object.keys(extra)) payload[k] = extra[k];
      if (err.code === 'PENDING_APPROVAL') payload.code = 'PENDING_APPROVAL';
      return res.status(status).json(payload);
    }
    res.status(status).type('text/plain').send(message);
  });

  return app;
}

let server = null;

async function start() {
  // Creates the schema, seeds demo data on an empty database and generates .env SESSION_SECRET if missing.
  await initDb();
  const app = createApp();
  const PORT = parseInt(process.env.PORT, 10) || 3000;
  server = app.listen(PORT, () => {
    console.log('AccsPoint running at http://localhost:' + PORT);
    console.log('Database: PostgreSQL schema ' + db.schema);
  });
  server.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.error('Port ' + PORT + ' is already in use by another process.');
      console.error('Set a different PORT in .env (for example PORT=3100) and run npm start again.');
      process.exit(1);
    }
    throw err;
  });
  const shutdown = () => {
    if (server) server.close(async () => { try { await db.close(); } catch (_) {} process.exit(0); });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[startup]', err.message);
    process.exit(1);
  });
}

module.exports = { createApp, start, db };

// Serverless hosts (Vercel / Netlify) import this instead of calling start(): the Express app is
// built once per cold start, after the database is confirmed ready.
let appPromise = null;
function getApp() {
  if (!appPromise) {
    appPromise = ensureDbReady().then(() => createApp()).catch((err) => { appPromise = null; throw err; });
  }
  return appPromise;
}
module.exports.getApp = getApp;

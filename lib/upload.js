'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { HttpError } = require('./util');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
// Serverless hosts (Vercel/Netlify) have a read-only filesystem, so never touch disk at module load.
// Images are stored in PostgreSQL (`uploads` table) and cached; a local disk copy is a best-effort
// cache for long-running servers.
function diskCacheWritable() {
  try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); return true; } catch (_) { return false; }
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

function detectImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: '.png', mime: 'image/png', type: 'png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: '.jpg', mime: 'image/jpeg', type: 'jpg' };
  if (buf.slice(0, 6).toString('ascii') === 'GIF87a' || buf.slice(0, 6).toString('ascii') === 'GIF89a') return { ext: '.gif', mime: 'image/gif', type: 'gif' };
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return { ext: '.webp', mime: 'image/webp', type: 'webp' };
  return null;
}

const MIME_TO_EXT = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp']
};

// Stores an uploaded image. Rows are inserted lazily: the `uploads` table is created on demand so
// this module never needs the full schema bootstrap.
async function saveImage(file, db) {
  if (!file || !file.buffer) throw new HttpError(400, 'No file uploaded.');
  if (file.size > 2 * 1024 * 1024) throw new HttpError(400, 'Image is too large. Maximum size is 2 MB.');
  const originalExt = path.extname(file.originalname || '').toLowerCase();
  const allowedExts = MIME_TO_EXT[file.mimetype];
  if (!allowedExts) throw new HttpError(400, 'Unsupported image type. Use PNG, JPG, WEBP or GIF.');
  if (!allowedExts.includes(originalExt)) throw new HttpError(400, 'File extension does not match the image type.');
  const detected = detectImage(file.buffer);
  if (!detected || detected.mime !== file.mimetype) throw new HttpError(400, 'File content is not a valid image matching its type.');
  const name = 'img_' + Date.now() + '_' + crypto.randomBytes(8).toString('hex') + detected.ext;
  if (db) {
    await db.exec(`CREATE TABLE IF NOT EXISTS uploads (
  name TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BYTEA NOT NULL,
  created_at TEXT NOT NULL
)`);
    await db.prepare('INSERT INTO uploads (name, mime, size, data, created_at) VALUES (?,?,?,?,?)')
      .run(name, detected.mime, file.size, file.buffer, new Date().toISOString());
  }
  if (diskCacheWritable()) { try { fs.writeFileSync(path.join(UPLOAD_DIR, name), file.buffer); } catch (_) {} }
  return { url: '/uploads/' + name, mime: detected.mime, size: file.size };
}

// Reads a stored image: local disk cache first, then PostgreSQL.
async function loadImage(db, name) {
  if (!/^img_[A-Za-z0-9_]+\.(png|jpe?g|gif|webp)$/.test(name)) return null;
  const file = path.join(UPLOAD_DIR, name);
  try { return { data: fs.readFileSync(file), mime: null }; } catch (_) {}
  if (!db) return null;
  try {
    const row = await db.prepare('SELECT mime, data FROM uploads WHERE name = ?').get(name);
    if (!row) return null;
    return { data: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data), mime: row.mime };
  } catch (_) { return null; }
}

function readTextFile(file) {
  if (!file || !file.buffer) throw new HttpError(400, 'No file uploaded.');
  if (file.size > 500 * 1024) throw new HttpError(400, 'File is too large. Maximum size is 500 KB.');
  const ext = path.extname(file.originalname || '').toLowerCase();
  const okMimes = ['text/plain', 'text/csv', 'application/csv', 'application/vnd.ms-excel', 'text/x-csv', 'application/octet-stream', ''];
  if (ext !== '.txt' && ext !== '.csv') throw new HttpError(400, 'Only .txt and .csv files are allowed.');
  if (!okMimes.includes(String(file.mimetype || '').toLowerCase())) throw new HttpError(400, 'Unsupported text file type.');
  if (file.buffer.includes(0)) throw new HttpError(400, 'File must be plain UTF-8 text.');
  const text = file.buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (text.length > 500 * 1024) throw new HttpError(400, 'File is too large. Maximum size is 500 KB.');
  return { text, ext };
}

function parseKeysFromText(text, ext) {
  const lines = String(text || '').split(/\r?\n/);
  const keys = [];
  const seen = new Set();
  let skipped = 0;
  lines.forEach((raw, idx) => {
    let line = raw.trim();
    if (!line) return;
    if (ext === '.csv') {
      // first CSV column, supporting quoted values
      if (line[0] === '"') {
        const m = /^"((?:[^"]|"")*)"/.exec(line);
        line = m ? m[1].replace(/""/g, '"') : line.replace(/^"|"$/g, '');
      } else {
        const comma = line.indexOf(',');
        if (comma !== -1) line = line.slice(0, comma);
      }
      line = line.trim();
    }
    if (!line) return;
    if (idx === 0 && /^(key|keys|license|license_key|product_key|code|serial)$/i.test(line)) return;
    if (line.length > 500) { skipped++; return; }
    if (seen.has(line)) { skipped++; return; }
    seen.add(line);
    keys.push(line);
  });
  return { keys, skipped };
}

module.exports = { upload, saveImage, loadImage, readTextFile, parseKeysFromText, UPLOAD_DIR, detectImage };

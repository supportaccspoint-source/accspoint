'use strict';
// Builds optimized favicon/logo assets from the 1024px master logo (public/acspontlogo.png).
// Pure Node (zlib only): decode PNG → crop to visible bounds → box-downscale → encode.
// Usage: node scripts/build-logo-assets.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PUBLIC = path.join(__dirname, '..', 'public');
const MASTER = path.join(PUBLIC, 'acspontlogo.png');

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('Not a PNG');
  let off = 8, w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; interlace = data[12]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || colorType !== 6 || interlace !== 0) throw new Error('Only 8-bit RGBA non-interlaced PNGs are supported.');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4, stride = w * bpp;
  const px = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = px.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    prev = cur;
  }
  return { w, h, px };
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(img) {
  const { w, h, px } = img, stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (stride + 1)] = 0; px.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function bounds(img) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (img.px[(y * img.w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error('Logo appears fully transparent.');
  return { x0, y0, x1, y1 };
}
function crop(img, b) {
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1, px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) img.px.copy(px, y * w * 4, ((y + b.y0) * img.w + b.x0) * 4, ((y + b.y0) * img.w + b.x0 + w) * 4);
  return { w, h, px };
}
// Box downscale with premultiplied alpha so transparent edges stay clean.
function resize(img, size) {
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sx0 = Math.floor(x * img.w / size), sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * img.w / size));
    const sy0 = Math.floor(y * img.h / size), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * img.h / size));
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) {
      const i = (sy * img.w + sx) * 4, al = img.px[i + 3] / 255;
      r += img.px[i] * al; g += img.px[i + 1] * al; b += img.px[i + 2] * al; a += img.px[i + 3]; n++;
    }
    const o = (y * size + x) * 4, aa = a / n;
    px[o] = aa ? r / n / (aa / 255) : 0; px[o + 1] = aa ? g / n / (aa / 255) : 0; px[o + 2] = aa ? b / n / (aa / 255) : 0; px[o + 3] = aa;
  }
  return { w: size, h: size, px };
}
// Square canvas with padding around the cropped mark (keeps the logo's own proportions).
function padded(img, padRatio) {
  const side = Math.ceil(Math.max(img.w, img.h) * (1 + padRatio * 2));
  const out = Buffer.alloc(side * side * 4), ox = Math.round((side - img.w) / 2), oy = Math.round((side - img.h) / 2);
  for (let y = 0; y < img.h; y++) img.px.copy(out, ((y + oy) * side + ox) * 4, y * img.w * 4, (y + 1) * img.w * 4);
  return { w: side, h: side, px: out };
}
function buildIco(images) {
  const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  const entries = [], blobs = [];
  let offset = 6 + images.length * 16;
  for (const img of images) {
    const png = encodePng(img), e = Buffer.alloc(16);
    e[0] = img.w >= 256 ? 0 : img.w; e[1] = img.h >= 256 ? 0 : img.h; e[2] = 0; e[3] = 0;
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(png.length, 8); e.writeUInt32LE(offset, 12);
    entries.push(e); blobs.push(png); offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...blobs]);
}

const master = decodePng(fs.readFileSync(MASTER));
const mark = crop(master, bounds(master));
console.log('Master', master.w + 'x' + master.h, '→ visible mark', mark.w + 'x' + mark.h);
const sizes = { 32: 'logo-32.png', 64: 'logo-64.png', 128: 'logo-128.png', 192: 'logo-192.png', 512: 'logo-512.png' };
for (const [s, name] of Object.entries(sizes)) fs.writeFileSync(path.join(PUBLIC, name), encodePng(resize(mark, +s)));
fs.writeFileSync(path.join(PUBLIC, 'favicon.ico'), buildIco([16, 32, 48].map((s) => resize(padded(mark, 0.06), s))));
fs.writeFileSync(path.join(PUBLIC, 'apple-touch-icon.png'), encodePng(resize(mark, 180)));
for (const f of [...Object.values(sizes), 'favicon.ico', 'apple-touch-icon.png']) console.log(f.padEnd(22), Math.round(fs.statSync(path.join(PUBLIC, f)).size / 1024 * 10) / 10 + ' KB');

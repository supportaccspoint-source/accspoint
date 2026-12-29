'use strict';
const express = require('express');
const { validDateStr, isoDay, toCsv } = require('../../lib/util');
const { adminUnreadChatThreadCount } = require('../../lib/chat');
const { wrap } = require('../../lib/util');

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00.000Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function parseRange(q) {
  const today = isoDay(new Date());
  let preset = String(q.preset || q.range || '30d').toLowerCase();
  if (!['today', '7d', '30d', 'month', 'custom'].includes(preset)) preset = '30d';
  let from = today, to = today;
  if (preset === '7d') from = addDays(today, -6);
  else if (preset === '30d') from = addDays(today, -29);
  else if (preset === 'month') from = today.slice(0, 8) + '01';
  else if (preset === 'custom') {
    const f = String(q.from || ''), t = String(q.to || '');
    if (validDateStr(f) && validDateStr(t)) {
      from = f <= t ? f : t; to = f <= t ? t : f;
    } else { preset = '30d'; from = addDays(today, -29); to = today; }
  }
  // guard against absurd ranges (> 730 days)
  const span = Math.round((new Date(to + 'T00:00:00.000Z') - new Date(from + 'T00:00:00.000Z')) / 86400000) + 1;
  if (span > 731) { from = addDays(to, -730); }
  return { preset, from, to, fromIso: from + 'T00:00:00.000Z', toExclusiveIso: addDays(to, 1) + 'T00:00:00.000Z' };
}

async function buildDaily(db, from, to) {
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const map = new Map(days.map((d) => [d, { date: d, orders: 0, revenue_cents: 0, deposits_cents: 0, new_users: 0 }]));
  const start = from + 'T00:00:00.000Z', end = addDays(to, 1) + 'T00:00:00.000Z';
  for (const r of await db.prepare("SELECT substr(created_at,1,10) d, COUNT(*) c, COALESCE(SUM(CASE WHEN status='COMPLETED' THEN total_cents ELSE 0 END),0) rev FROM orders WHERE created_at >= ? AND created_at < ? GROUP BY substr(created_at,1,10)").all(start, end)) {
    const row = map.get(r.d); if (row) { row.orders = r.c; row.revenue_cents = r.rev; }
  }
  for (const r of await db.prepare("SELECT substr(COALESCE(reviewed_at, created_at),1,10) d, COALESCE(SUM(amount_cents),0) amt FROM deposits WHERE status = 'APPROVED' AND COALESCE(reviewed_at, created_at) >= ? AND COALESCE(reviewed_at, created_at) < ? GROUP BY substr(COALESCE(reviewed_at, created_at),1,10)").all(start, end)) {
    const row = map.get(r.d); if (row) row.deposits_cents = r.amt;
  }
  for (const r of await db.prepare('SELECT substr(created_at,1,10) d, COUNT(*) c FROM users WHERE created_at >= ? AND created_at < ? GROUP BY substr(created_at,1,10)').all(start, end)) {
    const row = map.get(r.d); if (row) row.new_users = r.c;
  }
  return days.map((d) => map.get(d));
}

async function buildReport(db, range) {
  const { from, to, fromIso, toExclusiveIso } = range;
  const daily = await buildDaily(db, from, to);
  const rev = await db.prepare("SELECT COALESCE(SUM(total_cents),0) s, COUNT(*) c FROM orders WHERE status = 'COMPLETED' AND created_at >= ? AND created_at < ?").get(fromIso, toExclusiveIso);
  const ordersAll = (await db.prepare('SELECT COUNT(*) c FROM orders WHERE created_at >= ? AND created_at < ?').get(fromIso, toExclusiveIso)).c;
  const refunds = await db.prepare("SELECT COALESCE(SUM(total_cents),0) s, COUNT(*) c FROM orders WHERE status = 'REFUNDED' AND created_at >= ? AND created_at < ?").get(fromIso, toExclusiveIso);
  const deposits = await db.prepare("SELECT COALESCE(SUM(amount_cents),0) s, COUNT(*) c FROM deposits WHERE status = 'APPROVED' AND COALESCE(reviewed_at, created_at) >= ? AND COALESCE(reviewed_at, created_at) < ?").get(fromIso, toExclusiveIso);
  const newUsers = (await db.prepare('SELECT COUNT(*) c FROM users WHERE created_at >= ? AND created_at < ?').get(fromIso, toExclusiveIso)).c;
  const pending = await db.prepare("SELECT COUNT(*) c, COALESCE(SUM(amount_cents),0) s FROM deposits WHERE status = 'PENDING'").get();
  const byNetwork = await db.prepare("SELECT network, COUNT(*) count, COALESCE(SUM(amount_cents),0) amount_cents FROM deposits WHERE status = 'APPROVED' AND COALESCE(reviewed_at, created_at) >= ? AND COALESCE(reviewed_at, created_at) < ? GROUP BY network ORDER BY amount_cents DESC").all(fromIso, toExclusiveIso);
  const cards = {
    revenue_cents: rev.s, completed_orders: rev.c, orders_count: ordersAll,
    refunds_cents: refunds.s, refunds_count: refunds.c,
    avg_order_cents: rev.c ? Math.round(rev.s / rev.c) : 0,
    deposits_cents: deposits.s, deposits_count: deposits.c,
    new_users_count: newUsers,
    pending_deposits_count: pending.c, pending_deposits_cents: pending.s
  };
  return { range: { preset: range.preset, from, to }, cards, series: daily, by_network: byNetwork, daily, generated_at: new Date().toISOString() };
}

function makeReportsRouter({ db }) {
  const router = express.Router();

  router.get('/overview', wrap(async (req, res) => {
    const today = isoDay(new Date());
    const todayStart = today + 'T00:00:00.000Z', tomorrow = addDays(today, 1) + 'T00:00:00.000Z';
    const revAll = await db.prepare("SELECT COALESCE(SUM(total_cents),0) s, COUNT(*) c FROM orders WHERE status = 'COMPLETED'").get();
    const revToday = await db.prepare("SELECT COALESCE(SUM(total_cents),0) s, COUNT(*) c FROM orders WHERE status = 'COMPLETED' AND created_at >= ? AND created_at < ?").get(todayStart, tomorrow);
    const ordersToday = (await db.prepare('SELECT COUNT(*) c FROM orders WHERE created_at >= ? AND created_at < ?').get(todayStart, tomorrow)).c;
    const depApproved = await db.prepare("SELECT COALESCE(SUM(amount_cents),0) s, COUNT(*) c FROM deposits WHERE status = 'APPROVED'").get();
    const depPending = await db.prepare("SELECT COUNT(*) c, COALESCE(SUM(amount_cents),0) s FROM deposits WHERE status = 'PENDING'").get();
    const users = (await db.prepare('SELECT COUNT(*) c FROM users').get()).c;
    const pendingUsers = (await db.prepare("SELECT COUNT(*) c FROM users WHERE status = 'PENDING'").get()).c;
    const products = await db.prepare(`
      SELECT p.id, p.name, p.slug, p.emoji, p.image_url, p.price_cents, p.discount_percent, c.name AS category_name,
        (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') AS stock,
        (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'HOLD') AS hold_count
      FROM products p JOIN categories c ON c.id = p.category_id WHERE p.is_active = 1
    `).all();
    const lowStock = products.filter((p) => p.stock <= 2).sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name)).slice(0, 8);
    // PostgreSQL does not allow a SELECT alias in WHERE, so the units count is repeated inline.
    const topSelling = await db.prepare(`
      SELECT p.id, p.name, p.emoji, p.image_url, p.slug,
        (SELECT COUNT(*) FROM order_keys ok JOIN orders o ON o.id = ok.order_id WHERE o.product_id = p.id AND o.status = 'COMPLETED') AS units,
        COALESCE((SELECT SUM(o.total_cents) FROM orders o WHERE o.product_id = p.id AND o.status = 'COMPLETED'), 0) AS revenue_cents
      FROM products p
      WHERE (SELECT COUNT(*) FROM order_keys ok JOIN orders o ON o.id = ok.order_id WHERE o.product_id = p.id AND o.status = 'COMPLETED') > 0
      ORDER BY units DESC, revenue_cents DESC LIMIT 5
    `).all();
    const slowMoving = await db.prepare(`
      SELECT p.id, p.name, p.emoji, p.image_url, p.slug, p.is_active,
        (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') AS stock,
        (SELECT COUNT(*) FROM order_keys ok JOIN orders o ON o.id = ok.order_id WHERE o.product_id = p.id AND o.status = 'COMPLETED') AS units_sold
      FROM products p ORDER BY units_sold ASC, stock DESC, p.created_at ASC LIMIT 5
    `).all();
    const unreadTickets = (await db.prepare("SELECT COUNT(DISTINCT t.id) c FROM tickets t JOIN ticket_messages m ON m.ticket_id = t.id WHERE m.read_by_admin = 0 AND m.role != 'ADMIN'").get()).c + await adminUnreadChatThreadCount(db);
    res.json({
      cards: {
        total_revenue_cents: revAll.s, total_orders: revAll.c, today_revenue_cents: revToday.s, today_orders: revToday.c, orders_today_all: ordersToday,
        approved_deposits_cents: depApproved.s, approved_deposits_count: depApproved.c,
        pending_deposits_count: depPending.c, pending_deposits_cents: depPending.s,
        total_users: users, pending_users_count: pendingUsers, active_products: products.length,
        out_of_stock_count: products.filter((p) => p.stock === 0).length, low_stock_count: products.filter((p) => p.stock <= 2).length,
        unread_tickets: unreadTickets
      },
      low_stock: lowStock.map((p) => ({ ...p, emoji: p.emoji, final_cents: Math.round(p.price_cents * (100 - p.discount_percent) / 100) })),
      top_selling: topSelling, slow_moving: slowMoving
    });
  }));

  router.get('/reports', wrap(async (req, res) => {
    res.json(await buildReport(db, parseRange(req.query || {})));
  }));

  router.get('/reports/export', wrap(async (req, res) => {
    const range = parseRange(req.query || {});
    const report = await buildReport(db, range);
    const csv = toCsv(['Date', 'Orders', 'Revenue (USD)', 'Approved Deposits (USD)', 'New Users'],
      report.daily.map((d) => [d.date, d.orders, (d.revenue_cents / 100).toFixed(2), (d.deposits_cents / 100).toFixed(2), d.new_users]));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="accspoint-report-' + range.from + '-to-' + range.to + '.csv"');
    res.send(csv);
  }));

  return router;
}

module.exports = { makeReportsRouter, parseRange, buildReport, addDays };

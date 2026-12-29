'use strict';
const express = require('express');
const { makeReportsRouter } = require('./reports');
const { makeCatalogRouter } = require('./catalog');
const { makeCommerceRouter } = require('./commerce');
const { makeCommunityRouter } = require('./community');
const { makeSystemRouter } = require('./system');
const { makeDealsRouter } = require('./deals');
const { adminUnreadChatThreadCount } = require('../../lib/chat');
const { wrap } = require('../../lib/util');

// All routes mounted here are protected by auth.requireAdmin at the mount point in server.js.
function makeAdminRouter(ctx) {
  const router = express.Router();
  router.get('/summary', wrap(async (req, res) => {
    const db = ctx.db;
    const count = async (sql) => (await db.prepare(sql).get()).c;
    const unreadChatThreads = await adminUnreadChatThreadCount(db);
    res.json({
      pending_users: await count("SELECT COUNT(*) c FROM users WHERE status = 'PENDING'"),
      pending_deposits: await count("SELECT COUNT(*) c FROM deposits WHERE status = 'PENDING'"),
      unread_tickets: await count("SELECT COUNT(DISTINCT t.id) c FROM tickets t JOIN ticket_messages m ON m.ticket_id = t.id WHERE m.role != 'ADMIN' AND m.read_by_admin = 0") + unreadChatThreads,
      unread_chat_threads: unreadChatThreads,
      low_stock: await count("SELECT COUNT(*) c FROM products p WHERE p.is_active = 1 AND (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') <= 2"),
      require_manual_approval: (await ctx.settings.get('require_manual_approval')) !== '0',
      total_users: await count('SELECT COUNT(*) c FROM users'),
      out_of_stock: await count("SELECT COUNT(*) c FROM products p WHERE p.is_active = 1 AND (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') = 0")
    });
  }));
  router.use(makeReportsRouter(ctx));
  router.use(makeCatalogRouter(ctx));
  router.use(makeCommerceRouter(ctx));
  router.use(makeDealsRouter(ctx));
  router.use(makeCommunityRouter(ctx));
  router.use(makeSystemRouter(ctx));
  return router;
}

module.exports = { makeAdminRouter };

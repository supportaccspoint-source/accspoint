'use strict';
const express = require('express');
const { makeReportsRouter } = require('./reports');
const { makeCatalogRouter } = require('./catalog');
const { makeCommerceRouter } = require('./commerce');
const { makeCommunityRouter } = require('./community');
const { makeSystemRouter } = require('./system');
const { makeDealsRouter } = require('./deals');
const { adminUnreadChatThreadCount } = require('../../lib/chat');

// All routes mounted here are protected by auth.requireAdmin at the mount point in server.js.
function makeAdminRouter(ctx) {
  const router = express.Router();
  router.get('/summary', (req, res) => {
    const db = ctx.db;
    const count = (sql) => db.prepare(sql).get().c;
    res.json({
      pending_users: count("SELECT COUNT(*) c FROM users WHERE status = 'PENDING'"),
      pending_deposits: count("SELECT COUNT(*) c FROM deposits WHERE status = 'PENDING'"),
      unread_tickets: count("SELECT COUNT(DISTINCT t.id) c FROM tickets t JOIN ticket_messages m ON m.ticket_id = t.id WHERE m.role != 'ADMIN' AND m.read_by_admin = 0") + adminUnreadChatThreadCount(db),
      unread_chat_threads: adminUnreadChatThreadCount(db),
      low_stock: count("SELECT COUNT(*) c FROM products p WHERE p.is_active = 1 AND (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') <= 2"),
      require_manual_approval: ctx.settings.get('require_manual_approval') !== '0',
      total_users: count('SELECT COUNT(*) c FROM users'),
      out_of_stock: count("SELECT COUNT(*) c FROM products p WHERE p.is_active = 1 AND (SELECT COUNT(*) FROM product_keys k WHERE k.product_id = p.id AND k.status = 'UNSOLD') = 0")
    });
  });
  router.use(makeReportsRouter(ctx));
  router.use(makeCatalogRouter(ctx));
  router.use(makeCommerceRouter(ctx));
  router.use(makeDealsRouter(ctx));
  router.use(makeCommunityRouter(ctx));
  router.use(makeSystemRouter(ctx));
  return router;
}

module.exports = { makeAdminRouter };

'use strict';
const express = require('express');
const { makeChat, makeChatMessageLimiter, guestTokenFromRequest } = require('../lib/chat');
const { wrap, clientIp } = require('../lib/util');

function makeChatRouter({ db }) {
  const router = express.Router();
  const chat = makeChat(db);
  const messageLimiter = makeChatMessageLimiter({ windowMs: 30000, limit: 5 });

  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  function currentUser(req) {
    if (!req.user) return null;
    if (req.user.status === 'BANNED') return null;
    return req.user;
  }
  function tokenOf(req) {
    return guestTokenFromRequest(req, req.body || {});
  }

  // Guest bootstrap: creates a thread + exact greeting on first visit; returns existing thread on reload.
  // Registered bootstrap: returns/creates the user's single thread (first active session gets the approved greeting).
  router.get('/bootstrap', wrap((req, res) => {
    const user = currentUser(req);
    if (user) return res.json(chat.bootstrapUser(user));
    res.json(chat.bootstrapGuest(tokenOf(req)));
  }));

  router.get('/status', wrap((req, res) => {
    const user = currentUser(req);
    if (user) return res.json(chat.statusUser(user));
    res.json(chat.statusGuest(tokenOf(req)));
  }));

  router.get('/messages', wrap((req, res) => {
    const user = currentUser(req);
    const after = parseInt(req.query.after, 10) || 0;
    const thread = chat.resolveCustomerThread(user, tokenOf(req));
    res.json(chat.customerPayload(thread, { after: after }));
  }));

  router.post('/messages', wrap((req, res, next) => {
    try {
      const user = currentUser(req);
      const token = tokenOf(req);
      const body = (req.body || {}).body;
      // Validate identity + body before consuming a rate-limit slot.
      const thread = chat.resolveCustomerThread(user, token);
      chat.cleanChatBody(body);
      const identity = user ? 'user:' + user.id : 'token:' + thread.thread_token;
      const gate = messageLimiter(identity + '|' + clientIp(req));
      if (!gate.allowed) {
        res.set('Retry-After', String(Math.ceil(gate.retry_after_ms / 1000) || 1));
        return res.status(429).json({ error: 'Too many messages. Please wait a few seconds and try again.', retry_after_ms: gate.retry_after_ms });
      }
      const payload = chat.sendCustomerMessage({ user: user, token: token, body: body });
      res.status(201).json(payload);
    } catch (e) { next(e); }
  }));

  router.post('/read', wrap((req, res) => {
    const user = currentUser(req);
    const thread = chat.resolveCustomerThread(user, tokenOf(req));
    let lastRead;
    if (user) lastRead = chat.markRead(thread.id, 'USER', String(user.id));
    else lastRead = chat.markRead(thread.id, 'GUEST', thread.thread_token);
    res.json({ unread: 0, last_read_message_id: lastRead });
  }));

  router.patch('/guest', wrap((req, res) => {
    const user = currentUser(req);
    if (user) return res.status(400).json({ error: 'Guest profile is only available to guest chats.' });
    const payload = chat.updateGuestProfile(tokenOf(req), req.body || {});
    res.json(payload);
  }));

  return router;
}

module.exports = { makeChatRouter };

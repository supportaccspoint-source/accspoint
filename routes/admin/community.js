'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const { audit } = require('../../lib/audit');
const { notify } = require('../../lib/pricing');
const { getNotice, upsertNotice } = require('../../lib/settings');
const { HttpError, nowIso, slugify, cleanStr, escapeLike, toCents, pageParams, pageMeta, parseBool } = require('../../lib/util');
const { makeChat, cleanChatBody, adminUnreadChatThreadCount } = require('../../lib/chat');

function safeImageUrl(v) {
  const s = cleanStr(v, 500);
  if (!s) return '';
  if (/^\/uploads\/[A-Za-z0-9_.-]+$/.test(s)) return s;
  if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) return s;
  throw new HttpError(400, 'Image must be an uploaded file or a valid http(s) URL.');
}
function safeLinkUrl(v) {
  const s = cleanStr(v, 500);
  if (!s) return '';
  if (/^#[A-Za-z0-9_-]+$/.test(s)) return s;
  if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) return s;
  if (/^\/(?!\/)[^\s"'<>]*$/.test(s)) return s;
  if (/^mailto:[^\s"'<>]+$/i.test(s)) return s;
  throw new HttpError(400, 'Link must start with #, /, http(s):// or mailto:.');
}

function dumpAdminUser(u) {
  return { id: u.id, name: u.name, username: u.username || '', email: u.email, role: u.role, provider: u.provider, status: u.status, muted: !!u.muted, balance_cents: u.balance_cents, two_factor: !!u.two_factor, created_at: u.created_at, updated_at: u.updated_at, orders_count: u.orders_count !== undefined ? u.orders_count : undefined, deposits_count: u.deposits_count !== undefined ? u.deposits_count : undefined };
}

function makeCommunityRouter({ db, settings }) {
  const router = express.Router();
  const adminId = (req) => req.user.id;
  const chat = makeChat(db);

  // ======================= USERS =======================
  router.get('/users', (req, res) => {
    const q = req.query || {};
    const { page, limit, offset } = pageParams(q, 10, 100);
    const where = ['1=1'];
    const params = [];
    const search = cleanStr(q.search, 100);
    if (search) {
      const l = '%' + escapeLike(search) + '%';
      where.push("(u.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\')");
      params.push(l, l, l);
    }
    const status = String(q.status || 'ALL').toUpperCase();
    if (['ACTIVE', 'PENDING', 'BANNED'].includes(status)) { where.push('u.status = ?'); params.push(status); }
    const provider = String(q.provider || 'ALL').toUpperCase();
    if (['EMAIL', 'GOOGLE'].includes(provider)) { where.push('u.provider = ?'); params.push(provider); }
    const role = String(q.role || 'ALL').toUpperCase();
    if (['BUYER', 'SUPER_ADMIN'].includes(role)) { where.push('u.role = ?'); params.push(role); }
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = db.prepare('SELECT COUNT(*) c FROM users u ' + whereSql).get(...params).c;
    const rows = db.prepare(`SELECT u.*,
        (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS orders_count,
        (SELECT COUNT(*) FROM deposits d WHERE d.user_id = u.id) AS deposits_count
      FROM users u ` + whereSql + ' ORDER BY CASE u.status WHEN \'PENDING\' THEN 0 ELSE 1 END, u.created_at DESC, u.id DESC LIMIT ? OFFSET ?').all(...params, limit, offset);
    const stats = db.prepare("SELECT COUNT(*) total, SUM(CASE WHEN status='ACTIVE' THEN 1 ELSE 0 END) active, SUM(CASE WHEN status='PENDING' THEN 1 ELSE 0 END) pending, SUM(CASE WHEN status='BANNED' THEN 1 ELSE 0 END) banned, SUM(CASE WHEN muted=1 THEN 1 ELSE 0 END) muted FROM users").get();
    const pendingUsers = db.prepare("SELECT id, name, email, created_at FROM users WHERE status = 'PENDING' ORDER BY created_at ASC LIMIT 5").all();
    res.json({ users: rows.map(dumpAdminUser), pagination: pageMeta(total, page, limit), stats, pending_users: pendingUsers, require_manual_approval: settings.get('require_manual_approval') !== '0' });
  });

  function adminUserRow(id) {
    return db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) orders_count, (SELECT COUNT(*) FROM deposits d WHERE d.user_id = u.id) deposits_count FROM users u WHERE u.id = ?`).get(id);
  }

  router.post('/users/:id/approve', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!u) throw new HttpError(404, 'User not found.');
      if (u.status !== 'PENDING') throw new HttpError(409, 'This user is not pending approval (current status: ' + u.status + ').');
      const now = nowIso();
      db.prepare("UPDATE users SET status = 'ACTIVE', updated_at = ? WHERE id = ?").run(now, id);
      notify(db, id, 'ACCOUNT', 'Your account has been approved', 'Welcome to AccsPoint! You can now top up your wallet, place orders and bid in auctions.', '/dashboard');
      // Live chat: approved accounts receive the exact congratulatory greeting (unread 1) on first chat open.
      try { chat.addApprovedGreeting({ id: u.id, name: u.name, email: u.email }); } catch (e) { console.error('[chat] approval greeting failed:', e && e.message || e); }
      audit(db, req, 'USER_APPROVE', { target: u.email, details: { user_id: id, name: u.name } });
      res.json({ user: dumpAdminUser(adminUserRow(id)), message: u.name + ' approved and notified.' });
    } catch (e) { next(e); }
  });

  router.post('/users/:id/mute', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!u) throw new HttpError(404, 'User not found.');
      if (id === adminId(req)) throw new HttpError(400, 'You cannot mute your own account.');
      const muted = parseBool((req.body || {}).muted) ? 1 : 0;
      db.prepare('UPDATE users SET muted = ?, updated_at = ? WHERE id = ?').run(muted, nowIso(), id);
      audit(db, req, muted ? 'USER_MUTE' : 'USER_UNMUTE', { target: u.email, details: { user_id: id } });
      res.json({ user: dumpAdminUser(adminUserRow(id)), message: u.name + (muted ? ' muted (support tickets disabled).' : ' unmuted.') });
    } catch (e) { next(e); }
  });

  router.post('/users/:id/ban', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!u) throw new HttpError(404, 'User not found.');
      if (id === adminId(req)) throw new HttpError(400, 'You cannot ban your own account.');
      const banned = parseBool((req.body || {}).banned);
      if (banned && u.role === 'SUPER_ADMIN') {
        const admins = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'").get().c;
        if (admins <= 1) throw new HttpError(409, 'Cannot ban the last active administrator.');
      }
      const now = nowIso();
      db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(banned ? 'BANNED' : 'ACTIVE', now, id);
      if (banned) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      else notify(db, id, 'ACCOUNT', 'Your account has been reinstated', 'Your AccsPoint account is active again. You can sign in and use your wallet normally.', '/dashboard');
      audit(db, req, banned ? 'USER_BAN' : 'USER_UNBAN', { target: u.email, details: { user_id: id, reason: cleanStr((req.body || {}).reason, 300) } });
      res.json({ user: dumpAdminUser(adminUserRow(id)), message: u.name + (banned ? ' has been banned and signed out.' : ' has been unbanned.') });
    } catch (e) { next(e); }
  });

  // Direct Contact: resolve (lazily creating) the user's live chat thread so any admin screen
  // can jump straight into the same conversation the Support Console shows.
  router.post('/users/:id/chat-thread', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!u) throw new HttpError(404, 'User not found.');
      if (u.role === 'SUPER_ADMIN') throw new HttpError(400, 'Administrator accounts have no customer chat thread.');
      const thread = chat.ensureRegisteredThread(u);
      res.json({ thread_id: thread.id, key: 'chat:' + thread.id, status: thread.status });
    } catch (e) { next(e); }
  });

  router.put('/users/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      if (!u) throw new HttpError(404, 'User not found.');
      const b = req.body || {};
      const name = b.name !== undefined ? cleanStr(b.name, 80) : u.name;
      if (name.length < 2) throw new HttpError(400, 'Name must be at least 2 characters.');
      let username = b.username !== undefined ? cleanStr(b.username, 24).toLowerCase() : u.username;
      if (username && !/^[a-z0-9_]{3,24}$/.test(username)) throw new HttpError(400, 'Username must be 3–24 characters (letters, numbers, underscores).');
      const email = b.email !== undefined ? cleanStr(b.email, 190).toLowerCase() : u.email;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
      if (db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND id != ?').get(email, id)) throw new HttpError(409, 'Another user already uses that email.');
      const role = b.role !== undefined ? String(b.role).toUpperCase() : u.role;
      if (!['BUYER', 'SUPER_ADMIN'].includes(role)) throw new HttpError(400, 'Role must be BUYER or SUPER_ADMIN.');
      if (u.role === 'SUPER_ADMIN' && role !== 'SUPER_ADMIN') {
        if (id === adminId(req)) throw new HttpError(400, 'You cannot remove your own administrator role.');
        const admins = db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'").get().c;
        if (admins <= 1) throw new HttpError(409, 'Cannot demote the last active administrator.');
      }
      let balanceCents = u.balance_cents;
      if (b.balance !== undefined && b.balance !== null && b.balance !== '') {
        balanceCents = toCents(b.balance, { allowZero: true });
        if (!Number.isFinite(balanceCents) || balanceCents < 0) throw new HttpError(400, 'Wallet balance must be a valid amount of 0 or more.');
        if (balanceCents > 100000000000) throw new HttpError(400, 'Wallet balance is too large.');
      }
      let passwordHash = u.password_hash;
      let passwordChanged = false;
      if (b.newPassword) {
        const np = String(b.newPassword);
        if (np.length < 8 || np.length > 128) throw new HttpError(400, 'New password must be between 8 and 128 characters.');
        if (!/[A-Za-z]/.test(np) || !/\d/.test(np)) throw new HttpError(400, 'New password must include at least one letter and one number.');
        passwordHash = bcrypt.hashSync(np, 10); passwordChanged = true;
      }
      const now = nowIso();
      const tx = db.transaction(() => {
        db.prepare('UPDATE users SET name=?, username=?, email=?, role=?, balance_cents=?, password_hash=?, updated_at=? WHERE id=?').run(name, username || null, email, role, balanceCents, passwordHash, now, id);
        if (passwordChanged) db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(id, req.sessionRow ? req.sessionRow.id : 0);
        if (balanceCents !== u.balance_cents) {
          const diff = balanceCents - u.balance_cents;
          notify(db, id, 'WALLET', 'Wallet balance adjusted by support', (diff > 0 ? '+' : '-') + '$' + (Math.abs(diff) / 100).toFixed(2) + ' — your new balance is $' + (balanceCents / 100).toFixed(2) + '.', '/dashboard?tab=overview');
        }
        const changed = [];
        if (name !== u.name) changed.push('name');
        if ((username || '') !== (u.username || '')) changed.push('username');
        if (email !== u.email) changed.push('email');
        if (role !== u.role) changed.push('role');
        if (balanceCents !== u.balance_cents) changed.push('balance');
        if (passwordChanged) changed.push('password');
        audit(db, req, 'USER_UPDATE', { target: email, details: { user_id: id, changed, old_balance_cents: u.balance_cents, new_balance_cents: balanceCents, old_role: u.role, new_role: role } });
      });
      tx();
      res.json({ user: dumpAdminUser(adminUserRow(id)), message: 'User ' + name + ' updated.' });
    } catch (e) { next(e); }
  });

  // ======================= SUPPORT CONSOLE =======================
  const ticketAgg = `SELECT t.*, u.name AS user_name,
      (SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id) AS message_count,
      (SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id AND m.role != 'ADMIN' AND m.read_by_admin = 0) AS unread_count,
      (SELECT m.body FROM ticket_messages m WHERE m.ticket_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message,
      (SELECT m.created_at FROM ticket_messages m WHERE m.ticket_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_at
    FROM tickets t LEFT JOIN users u ON u.id = t.user_id `;

  function ticketUnreadTotal() {
    return db.prepare("SELECT COUNT(DISTINCT t.id) c FROM tickets t JOIN ticket_messages m ON m.ticket_id = t.id WHERE m.role != 'ADMIN' AND m.read_by_admin = 0").get().c;
  }
  // Combined inbox unread = unread tickets + chat threads with unread customer messages.
  function supportUnreadTotal() { return ticketUnreadTotal() + adminUnreadChatThreadCount(db); }

  function adminTicket(id) {
    const t = db.prepare(ticketAgg + ' WHERE t.id = ?').get(id);
    if (!t) return null;
    const messages = db.prepare('SELECT id, ticket_id, sender_id, sender_name, role, body, read_by_admin, read_by_user, created_at FROM ticket_messages WHERE ticket_id = ? ORDER BY created_at ASC, id ASC').all(id);
    let account = null;
    if (t.user_id) {
      const u = db.prepare('SELECT id, name, email, status, muted, balance_cents, role, created_at FROM users WHERE id = ?').get(t.user_id);
      if (u) account = { ...u, muted: !!u.muted };
    }
    return { ...t, messages, account };
  }

  router.get('/support/tickets', (req, res) => {
    const q = req.query || {};
    const { page, limit, offset } = pageParams(q, 15, 100);
    const where = ['1=1'];
    const params = [];
    const search = cleanStr(q.search, 100);
    if (search) {
      const l = '%' + escapeLike(search) + '%';
      where.push("(t.ticket_code LIKE ? ESCAPE '\\' OR t.subject LIKE ? ESCAPE '\\' OR t.email LIKE ? ESCAPE '\\')");
      params.push(l, l, l);
    }
    const status = String(q.status || 'ALL').toUpperCase();
    if (['OPEN', 'PROCESSING', 'RESOLVED', 'CLOSED'].includes(status)) { where.push('t.status = ?'); params.push(status); }
    const type = String(q.type || 'ALL').toUpperCase();
    if (['REGISTERED', 'GUEST'].includes(type)) { where.push('t.type = ?'); params.push(type); }
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = db.prepare('SELECT COUNT(*) c FROM tickets t ' + whereSql).get(...params).c;
    const rows = db.prepare(ticketAgg + ' ' + whereSql + " ORDER BY (SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id AND m.role != 'ADMIN' AND m.read_by_admin = 0) DESC, COALESCE(t.updated_at, t.created_at) DESC, t.id DESC LIMIT ? OFFSET ?").all(...params, limit, offset);
    const counts = db.prepare("SELECT COUNT(*) total, SUM(CASE WHEN status='OPEN' THEN 1 ELSE 0 END) open, SUM(CASE WHEN status='PROCESSING' THEN 1 ELSE 0 END) processing, SUM(CASE WHEN status='RESOLVED' THEN 1 ELSE 0 END) resolved, SUM(CASE WHEN status='CLOSED' THEN 1 ELSE 0 END) closed FROM tickets").get();
    res.json({ tickets: rows.map((t) => ({ ...t, last_message: t.last_message ? String(t.last_message).slice(0, 140) : '' })), pagination: pageMeta(total, page, limit), counts: { ...counts, unread_total: supportUnreadTotal() } });
  });

  router.get('/support/tickets/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const exists = db.prepare('SELECT id FROM tickets WHERE id = ?').get(id);
      if (!exists) throw new HttpError(404, 'Ticket not found.');
      db.prepare("UPDATE ticket_messages SET read_by_admin = 1 WHERE ticket_id = ? AND role != 'ADMIN'").run(id);
      res.json({ ticket: adminTicket(id), unread_total: supportUnreadTotal() });
    } catch (e) { next(e); }
  });

  router.post('/support/tickets/:id/messages', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const t = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
      if (!t) throw new HttpError(404, 'Ticket not found.');
      const message = cleanStr((req.body || {}).message, 4000);
      if (message.length < 1) throw new HttpError(400, 'Write a reply first.');
      const now = nowIso();
      const tx = db.transaction(() => {
        db.prepare("INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, role, body, read_by_admin, read_by_user, created_at) VALUES (?,?,?,'ADMIN',?,1,0,?)").run(id, adminId(req), req.user.name || 'Support', message, now);
        db.prepare("UPDATE ticket_messages SET read_by_admin = 1 WHERE ticket_id = ? AND role != 'ADMIN'").run(id);
        db.prepare("UPDATE tickets SET status = 'PROCESSING', updated_at = ? WHERE id = ?").run(now, id);
        if (t.user_id) {
          notify(db, t.user_id, 'SUPPORT', 'Support replied to ' + t.ticket_code, message.slice(0, 180), '/dashboard');
        }
        audit(db, req, 'TICKET_REPLY', { target: t.ticket_code, details: { ticket_id: id, type: t.type } });
      });
      tx();
      res.status(201).json({ ticket: adminTicket(id), unread_total: supportUnreadTotal(), message: 'Reply sent.' });
    } catch (e) { next(e); }
  });

  router.post('/support/tickets/:id/status', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const t = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
      if (!t) throw new HttpError(404, 'Ticket not found.');
      const status = String((req.body || {}).status || '').toUpperCase();
      if (!['OPEN', 'PROCESSING', 'RESOLVED', 'CLOSED'].includes(status)) throw new HttpError(400, 'Invalid ticket status.');
      db.prepare('UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?').run(status, nowIso(), id);
      if (t.user_id && (status === 'RESOLVED' || status === 'CLOSED')) {
        notify(db, t.user_id, 'SUPPORT', 'Ticket ' + t.ticket_code + ' marked ' + status.toLowerCase(), 'Subject: ' + t.subject, '/dashboard');
      }
      audit(db, req, 'TICKET_STATUS', { target: t.ticket_code, details: { from: t.status, to: status } });
      res.json({ ticket: adminTicket(id), message: 'Ticket ' + t.ticket_code + ' marked ' + status + '.' });
    } catch (e) { next(e); }
  });


  // ---------- Live chat (merged into the Support Console) ----------
  function adminChatThread(id) {
    const t = chat.getThread(id);
    if (!t) return null;
    const info = chat.threadInfo(t);
    const messages = chat.listMessages(id, 0);
    let account = null;
    if (t.user_id) {
      const u = db.prepare('SELECT id, name, email, status, muted, balance_cents, role, created_at FROM users WHERE id = ?').get(t.user_id);
      if (u) account = { ...u, muted: !!u.muted };
    }
    return {
      ...info, kind: 'CHAT', code: t.user_type === 'GUEST' ? ('Guest #' + info.guest_code) : ('Account #' + t.user_id),
      messages: messages.map((m) => ({ ...m, role: m.sender_type === 'ADMIN' ? 'ADMIN' : (m.sender_type === 'SYSTEM' ? 'SYSTEM' : 'CUSTOMER') })),
      account, unread_count: chat.adminUnread(t.id)
    };
  }

  // Merged inbox: live chat threads + legacy support tickets, ordered by latest activity.
  router.get('/support/threads', (req, res) => {
    const q = req.query || {};
    const search = cleanStr(q.search, 100);
    const status = String(q.status || 'ALL').toUpperCase();
    const type = String(q.type || 'ALL').toUpperCase();
    const l = '%' + escapeLike(search) + '%';

    const chatWhere = ['1=1']; const chatParams = [];
    if (search) { chatWhere.push("(COALESCE(t.guest_name,'') LIKE ? ESCAPE '\\' OR COALESCE(t.guest_email,'') LIKE ? ESCAPE '\\' OR COALESCE(u.name,'') LIKE ? ESCAPE '\\' OR COALESCE(u.email,'') LIKE ? ESCAPE '\\' OR t.thread_token LIKE ? ESCAPE '\\')"); chatParams.push(l, l, l, l, l); }
    if (status === 'OPEN' || status === 'PROCESSING') chatWhere.push("t.status = 'OPEN'");
    else if (status === 'CLOSED' || status === 'RESOLVED') chatWhere.push("t.status = 'CLOSED'");
    if (type === 'GUEST') chatWhere.push("t.user_type = 'GUEST'");
    else if (type === 'REGISTERED') chatWhere.push("t.user_type = 'REGISTERED'");
    const chatRows = db.prepare(`SELECT t.*, u.name AS user_name, u.email AS user_email, u.status AS user_status,
        (SELECT COUNT(*) FROM chat_messages m WHERE m.thread_id = t.id) AS message_count,
        (SELECT m.body FROM chat_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_message,
        (SELECT m.sender_type FROM chat_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_sender_type
      FROM chat_threads t LEFT JOIN users u ON u.id = t.user_id WHERE ` + chatWhere.join(' AND ')).all(...chatParams);
    const chatItems = chatRows.map((t) => {
      const info = chat.threadInfo(t);
      return {
        key: 'chat:' + t.id, kind: 'CHAT', id: t.id,
        code: info.user_type === 'GUEST' ? ('Guest #' + info.guest_code) : ('Account #' + t.user_id),
        ticket_code: info.user_type === 'GUEST' ? ('Guest #' + info.guest_code) : ('Account #' + t.user_id),
        subject: info.user_type === 'GUEST' ? 'Live chat — guest' : 'Live chat — registered account',
        type: info.user_type, status: t.status, unread_count: chat.adminUnread(t.id),
        message_count: t.message_count, last_message: t.last_message ? String(t.last_message).slice(0, 140) : '',
        last_sender_type: t.last_sender_type || '', last_message_at: t.last_message_at, created_at: t.created_at,
        user_id: t.user_id || null, user_name: info.display_name, email: info.display_email,
        guest_code: info.guest_code, guest_name: info.guest_name, guest_email: info.guest_email, account_status: info.account_status
      };
    });

    const tWhere = ['1=1']; const tParams = [];
    if (search) { tWhere.push("(t.ticket_code LIKE ? ESCAPE '\\' OR t.subject LIKE ? ESCAPE '\\' OR t.email LIKE ? ESCAPE '\\' OR COALESCE(u.name,'') LIKE ? ESCAPE '\\')"); tParams.push(l, l, l, l); }
    if (['OPEN', 'PROCESSING', 'RESOLVED', 'CLOSED'].includes(status)) { tWhere.push('t.status = ?'); tParams.push(status); }
    else if (status === 'UNREAD') { tWhere.push("EXISTS (SELECT 1 FROM ticket_messages m WHERE m.ticket_id = t.id AND m.role != 'ADMIN' AND m.read_by_admin = 0)"); }
    if (type === 'GUEST' || type === 'REGISTERED') { tWhere.push('t.type = ?'); tParams.push(type); }
    const tRows = db.prepare(ticketAgg + ' WHERE ' + tWhere.join(' AND ')).all(...tParams);
    const ticketItems = tRows.map((t) => ({
      key: 'ticket:' + t.id, kind: 'TICKET', id: t.id, code: t.ticket_code, ticket_code: t.ticket_code,
      subject: t.subject, type: t.type, status: t.status, unread_count: t.unread_count || 0,
      message_count: t.message_count || 0, last_message: t.last_message ? String(t.last_message).slice(0, 140) : '',
      last_message_at: t.last_message_at || t.updated_at || t.created_at, created_at: t.created_at,
      user_id: t.user_id || null, user_name: t.user_name || t.email || 'Guest', email: t.email || ''
    }));
    let items = chatItems.concat(ticketItems);
    if (status === 'UNREAD') items = items.filter((i) => i.unread_count > 0);
    // Sorted strictly by latest activity across both live chats and tickets.
    items.sort((a, b) => {
      const ta = Date.parse(a.last_message_at || a.created_at || 0) || 0, tb = Date.parse(b.last_message_at || b.created_at || 0) || 0;
      if (tb !== ta) return tb - ta;
      return b.id - a.id;
    });
    const chatStatus = db.prepare("SELECT COUNT(*) total, SUM(CASE WHEN status='OPEN' THEN 1 ELSE 0 END) open, SUM(CASE WHEN status='CLOSED' THEN 1 ELSE 0 END) closed FROM chat_threads").get();
    const ticketStatus = db.prepare("SELECT COUNT(*) total, SUM(CASE WHEN status='OPEN' THEN 1 ELSE 0 END) open, SUM(CASE WHEN status='PROCESSING' THEN 1 ELSE 0 END) processing, SUM(CASE WHEN status='RESOLVED' THEN 1 ELSE 0 END) resolved, SUM(CASE WHEN status='CLOSED' THEN 1 ELSE 0 END) closed FROM tickets").get();
    const counts = {
      total: (chatStatus.total || 0) + (ticketStatus.total || 0),
      open: (chatStatus.open || 0) + (ticketStatus.open || 0),
      processing: ticketStatus.processing || 0,
      resolved: ticketStatus.resolved || 0,
      closed: (chatStatus.closed || 0) + (ticketStatus.closed || 0),
      chat_total: chatStatus.total || 0, ticket_total: ticketStatus.total || 0,
      unread_total: supportUnreadTotal()
    };
    res.json({ items, tickets: ticketItems, threads: chatItems, counts, unread_total: counts.unread_total, server_time: nowIso() });
  });

  router.get('/support/threads/:key', (req, res, next) => {
    try {
      const raw = String(req.params.key || '');
      const m = /^(chat|ticket):(\d+)$/.exec(raw);
      const kind = m ? m[1] : 'ticket';
      const id = m ? Number(m[2]) : Number(raw);
      if (!Number.isFinite(id) || id <= 0) throw new HttpError(404, 'Conversation not found.');
      if (kind === 'chat') {
        const exists = db.prepare('SELECT id FROM chat_threads WHERE id = ?').get(id);
        if (!exists) throw new HttpError(404, 'Conversation not found.');
        chat.markRead(id, 'ADMIN', 'admin');
        return res.json({ kind: 'CHAT', chat: adminChatThread(id), thread: adminChatThread(id), unread_total: supportUnreadTotal() });
      }
      const exists = db.prepare('SELECT id FROM tickets WHERE id = ?').get(id);
      if (!exists) throw new HttpError(404, 'Ticket not found.');
      db.prepare("UPDATE ticket_messages SET read_by_admin = 1 WHERE ticket_id = ? AND role != 'ADMIN'").run(id);
      res.json({ kind: 'TICKET', ticket: adminTicket(id), unread_total: supportUnreadTotal() });
    } catch (e) { next(e); }
  });

  // Poll the merged inbox for new replies without marking anything read.
  router.get('/support/threads-feed', (req, res) => {
    const rows = db.prepare("SELECT t.id, t.user_type, t.status, t.last_message_at, (SELECT COALESCE(MAX(m.id),0) FROM chat_messages m WHERE m.thread_id = t.id) AS last_message_id FROM chat_threads t ORDER BY t.last_message_at DESC").all();
    res.json({ threads: rows, unread_total: supportUnreadTotal(), server_time: nowIso() });
  });

  router.post('/support/chat/:id/messages', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const t = db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(id);
      if (!t) throw new HttpError(404, 'Conversation not found.');
      const body = cleanChatBody((req.body || {}).message !== undefined ? (req.body || {}).message : (req.body || {}).body);
      const now = nowIso();
      const saved = chat.addMessage(id, 'ADMIN', req.user.name || 'AccsPoint Support', body, now);
      db.prepare("UPDATE chat_threads SET status = 'OPEN' WHERE id = ?").run(id);
      chat.markRead(id, 'ADMIN', 'admin', saved.id);
      if (t.user_id) notify(db, t.user_id, 'SUPPORT', 'AccsPoint Support replied', body.slice(0, 180), '/dashboard');
      audit(db, req, 'CHAT_REPLY', { target: 'CHAT:' + id, details: { user_type: t.user_type, user_id: t.user_id || null } });
      res.status(201).json({ kind: 'CHAT', chat: adminChatThread(id), thread: adminChatThread(id), unread_total: supportUnreadTotal(), message: 'Reply sent.' });
    } catch (e) { next(e); }
  });

  router.post('/support/chat/:id/status', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const t = db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(id);
      if (!t) throw new HttpError(404, 'Conversation not found.');
      const status = String((req.body || {}).status || '').toUpperCase();
      if (!['OPEN', 'CLOSED'].includes(status)) throw new HttpError(400, 'Chat status must be OPEN or CLOSED.');
      db.prepare('UPDATE chat_threads SET status = ? WHERE id = ?').run(status, id);
      chat.markRead(id, 'ADMIN', 'admin');
      if (t.user_id && status === 'CLOSED') notify(db, t.user_id, 'SUPPORT', 'Support chat closed', 'Your support conversation was marked resolved. Reply any time to reopen it.', '/dashboard');
      audit(db, req, 'CHAT_STATUS', { target: 'CHAT:' + id, details: { from: t.status, to: status } });
      res.json({ kind: 'CHAT', chat: adminChatThread(id), thread: adminChatThread(id), unread_total: supportUnreadTotal(), message: 'Conversation ' + (status === 'CLOSED' ? 'closed.' : 'reopened.') });
    } catch (e) { next(e); }
  });

  // ======================= BLOG CMS =======================
  function blogPayload(body, existing) {
    const b = body || {};
    const title = cleanStr(b.title, 200);
    if (title.length < 3) throw new HttpError(400, 'Title must be at least 3 characters.');
    let slug = slugify(b.slug || title).slice(0, 100);
    if (slug.length < 2) throw new HttpError(400, 'Slug is invalid.');
    const clash = existing ? db.prepare('SELECT id FROM blog_posts WHERE slug = ? AND id != ?').get(slug, existing.id) : db.prepare('SELECT id FROM blog_posts WHERE slug = ?').get(slug);
    if (clash) throw new HttpError(409, 'Slug "' + slug + '" is already used by another post.');
    const author = cleanStr(b.author || 'AccsPoint Team', 80) || 'AccsPoint Team';
    const excerpt = cleanStr(b.excerpt, 500);
    const bodyText = String(b.body == null ? '' : b.body).replace(/\0/g, '').slice(0, 120000);
    const cover = safeImageUrl(b.coverImage);
    const showDate = b.showDate === undefined ? true : parseBool(b.showDate);
    const published = b.published === undefined ? (existing ? !!existing.published : false) : parseBool(b.published);
    const bodyIsCode = parseBool(b.bodyIsCode);
    let publishedAt = existing ? existing.published_at : null;
    if (published && !publishedAt) publishedAt = nowIso();
    return { title, slug, author, excerpt, body: bodyText, body_is_code: bodyIsCode ? 1 : 0, cover_image: cover, show_date: showDate ? 1 : 0, published: published ? 1 : 0, published_at: publishedAt };
  }

  function dumpBlog(r) {
    return { id: r.id, slug: r.slug, title: r.title, author: r.author, cover_image: r.cover_image, excerpt: r.excerpt, body: r.body, body_is_code: !!r.body_is_code, show_date: !!r.show_date, published: !!r.published, published_at: r.published_at, created_at: r.created_at, updated_at: r.updated_at };
  }

  router.get('/blog', (req, res) => {
    const q = req.query || {};
    const { page, limit, offset } = pageParams(q, 10, 100);
    const where = ['1=1'];
    const params = [];
    const search = cleanStr(q.search, 100);
    if (search) { const l = '%' + escapeLike(search) + '%'; where.push("(title LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\')"); params.push(l, l, l); }
    if (q.status === 'published') where.push('published = 1');
    else if (q.status === 'draft') where.push('published = 0');
    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = db.prepare('SELECT COUNT(*) c FROM blog_posts ' + whereSql).get(...params).c;
    const rows = db.prepare('SELECT * FROM blog_posts ' + whereSql + ' ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?').all(...params, limit, offset);
    const stats = db.prepare("SELECT COUNT(*) total, SUM(CASE WHEN published=1 THEN 1 ELSE 0 END) published, SUM(CASE WHEN published=0 THEN 1 ELSE 0 END) drafts FROM blog_posts").get();
    res.json({ posts: rows.map(dumpBlog), pagination: pageMeta(total, page, limit), stats });
  });

  router.post('/blog', (req, res, next) => {
    try {
      const data = blogPayload(req.body || {}, null);
      const now = nowIso();
      const info = db.prepare('INSERT INTO blog_posts (slug, title, author, cover_image, excerpt, body, body_is_code, show_date, published, published_at, created_at, updated_at) VALUES (@slug,@title,@author,@cover_image,@excerpt,@body,@body_is_code,@show_date,@published,@published_at,@created_at,@updated_at)').run({ ...data, created_at: now, updated_at: now });
      audit(db, req, 'BLOG_CREATE', { target: data.slug, details: { title: data.title, published: !!data.published } });
      res.status(201).json({ post: dumpBlog(db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(info.lastInsertRowid)), message: data.published ? 'Post published.' : 'Draft saved.' });
    } catch (e) { next(e); }
  });

  router.get('/blog/:id', (req, res, next) => {
    try {
      const row = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(Number(req.params.id));
      if (!row) throw new HttpError(404, 'Post not found.');
      res.json({ post: dumpBlog(row) });
    } catch (e) { next(e); }
  });

  router.put('/blog/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(id);
      if (!existing) throw new HttpError(404, 'Post not found.');
      const data = blogPayload(req.body || {}, existing);
      db.prepare('UPDATE blog_posts SET slug=@slug, title=@title, author=@author, cover_image=@cover_image, excerpt=@excerpt, body=@body, body_is_code=@body_is_code, show_date=@show_date, published=@published, published_at=@published_at, updated_at=@updated_at WHERE id=@id').run({ ...data, updated_at: nowIso(), id });
      audit(db, req, 'BLOG_UPDATE', { target: data.slug, details: { id, title: data.title, published: !!data.published } });
      res.json({ post: dumpBlog(db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(id)), message: data.published ? 'Post saved and published.' : 'Draft saved.' });
    } catch (e) { next(e); }
  });

  router.patch('/blog/:id/publish', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(id);
      if (!existing) throw new HttpError(404, 'Post not found.');
      const published = parseBool((req.body || {}).published) ? 1 : 0;
      const now = nowIso();
      const publishedAt = published ? (existing.published_at || now) : existing.published_at;
      db.prepare('UPDATE blog_posts SET published = ?, published_at = ?, updated_at = ? WHERE id = ?').run(published, publishedAt, now, id);
      audit(db, req, published ? 'BLOG_PUBLISH' : 'BLOG_UNPUBLISH', { target: existing.slug, details: { id } });
      res.json({ post: dumpBlog(db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(id)), message: published ? 'Post is now visible on the blog.' : 'Post hidden from the blog.' });
    } catch (e) { next(e); }
  });

  router.delete('/blog/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(id);
      if (!existing) throw new HttpError(404, 'Post not found.');
      db.prepare('DELETE FROM blog_posts WHERE id = ?').run(id);
      audit(db, req, 'BLOG_DELETE', { target: existing.slug, details: { title: existing.title } });
      res.json({ ok: true, message: 'Post deleted.' });
    } catch (e) { next(e); }
  });

  // ======================= NOTICES & POPUP =======================
  router.get('/notices', (req, res) => {
    const top_bar = getNotice(db, 'top_bar');
    const community_popup = getNotice(db, 'community_popup');
    res.json({
      notices: {
        top_bar: top_bar || { key: 'top_bar', enabled: false, text: '', image_url: '', link_url: '', bg_color: '#c81e1e' },
        community_popup: community_popup || { key: 'community_popup', enabled: false, title: '', message: '', button_text: '', link_url: '', image_url: '' }
      }
    });
  });

  router.put('/notices/:key', (req, res, next) => {
    try {
      const key = String(req.params.key);
      if (!['top_bar', 'community_popup'].includes(key)) throw new HttpError(404, 'Unknown notice key.');
      const b = req.body || {};
      const data = {};
      if (b.enabled !== undefined) data.enabled = parseBool(b.enabled);
      if (key === 'top_bar') {
        if (b.text !== undefined) data.text = cleanStr(b.text, 500);
        if (b.image_url !== undefined) data.image_url = safeImageUrl(b.image_url);
        if (b.link_url !== undefined) data.link_url = safeLinkUrl(b.link_url);
        if (b.bg_color !== undefined) {
          const c = cleanStr(b.bg_color, 20);
          if (!/^#[0-9a-fA-F]{6}$/.test(c)) throw new HttpError(400, 'Background color must be a hex color like #c81e1e.');
          data.bg_color = c;
        }
        if (data.enabled !== false) {
          const existing = getNotice(db, 'top_bar') || { text: '', image_url: '' };
          const willHaveImage = (data.image_url !== undefined ? data.image_url : existing.image_url);
          const willHaveText = (data.text !== undefined ? data.text : existing.text);
          if (!willHaveText && !willHaveImage) throw new HttpError(400, 'Add text or a banner image before enabling the top bar.');
        }
      } else {
        if (b.title !== undefined) data.title = cleanStr(b.title, 200);
        if (b.message !== undefined) data.message = cleanStr(b.message, 1000);
        if (b.button_text !== undefined) data.button_text = cleanStr(b.button_text, 80);
        if (b.link_url !== undefined) data.link_url = safeLinkUrl(b.link_url);
        if (b.image_url !== undefined) data.image_url = safeImageUrl(b.image_url);
        if (data.enabled !== false) {
          const existing = getNotice(db, 'community_popup') || { title: '' };
          const willTitle = data.title !== undefined ? data.title : existing.title;
          if (!willTitle) throw new HttpError(400, 'Popup title is required before enabling the popup.');
        }
      }
      upsertNotice(db, key, data);
      audit(db, req, 'NOTICE_UPDATE', { target: key, details: { keys: Object.keys(data), enabled: data.enabled } });
      res.json({ notices: { top_bar: getNotice(db, 'top_bar'), community_popup: getNotice(db, 'community_popup') }, message: key === 'top_bar' ? 'Top bar notice saved.' : 'Community popup saved.' });
    } catch (e) { next(e); }
  });

  return router;
}

module.exports = { makeCommunityRouter };

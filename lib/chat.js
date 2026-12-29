'use strict';
const crypto = require('crypto');
const { HttpError, nowIso } = require('./util');

// Exact customer-facing greetings required by the live chat specification.
const GUEST_GREETING = 'Hi! 👋 Can we help you? Login for purchase. For any kind of info, let us know.';
const APPROVED_GREETING = '🎉 Congratulations! Your account is approved. If anything is wrong, let us know.';
const SYSTEM_NAME = 'AccsPoint Support';
const ADMIN_READER_KEY = 'admin';
const MAX_MESSAGE_LENGTH = 1000;
const TOKEN_RE = /^[a-f0-9]{32,96}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ADMIN_UNREAD_CHAT_SQL =
  "SELECT COUNT(DISTINCT t.id) AS c FROM chat_threads t " +
  "JOIN chat_messages m ON m.thread_id = t.id " +
  "LEFT JOIN chat_reads r ON r.thread_id = t.id AND r.reader_type = 'ADMIN' AND r.reader_key = 'admin' " +
  "WHERE m.sender_type IN ('GUEST','USER') AND m.id > COALESCE(r.last_read_message_id, 0)";

function welcomeBackGreeting(name) {
  const first = String(name == null ? '' : name).trim().split(/\s+/)[0] || 'there';
  return 'Welcome back, ' + first + '! How can we help you today?';
}

function cleanChatBody(raw) {
  const body = String(raw == null ? '' : raw)
    .replace(/\r\n?/g, '\n')
    .replace(/\0/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (!body) throw new HttpError(400, 'Write a message first.');
  if (body.length > MAX_MESSAGE_LENGTH) throw new HttpError(400, 'Messages can be at most ' + MAX_MESSAGE_LENGTH + ' characters.');
  return body;
}

function cleanGuestName(raw) {
  const s = String(raw == null ? '' : raw).replace(/[\u0000-\u001F\u007F]/g, '').trim().replace(/\s+/g, ' ');
  if (s.length > 80) throw new HttpError(400, 'Display name can be at most 80 characters.');
  return s;
}

function cleanGuestEmail(raw) {
  const s = String(raw == null ? '' : raw).replace(/\0/g, '').trim().toLowerCase();
  if (!s) return '';
  if (s.length > 190 || !EMAIL_RE.test(s)) throw new HttpError(400, 'Enter a valid email address or leave it blank.');
  return s;
}

function newGuestToken() {
  return crypto.randomBytes(32).toString('hex');
}

function guestCode(thread) {
  const basis = thread && (thread.thread_token || String(thread.id == null ? '' : thread.id));
  const tail = String(basis || '').replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase() || '0000';
  return 'G-' + tail;
}

// Sliding-window limiter: max 5 chat messages per 30 seconds per token/user + IP.
function makeChatMessageLimiter({ windowMs = 30000, limit = 5 } = {}) {
  const buckets = new Map();
  return function check(key) {
    const now = Date.now();
    const k = String(key || 'anon');
    const arr = (buckets.get(k) || []).filter((t) => now - t < windowMs);
    if (arr.length >= limit) {
      buckets.set(k, arr);
      return { allowed: false, retry_after_ms: Math.max(0, windowMs - (now - arr[0])) };
    }
    arr.push(now);
    buckets.set(k, arr);
    if (buckets.size > 2000) {
      for (const [id, list] of buckets) {
        if (!list.length || now - list[list.length - 1] > windowMs) buckets.delete(id);
      }
    }
    return { allowed: true };
  };
}

function guestTokenFromRequest(req, body) {
  const b = body || req.body || {};
  const raw = (req.headers && req.headers['x-chat-token']) || b.chat_token || b.chatToken || b.guest_token || b.guestToken || b.token || '';
  const s = String(Array.isArray(raw) ? raw[0] : raw == null ? '' : raw).trim();
  return TOKEN_RE.test(s) ? s : '';
}

async function adminUnreadChatThreadCount(db) {
  return (await db.prepare(ADMIN_UNREAD_CHAT_SQL).get()).c;
}

function makeChat(db) {
  async function getThread(id) {
    return (await db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(id)) || null;
  }
  async function getGuestThread(token) {
    const t = String(token == null ? '' : token).trim();
    if (!TOKEN_RE.test(t)) return null;
    const row = await db.prepare("SELECT * FROM chat_threads WHERE thread_token = ? AND user_type = 'GUEST' AND user_id IS NULL").get(t);
    return row || null;
  }
  async function getRegisteredThread(userId) {
    return (await db.prepare("SELECT * FROM chat_threads WHERE user_id = ? AND user_type = 'REGISTERED'").get(userId)) || null;
  }
  async function ensureRegisteredThread(user) {
    const existing = await getRegisteredThread(user.id);
    if (existing) return existing;
    const now = nowIso();
    const info = await db.prepare("INSERT INTO chat_threads (thread_token, user_id, user_type, guest_name, guest_email, status, created_at, last_message_at) VALUES (NULL, ?, 'REGISTERED', NULL, ?, 'OPEN', ?, ?)")
      .run(user.id, user.email || null, now, now);
    return getThread(info.lastInsertRowid);
  }

  async function lastRead(threadId, readerType, readerKey) {
    const row = await db.prepare('SELECT last_read_message_id FROM chat_reads WHERE thread_id = ? AND reader_type = ? AND reader_key = ?').get(threadId, readerType, String(readerKey));
    return row ? Number(row.last_read_message_id) || 0 : 0;
  }
  async function markRead(threadId, readerType, readerKey, upToId) {
    let target = upToId;
    if (target === undefined || target === null) {
      target = (await db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM chat_messages WHERE thread_id = ?').get(threadId)).m;
    }
    target = Math.max(0, Number(target) || 0);
    const now = nowIso();
    await db.prepare('INSERT INTO chat_reads (thread_id, reader_type, reader_key, last_read_message_id, updated_at) VALUES (?,?,?,?,?) ON CONFLICT (thread_id, reader_type, reader_key) DO UPDATE SET last_read_message_id = GREATEST(chat_reads.last_read_message_id, EXCLUDED.last_read_message_id), updated_at = EXCLUDED.updated_at')
      .run(threadId, readerType, String(readerKey), target, now);
    return lastRead(threadId, readerType, readerKey);
  }
  function customerReader(thread) {
    if (thread.user_type === 'GUEST') return { type: 'GUEST', key: String(thread.thread_token || '') };
    return { type: 'USER', key: String(thread.user_id == null ? '' : thread.user_id) };
  }
  async function customerUnread(thread) {
    if (!thread) return 0;
    const reader = customerReader(thread);
    const last = await lastRead(thread.id, reader.type, reader.key);
    return (await db.prepare("SELECT COUNT(*) AS c FROM chat_messages WHERE thread_id = ? AND id > ? AND sender_type IN ('ADMIN','SYSTEM')").get(thread.id, last)).c;
  }
  async function adminUnread(threadId) {
    const last = await lastRead(threadId, 'ADMIN', ADMIN_READER_KEY);
    return (await db.prepare("SELECT COUNT(*) AS c FROM chat_messages WHERE thread_id = ? AND id > ? AND sender_type IN ('GUEST','USER')").get(threadId, last)).c;
  }
  async function addMessage(threadId, senderType, senderName, body, createdAt) {
    const now = createdAt || nowIso();
    const info = await db.prepare('INSERT INTO chat_messages (thread_id, sender_type, sender_name, body, created_at) VALUES (?,?,?,?,?)')
      .run(threadId, senderType, senderName || '', body, now);
    if (!createdAt) await db.prepare('UPDATE chat_threads SET last_message_at = ? WHERE id = ?').run(now, threadId);
    else await db.prepare('UPDATE chat_threads SET last_message_at = GREATEST(last_message_at, ?) WHERE id = ?').run(now, threadId);
    return db.prepare('SELECT id, thread_id, sender_type, sender_name, body, created_at FROM chat_messages WHERE id = ?').get(info.lastInsertRowid);
  }
  async function addSystem(threadId, body) {
    return addMessage(threadId, 'SYSTEM', SYSTEM_NAME, body);
  }
  async function createGuestThread(meta) {
    const m = meta || {};
    const token = newGuestToken();
    const now = nowIso();
    const run = db.transaction(async () => {
      const info = await db.prepare("INSERT INTO chat_threads (thread_token, user_id, user_type, guest_name, guest_email, status, created_at, last_message_at) VALUES (?, NULL, 'GUEST', ?, ?, 'OPEN', ?, ?)")
        .run(token, m.guestName || null, m.guestEmail || null, now, now);
      await addSystem(info.lastInsertRowid, GUEST_GREETING);
      return info.lastInsertRowid;
    });
    const id = await run();
    return { thread: await getThread(id), token: token };
  }
  async function listMessages(threadId, afterId) {
    const after = Number(afterId) || 0;
    if (after > 0) {
      return db.prepare('SELECT id, thread_id, sender_type, sender_name, body, created_at FROM chat_messages WHERE thread_id = ? AND id > ? ORDER BY created_at ASC, id ASC').all(threadId, after);
    }
    return db.prepare('SELECT id, thread_id, sender_type, sender_name, body, created_at FROM chat_messages WHERE thread_id = ? ORDER BY created_at ASC, id ASC').all(threadId);
  }
  async function maxMessageId(threadId) {
    return (await db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM chat_messages WHERE thread_id = ?').get(threadId)).m;
  }
  async function threadInfo(thread) {
    if (!thread) return null;
    let user = null;
    if (thread.user_id) user = (await db.prepare('SELECT id, name, email, status FROM users WHERE id = ?').get(thread.user_id)) || null;
    const registered = thread.user_type === 'REGISTERED';
    return {
      id: thread.id,
      user_type: thread.user_type,
      status: thread.status,
      user_id: thread.user_id || null,
      guest_code: registered ? null : guestCode(thread),
      guest_name: registered ? '' : (thread.guest_name || ''),
      guest_email: registered ? '' : (thread.guest_email || ''),
      display_name: registered ? ((user && user.name) || 'Account') : (thread.guest_name || ('Guest #' + guestCode(thread))),
      display_email: registered ? ((user && user.email) || '') : (thread.guest_email || ''),
      account_status: user ? user.status : null,
      created_at: thread.created_at,
      last_message_at: thread.last_message_at
    };
  }
  async function customerPayload(thread, opts) {
    const o = opts || {};
    const reader = customerReader(thread);
    const lastReadVal = await lastRead(thread.id, reader.type, reader.key);
    const messages = await listMessages(thread.id, o.after || 0);
    return {
      role: thread.user_type === 'GUEST' ? 'GUEST' : 'USER',
      thread: await threadInfo(thread),
      messages: messages,
      unread: await customerUnread(thread),
      last_read_message_id: lastReadVal,
      latest_id: await maxMessageId(thread.id),
      created: !!o.created
    };
  }
  async function addApprovedGreeting(user) {
    if (!user) return null;
    const t = await ensureRegisteredThread(user);
    const exists = await db.prepare("SELECT 1 FROM chat_messages WHERE thread_id = ? AND sender_type = 'SYSTEM' AND body = ?").get(t.id, APPROVED_GREETING);
    if (!exists) await addSystem(t.id, APPROVED_GREETING);
    return getThread(t.id);
  }
  async function addWelcomeBackGreeting(user) {
    if (!user) return null;
    const t = await ensureRegisteredThread(user);
    await addSystem(t.id, welcomeBackGreeting(user.name));
    return getThread(t.id);
  }
  async function mergeGuestThreadIntoUser(user, guestToken) {
    if (!user || !guestToken) return null;
    const guest = await getGuestThread(guestToken);
    if (!guest) return null;
    const target = await getRegisteredThread(user.id);
    const tx = db.transaction(async () => {
      const guestLastRead = await lastRead(guest.id, 'GUEST', guest.thread_token);
      if (!target) {
        await db.prepare("UPDATE chat_threads SET user_id = ?, user_type = 'REGISTERED', thread_token = NULL, guest_name = NULL, guest_email = ?, status = 'OPEN' WHERE id = ?")
          .run(user.id, user.email || guest.guest_email || null, guest.id);
        await db.prepare("UPDATE chat_messages SET sender_type = 'USER', sender_name = ? WHERE thread_id = ? AND sender_type = 'GUEST'").run(user.name, guest.id);
        await db.prepare('DELETE FROM chat_reads WHERE thread_id = ?').run(guest.id);
        if (guestLastRead > 0) await markRead(guest.id, 'USER', String(user.id), guestLastRead);
        return guest.id;
      }
      const msgs = await db.prepare('SELECT * FROM chat_messages WHERE thread_id = ? ORDER BY id ASC').all(guest.id);
      let mappedRead = 0;
      for (const m of msgs) {
        const senderType = m.sender_type === 'GUEST' ? 'USER' : m.sender_type;
        const senderName = m.sender_type === 'GUEST' ? user.name : m.sender_name;
        const info = await db.prepare('INSERT INTO chat_messages (thread_id, sender_type, sender_name, body, created_at) VALUES (?,?,?,?,?)')
          .run(target.id, senderType, senderName, m.body, m.created_at);
        if (guestLastRead > 0 && m.id <= guestLastRead) mappedRead = info.lastInsertRowid;
      }
      if (msgs.length) {
        const lastTs = msgs[msgs.length - 1].created_at;
        await db.prepare('UPDATE chat_threads SET last_message_at = GREATEST(last_message_at, ?) WHERE id = ?').run(lastTs, target.id);
      }
      if (guestLastRead > 0) {
        if (mappedRead > 0) await markRead(target.id, 'USER', String(user.id), mappedRead);
        else await markRead(target.id, 'USER', String(user.id), 0);
      }
      await db.prepare('DELETE FROM chat_threads WHERE id = ?').run(guest.id);
      return target.id;
    });
    const mergedId = await tx();
    return getThread(mergedId);
  }

  async function handleLogin(user, guestToken) {
    if (!user || user.role === 'SUPER_ADMIN') return null;
    try {
      await mergeGuestThreadIntoUser(user, guestToken);
      return await addWelcomeBackGreeting(user);
    } catch (e) {
      console.error('[chat] login greeting failed:', e && e.message || e);
      return null;
    }
  }
  async function handleRegister(user, status, guestToken) {
    if (!user || user.role === 'SUPER_ADMIN') return null;
    try {
      await mergeGuestThreadIntoUser(user, guestToken);
      if (status === 'ACTIVE') return await addApprovedGreeting(user);
      return getRegisteredThread(user.id);
    } catch (e) {
      console.error('[chat] registration greeting failed:', e && e.message || e);
      return null;
    }
  }
  async function bootstrapUser(user) {
    if (!user) throw new HttpError(401, 'Authentication required.');
    if (user.role === 'SUPER_ADMIN') {
      return { disabled: true, role: 'ADMIN', token: null, thread: null, messages: [], unread: 0, last_read_message_id: 0, latest_id: 0, created: false };
    }
    let thread = await getRegisteredThread(user.id);
    let created = false;
    if (!thread) {
      thread = await ensureRegisteredThread(user);
      created = true;
      if (user.status === 'ACTIVE') {
        // First active session for a newly approved account: congrats greeting + unread 1.
        const exists = await db.prepare("SELECT 1 FROM chat_messages WHERE thread_id = ? AND sender_type = 'SYSTEM' AND body = ?").get(thread.id, APPROVED_GREETING);
        if (!exists) await addSystem(thread.id, APPROVED_GREETING);
      }
    }
    thread = await getThread(thread.id);
    const payload = await customerPayload(thread, { created: created });
    payload.token = null;
    return payload;
  }
  async function bootstrapGuest(token) {
    const existing = await getGuestThread(token);
    if (existing) {
      const payload = await customerPayload(existing, { created: false });
      payload.token = existing.thread_token;
      return payload;
    }
    const made = await createGuestThread();
    const payload = await customerPayload(made.thread, { created: true });
    payload.token = made.token;
    return payload;
  }
  async function statusUser(user) {
    if (!user) return { unread: 0, thread: null, latest_id: 0 };
    if (user.role === 'SUPER_ADMIN') return { disabled: true, unread: 0, thread: null, latest_id: 0 };
    const thread = await getRegisteredThread(user.id);
    if (!thread) return { unread: 0, thread: null, latest_id: 0 };
    return { unread: await customerUnread(thread), thread: await threadInfo(thread), last_read_message_id: await lastRead(thread.id, 'USER', String(user.id)), latest_id: await maxMessageId(thread.id) };
  }
  async function statusGuest(token) {
    const thread = await getGuestThread(token);
    if (!thread) return { unread: 0, thread: null, latest_id: 0, invalid: !!token };
    return { unread: await customerUnread(thread), thread: await threadInfo(thread), last_read_message_id: await lastRead(thread.id, 'GUEST', thread.thread_token), latest_id: await maxMessageId(thread.id) };
  }
  async function resolveCustomerThread(user, token) {
    if (user) {
      if (user.role === 'SUPER_ADMIN') throw new HttpError(403, 'Administrator accounts use the Support Console.');
      let thread = await getRegisteredThread(user.id);
      if (!thread) {
        thread = await ensureRegisteredThread(user);
        if (user.status === 'ACTIVE') {
          const exists = await db.prepare("SELECT 1 FROM chat_messages WHERE thread_id = ? AND sender_type = 'SYSTEM' AND body = ?").get(thread.id, APPROVED_GREETING);
          if (!exists) await addSystem(thread.id, APPROVED_GREETING);
        }
        thread = await getThread(thread.id);
      }
      return thread;
    }
    const guest = await getGuestThread(token);
    if (!guest) throw new HttpError(404, 'Chat session expired. Refresh the page to start a new conversation.', { code: 'CHAT_TOKEN_INVALID' });
    return guest;
  }
  async function sendCustomerMessage({ user, token, body }) {
    const thread = await resolveCustomerThread(user, token);
    const clean = cleanChatBody(body);
    const isGuest = !user;
    const senderType = isGuest ? 'GUEST' : 'USER';
    let senderName;
    if (isGuest) senderName = thread.guest_name || 'Guest';
    else senderName = (user && user.name) || 'Customer';
    const saved = await db.transaction(async () => {
      const msg = await addMessage(thread.id, senderType, senderName, clean);
      if (thread.status !== 'OPEN') await db.prepare("UPDATE chat_threads SET status = 'OPEN' WHERE id = ?").run(thread.id);
      if (isGuest) await markRead(thread.id, 'GUEST', thread.thread_token, msg.id);
      else await markRead(thread.id, 'USER', String(user.id), msg.id);
      return msg;
    })();
    const fresh = await getThread(thread.id);
    const reader = customerReader(fresh);
    return { message: saved, thread: await threadInfo(fresh), unread: 0, last_read_message_id: await lastRead(fresh.id, reader.type, reader.key), latest_id: saved.id };
  }
  async function updateGuestProfile(token, body) {
    const guest = await getGuestThread(token);
    if (!guest) throw new HttpError(404, 'Chat session expired. Refresh the page to start a new conversation.', { code: 'CHAT_TOKEN_INVALID' });
    const b = body || {};
    const name = cleanGuestName(b.guest_name !== undefined ? b.guest_name : b.name);
    const email = cleanGuestEmail(b.guest_email !== undefined ? b.guest_email : b.email);
    await db.prepare('UPDATE chat_threads SET guest_name = ?, guest_email = ? WHERE id = ?').run(name || null, email || null, guest.id);
    return customerPayload(await getThread(guest.id), { created: false });
  }

  return {
    GUEST_GREETING, APPROVED_GREETING, SYSTEM_NAME, ADMIN_READER_KEY, MAX_MESSAGE_LENGTH,
    welcomeBackGreeting, cleanChatBody, cleanGuestName, cleanGuestEmail, guestCode,
    getThread, getGuestThread, getRegisteredThread, ensureRegisteredThread,
    lastRead, markRead, customerUnread, adminUnread, addMessage, addSystem, listMessages, maxMessageId,
    threadInfo, customerPayload, addApprovedGreeting, addWelcomeBackGreeting,
    mergeGuestThreadIntoUser, handleLogin, handleRegister, bootstrapUser, bootstrapGuest,
    statusUser, statusGuest, resolveCustomerThread, sendCustomerMessage, updateGuestProfile
  };
}

module.exports = {
  GUEST_GREETING, APPROVED_GREETING, SYSTEM_NAME, ADMIN_READER_KEY, MAX_MESSAGE_LENGTH,
  welcomeBackGreeting, cleanChatBody, cleanGuestName, cleanGuestEmail, guestCode,
  newGuestToken, makeChatMessageLimiter, guestTokenFromRequest, adminUnreadChatThreadCount, makeChat
};

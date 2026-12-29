/* AccsPoint live chat: guest + registered customer widget, unread badges and real-time polling. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  const TOKEN_KEY = 'accspoint_chat_token';
  const POLL_MS = 4500;
  const PANEL_BASE = 'fixed left-2 right-2 bottom-2 z-[95] flex-col overflow-hidden rounded-[6px] border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-[#18181b] sm:left-auto sm:right-4 sm:bottom-[76px] sm:w-[360px]';

  const S = {
    ready: false, booting: null, disabled: false, visible: false,
    open: false, minimized: false, role: '', token: '',
    thread: null, messages: [], unread: 0, lastReadId: 0, latestId: 0,
    dividerBeforeId: 0, profileOpen: false, profileError: '', profileSaving: false,
    sending: false, error: '', loading: false, draft: '', mounted: false
  };

  function readToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; } }
  function writeToken(t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (_) {} }
  AP.chatToken = function () { return S.token || readToken(); };

  function chatApi(path, opts) {
    opts = opts || {};
    const headers = Object.assign({}, opts.headers || {});
    let t = '';
    if (S.role === 'GUEST') t = S.token || readToken();
    else if (!S.role) t = readToken();
    if (t) headers['X-Chat-Token'] = t;
    const merged = Object.assign({}, opts, { headers: headers, noAuthRedirect: true });
    return AP.api('/chat' + path, merged);
  }

  function isGuest() { return S.role === 'GUEST'; }
  function isReading() { return S.open && !S.minimized && !document.hidden; }

  // ---------- State helpers ----------
  function applyBootstrap(r) {
    S.role = r.role === 'USER' ? 'USER' : 'GUEST';
    if (S.role === 'GUEST' && r.token) { S.token = r.token; writeToken(r.token); }
    else if (S.role === 'USER') { S.token = ''; writeToken(''); }
    S.thread = r.thread || null;
    S.messages = r.messages || [];
    S.unread = r.unread || 0;
    S.lastReadId = r.last_read_message_id || 0;
    S.latestId = r.latest_id || 0;
    S.ready = true; S.loading = false;
  }

  async function bootChat() {
    if (S.booting) return S.booting;
    S.booting = (async function () {
      try {
        const r = await chatApi('/bootstrap');
        if (r.disabled) {
          S.disabled = true; S.role = 'ADMIN'; S.ready = true; S.thread = null; S.messages = []; S.unread = 0;
          S.open = false; S.minimized = false;
        } else {
          S.disabled = false;
          applyBootstrap(r);
        }
      } catch (e) {
        if (e && e.data && e.data.code === 'CHAT_TOKEN_INVALID') { S.token = ''; writeToken(''); }
        S.error = (e && e.message) || 'Chat is unavailable right now.';
      }
      S.booting = null;
      renderAll();
    })();
    return S.booting;
  }

  // ---------- DOM skeleton ----------
  function mountRoot() {
    if (S.mounted && document.getElementById('chat-root')) return;
    let root = document.getElementById('chat-root');
    if (!root) { root = document.createElement('div'); root.id = 'chat-root'; document.body.appendChild(root); }
    root.innerHTML =
      '<button type="button" id="chat-launcher" class="fixed bottom-4 right-4 z-[90] hidden h-11 w-11 items-center justify-center rounded-full bg-[#c81e1e] text-white shadow-lg transition-colors hover:bg-[#a81717]" aria-label="Open support chat" title="Chat with AccsPoint Support">' +
        '<i data-lucide="message-circle" class="h-5 w-5"></i>' +
        '<span data-chat-badge class="hidden absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#c81e1e] px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white dark:ring-[#09090b]">0</span>' +
      '</button>' +
      '<section id="chat-panel" class="hidden" role="dialog" aria-label="AccsPoint Support live chat">' +
        '<div id="chat-head" class="shrink-0 border-b border-zinc-200 dark:border-zinc-800"></div>' +
        '<div id="chat-body" class="flex min-h-0 flex-1 flex-col">' +
          '<div id="chat-messages" class="min-h-0 flex-1 space-y-2.5 overflow-y-auto bg-zinc-50/60 p-3 dark:bg-zinc-950/40" aria-live="polite"></div>' +
          '<div class="shrink-0 border-t border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-[#18181b]">' +
            '<div id="chat-foot-msg" class="mb-2 hidden rounded-[4px] border px-2.5 py-1.5 text-[11px] leading-relaxed" role="alert"></div>' +
            '<form id="chat-form" class="flex items-end gap-2" novalidate>' +
              '<label class="sr-only" for="chat-input">Message AccsPoint Support</label>' +
              '<textarea id="chat-input" rows="1" maxlength="1000" class="input min-h-[36px] max-h-24 flex-1 resize-none py-2 text-[13px] leading-snug" placeholder="Type your message…" autocomplete="off"></textarea>' +
              '<button type="submit" id="chat-send" class="btn btn-primary h-9 shrink-0 px-3" disabled><i data-lucide="send" class="h-3.5 w-3.5"></i>Send</button>' +
            '</form>' +
          '</div>' +
        '</div>' +
      '</section>';
    S.mounted = true;
    bindRoot();
    renderAll();
  }

  function bindRoot() {
    const root = document.getElementById('chat-root');
    if (!root) return;
    const launcher = root.querySelector('#chat-launcher');
    if (launcher) launcher.addEventListener('click', () => {
      if (S.open && !S.minimized) closePanel();
      else openPanel();
    });
    const form = root.querySelector('#chat-form');
    if (form) form.addEventListener('submit', (e) => { e.preventDefault(); sendMessage(); });
    const ta = root.querySelector('#chat-input');
    if (ta) {
      ta.addEventListener('input', () => {
        S.draft = ta.value;
        autoGrow(ta);
        syncComposer();
      });
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          if (ta.value.trim()) sendMessage();
        }
      });
    }
    const head = root.querySelector('#chat-head');
    if (head) {
      head.addEventListener('click', (e) => {
        const t = e.target.closest ? e.target.closest('button') : null;
        if (!t) return;
        if (t.hasAttribute('data-chat-min')) { S.minimized = !S.minimized; applyPanelVisibility(); if (!S.minimized) { loadOpen(false, true); } renderHead(); return; }
        if (t.hasAttribute('data-chat-close')) { closePanel(); return; }
        if (t.hasAttribute('data-chat-profile-toggle')) { S.profileOpen = !S.profileOpen; S.profileError = ''; renderHead(); return; }
        if (t.hasAttribute('data-chat-profile-cancel')) { S.profileOpen = false; S.profileError = ''; renderHead(); return; }
      });
      head.addEventListener('submit', (e) => {
        if (e.target && e.target.id === 'chat-profile-form') { e.preventDefault(); saveProfile(e.target); }
      });
    }
    const msgs = root.querySelector('#chat-messages');
    if (msgs) msgs.addEventListener('click', (e) => {
      const b = e.target.closest ? e.target.closest('[data-chat-retry]') : null;
      if (!b) return;
      if (!S.ready) bootChat(); else loadOpen(true, true);
    });
  }

  function autoGrow(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight || 36, 96) + 'px';
  }

  // ---------- Renderers ----------
  function syncBadges() {
    const count = S.unread || 0;
    document.querySelectorAll('[data-chat-badge]').forEach((el) => {
      el.textContent = count > 99 ? '99+' : String(count);
      el.classList.toggle('hidden', count <= 0);
    });
    const launcher = document.getElementById('chat-launcher');
    if (launcher) launcher.setAttribute('aria-label', count > 0 ? 'Open support chat (' + count + ' unread)' : 'Open support chat');
  }
  AP.chatSyncBadges = syncBadges;

  function applyPanelVisibility() {
    const panel = document.getElementById('chat-panel');
    const body = document.getElementById('chat-body');
    if (!panel) return;
    panel.className = PANEL_BASE + (S.open ? ' flex' : ' hidden') + (S.open && !S.minimized ? ' h-[78vh] sm:h-[480px]' : '');
    if (body) body.classList.toggle('hidden', !!S.minimized);
  }

  function renderLauncher() {
    const btn = document.getElementById('chat-launcher');
    if (!btn) return;
    const show = S.visible && !S.disabled && S.role !== 'ADMIN';
    btn.classList.toggle('hidden', !show);
    btn.classList.toggle('flex', show);
    syncBadges();
  }

  function identityHtml() {
    const t = S.thread || {};
    if (isGuest()) {
      const extra = [];
      if (t.guest_name) extra.push('<span class="font-medium text-zinc-700 dark:text-zinc-200">' + esc(t.guest_name) + '</span>');
      if (t.guest_email) extra.push('<span class="break-all text-zinc-500 dark:text-zinc-400">' + esc(t.guest_email) + '</span>');
      return '<span class="badge badge-warn">GUEST</span>' +
        '<span class="mono text-[10.5px] font-semibold text-zinc-700 dark:text-zinc-200">Guest #' + esc(t.guest_code || 'G-0000') + '</span>' +
        '<span class="text-[11px] text-zinc-500 dark:text-zinc-400">&middot; not logged in</span>' +
        (extra.length ? '<span class="flex w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">' + extra.join('<span class="text-zinc-300 dark:text-zinc-600">&middot;</span>') + '</span>' : '');
    }
    const name = t.display_name || (AP.state.user && AP.state.user.name) || 'Account';
    const email = t.display_email || (AP.state.user && AP.state.user.email) || '';
    return '<span class="badge badge-success">REGISTERED</span>' +
      '<span class="truncate text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">' + esc(name) + '</span>' +
      '<span class="truncate text-[11px] text-zinc-500 dark:text-zinc-400">' + esc(email) + '</span>';
  }

  function renderHead() {
    const head = document.getElementById('chat-head');
    if (!head) return;
    const t = S.thread || {};
    const guest = isGuest();
    const hasDetails = !!(t.guest_name || t.guest_email);
    let profileForm = '';
    if (guest && S.profileOpen) {
      profileForm = '<form id="chat-profile-form" class="border-t border-zinc-100 bg-zinc-50/70 px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/40" novalidate>' +
        '<p class="text-[10.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">Optional — add your name and email so support can follow up.</p>' +
        '<div class="mt-1.5 grid grid-cols-1 gap-1.5">' +
          '<input id="chat-profile-name" name="guest_name" class="input h-8 text-[12px]" maxlength="80" placeholder="Your name" value="' + esc(t.guest_name || '') + '" autocomplete="name">' +
          '<input id="chat-profile-email" name="guest_email" type="email" class="input h-8 text-[12px]" maxlength="190" placeholder="Email address" value="' + esc(t.guest_email || '') + '" autocomplete="email">' +
        '</div>' +
        (S.profileError ? '<p class="mt-1.5 text-[11px] font-medium text-[#c81e1e] dark:text-rose-300" role="alert">' + esc(S.profileError) + '</p>' : '') +
        '<div class="mt-2 flex items-center justify-end gap-1.5">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-chat-profile-cancel>Cancel</button>' +
          '<button type="submit" class="btn btn-primary btn-xs" data-chat-profile-save' + (S.profileSaving ? ' disabled' : '') + '>' + (S.profileSaving ? '<span class="spinner"></span>Saving' : 'Save details') + '</button>' +
        '</div>' +
      '</form>';
    }
    head.innerHTML =
      '<div class="flex items-center gap-2.5 bg-white px-3 py-2.5 dark:bg-[#18181b]">' +
        '<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-[5px] bg-[#c81e1e] text-white"><i data-lucide="headset" class="h-4 w-4"></i></span>' +
        '<div class="min-w-0 flex-1">' +
          '<p class="flex items-center gap-1.5 text-[13px] font-semibold leading-tight text-zinc-900 dark:text-zinc-100">AccsPoint Support' +
            '<span class="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400"><span class="h-1.5 w-1.5 rounded-full bg-[#059669]"></span>Online</span></p>' +
          '<p class="mt-0.5 truncate text-[10.5px] text-zinc-500 dark:text-zinc-400">' + (guest ? 'Live chat &middot; typically replies in minutes' : 'Live chat &middot; registered customer') + '</p>' +
        '</div>' +
        '<div class="flex items-center gap-0.5">' +
          '<button type="button" class="btn btn-ghost btn-icon h-7 w-7" data-chat-min aria-label="' + (S.minimized ? 'Restore chat' : 'Minimize chat') + '" title="' + (S.minimized ? 'Restore' : 'Minimize') + '"><i data-lucide="' + (S.minimized ? 'maximize-2' : 'minus') + '" class="h-3.5 w-3.5"></i></button>' +
          '<button type="button" class="btn btn-ghost btn-icon h-7 w-7" data-chat-close aria-label="Close chat" title="Close"><i data-lucide="x" class="h-3.5 w-3.5"></i></button>' +
        '</div>' +
      '</div>' +
      '<div class="flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-zinc-100 bg-zinc-50/70 px-3 py-1.5 text-[11px] dark:border-zinc-800 dark:bg-zinc-900/40">' +
        identityHtml() +
        (guest ? '<button type="button" class="ml-auto shrink-0 text-[10.5px] font-semibold text-[#c81e1e] hover:underline dark:text-rose-300" data-chat-profile-toggle>' + (hasDetails ? 'Edit details' : 'Add name &amp; email') + '</button>' : '') +
      '</div>' + profileForm;
    AP.icons();
  }

  function messageHtml(m) {
    const type = m.sender_type;
    const time = esc(AP.fmtTime(m.created_at));
    if (type === 'SYSTEM') {
      return '<div class="mx-auto max-w-[92%] rounded-[5px] border border-zinc-200 bg-white px-2.5 py-2 text-center dark:border-zinc-700 dark:bg-zinc-900">' +
        '<p class="text-[10px] font-semibold text-zinc-400">' + esc(m.sender_name || 'AccsPoint Support') + ' &middot; <span class="mono font-normal">' + time + '</span></p>' +
        '<p class="mt-0.5 text-[11px] italic leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(m.body) + '</p></div>';
    }
    const own = (isGuest() && type === 'GUEST') || (!isGuest() && type === 'USER');
    if (own) {
      return '<div class="flex justify-end"><div class="max-w-[85%]">' +
        '<p class="mb-0.5 text-right text-[10px] text-zinc-400"><span class="font-semibold text-zinc-500 dark:text-zinc-400">You</span> &middot; <span class="mono">' + time + '</span></p>' +
        '<div class="whitespace-pre-wrap break-words rounded-[6px] bg-[#18181b] px-3 py-2 text-[12.5px] leading-relaxed text-white dark:bg-zinc-100 dark:text-zinc-900">' + esc(m.body) + '</div></div></div>';
    }
    return '<div class="flex justify-start"><div class="max-w-[88%]">' +
      '<p class="mb-0.5 text-[10px] text-zinc-400"><span class="font-semibold text-zinc-600 dark:text-zinc-300">' + esc(type === 'ADMIN' ? 'AccsPoint Support' : (m.sender_name || 'Customer')) + '</span> &middot; <span class="mono">' + time + '</span></p>' +
      '<div class="whitespace-pre-wrap break-words rounded-[6px] border border-zinc-200 bg-zinc-100 px-3 py-2 text-[12.5px] leading-relaxed text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100">' + esc(m.body) + '</div></div></div>';
  }

  function renderMessages(forceBottom) {
    const el = document.getElementById('chat-messages');
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    if (S.loading && !S.messages.length) {
      el.innerHTML = '<div class="flex h-full min-h-[160px] items-center justify-center text-xs text-zinc-500"><span class="spinner mr-2"></span>Loading conversation…</div>';
      return;
    }
    if (S.error && !S.messages.length) {
      el.innerHTML = '<div class="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 px-4 text-center"><p class="text-xs text-zinc-500 dark:text-zinc-400">' + esc(S.error) + '</p><button type="button" class="btn btn-secondary btn-sm" data-chat-retry><i data-lucide="rotate-ccw"></i>Try again</button></div>';
      AP.icons();
      return;
    }
    if (!S.messages.length) {
      el.innerHTML = '<div class="flex h-full min-h-[160px] items-center justify-center px-4 text-center text-xs text-zinc-500">Starting your conversation…</div>';
      return;
    }
    let html = '';
    let dividerPlaced = false;
    for (const m of S.messages) {
      if (S.dividerBeforeId > 0 && !dividerPlaced && m.id >= S.dividerBeforeId) {
        html += '<div class="flex items-center gap-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#c81e1e] dark:text-rose-300"><span class="h-px flex-1 bg-rose-200 dark:bg-rose-900/60"></span>New messages<span class="h-px flex-1 bg-rose-200 dark:bg-rose-900/60"></span></div>';
        dividerPlaced = true;
      }
      html += messageHtml(m);
    }
    el.innerHTML = html;
    if (forceBottom || nearBottom) el.scrollTop = el.scrollHeight;
    AP.icons();
  }

  function setFootMessage(text, tone) {
    const box = document.getElementById('chat-foot-msg');
    if (!box) return;
    if (!text) { box.className = 'mb-2 hidden rounded-[4px] border px-2.5 py-1.5 text-[11px] leading-relaxed'; box.textContent = ''; return; }
    box.className = 'mb-2 rounded-[4px] border px-2.5 py-1.5 text-[11px] leading-relaxed ' + (tone === 'warn' ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200' : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200');
    box.textContent = text;
  }

  function syncComposer() {
    const ta = document.getElementById('chat-input');
    const btn = document.getElementById('chat-send');
    if (btn) {
      if (ta) ta.disabled = S.sending;
      btn.disabled = S.sending || !ta || !ta.value.trim();
    }
    if (S.error) setFootMessage(S.error, 'error');
    else if (S.thread && S.thread.status === 'CLOSED') setFootMessage('This conversation is closed. Send a message to reopen it.', 'warn');
    else setFootMessage('', 'error');
  }

  function renderAll() {
    renderLauncher();
    renderHead();
    renderMessages(false);
    syncComposer();
    applyPanelVisibility();
  }

  // ---------- Actions ----------
  function closePanel() {
    S.open = false; S.minimized = false;
    applyPanelVisibility();
  }

  async function markRead() {
    try {
      const r = await chatApi('/read', { method: 'POST', body: {} });
      S.unread = 0;
      if (r && r.last_read_message_id) S.lastReadId = Math.max(S.lastReadId, r.last_read_message_id);
    } catch (_) {}
    syncBadges();
  }

  async function loadOpen(initial, mark) {
    if (!S.ready) return;
    if (initial) { S.loading = !S.messages.length; renderMessages(true); }
    const prevRead = S.lastReadId;
    const wasUnread = S.unread > 0;
    try {
      const r = await chatApi('/messages');
      if (r.role === 'GUEST' || r.role === 'USER') S.role = r.role;
      S.thread = r.thread || S.thread;
      S.messages = r.messages || [];
      S.unread = r.unread || 0;
      S.latestId = r.latest_id || S.latestId;
      S.lastReadId = r.last_read_message_id || 0;
      if (initial) {
        S.dividerBeforeId = 0;
        if (wasUnread && prevRead > 0) {
          const firstNew = S.messages.find((m) => m.id > prevRead);
          const hasOlder = S.messages.some((m) => m.id <= prevRead);
          if (firstNew && hasOlder) S.dividerBeforeId = firstNew.id;
        }
      }
      S.loading = false; S.error = '';
      renderHead(); renderMessages(true); syncComposer();
      if (mark !== false) {
        if (S.unread > 0 || S.latestId > S.lastReadId) await markRead();
        else { S.unread = 0; syncBadges(); }
      }
    } catch (e) {
      if (e && e.data && e.data.code === 'CHAT_TOKEN_INVALID') {
        S.token = ''; S.ready = false; writeToken('');
        if (!S.booting) { await bootChat(); if (S.ready && !S.disabled) return loadOpen(initial, mark); }
        return;
      }
      S.loading = false; S.error = (e && e.message) || 'Could not load the conversation.';
      renderMessages(false); syncComposer();
    }
  }

  async function openPanel() {
    AP.closeHeaderMenus && AP.closeHeaderMenus();
    // Auth pages hide the chat launcher, so the page builds the panel on first use.
    if (!document.getElementById('chat-root')) mountRoot();
    if (!S.ready && !S.booting) await bootChat();
    if (S.disabled || S.role === 'ADMIN') { AP.toast('Administrators reply from the Support Console in the Admin Panel.', 'info'); return; }
    S.open = true; S.minimized = false; S.error = '';
    applyPanelVisibility();
    renderHead(); renderMessages(true); syncComposer();
    const ta = document.getElementById('chat-input');
    if (ta) { ta.value = S.draft; autoGrow(ta); syncComposer(); setTimeout(() => { try { ta.focus(); } catch (_) {} }, 30); }
    await loadOpen(true, true);
  }
  AP.openChat = openPanel;

  async function sendMessage() {
    if (S.sending) return;
    const ta = document.getElementById('chat-input');
    if (!ta) return;
    const text = ta.value.trim();
    if (!text) { syncComposer(); return; }
    if (text.length > 1000) { S.error = 'Messages can be at most 1000 characters.'; syncComposer(); return; }
    S.sending = true; S.error = ''; syncComposer();
    try {
      const r = await chatApi('/messages', { method: 'POST', body: { body: text } });
      S.draft = ''; ta.value = ''; autoGrow(ta);
      if (r.thread) S.thread = r.thread;
      if (r.message && !S.messages.some((m) => m.id === r.message.id)) S.messages.push(r.message);
      S.latestId = Math.max(S.latestId, r.latest_id || (r.message && r.message.id) || 0);
      S.lastReadId = Math.max(S.lastReadId, r.last_read_message_id || 0);
      S.unread = 0;
      S.sending = false;
      renderHead(); renderMessages(true); syncComposer(); syncBadges();
      try { ta.focus(); } catch (_) {}
    } catch (e) {
      S.sending = false;
      if (e && e.data && e.data.code === 'CHAT_TOKEN_INVALID') {
        S.token = ''; S.ready = false; writeToken('');
        await bootChat();
        S.error = '';
        renderHead(); renderMessages(false); syncComposer();
        if (S.ready && !S.disabled) { S.draft = text; ta.value = text; autoGrow(ta); await sendMessage(); }
        return;
      }
      S.error = (e && e.message) || 'Message could not be sent. Try again.';
      syncComposer();
      try { ta.focus(); } catch (_) {}
    }
  }

  async function saveProfile(form) {
    if (S.profileSaving) return;
    const nameEl = form.querySelector('[name="guest_name"]');
    const emailEl = form.querySelector('[name="guest_email"]');
    const name = nameEl ? nameEl.value.trim() : '';
    const email = emailEl ? emailEl.value.trim() : '';
    S.profileSaving = true; S.profileError = '';
    renderHead();
    try {
      const r = await chatApi('/guest', { method: 'PATCH', body: { guest_name: name, guest_email: email } });
      if (r.thread) S.thread = r.thread;
      S.profileSaving = false; S.profileOpen = false; S.profileError = '';
      renderHead(); renderMessages(false);
      AP.toast('Contact details saved.', 'info');
    } catch (e) {
      S.profileSaving = false;
      S.profileError = (e && e.message) || 'Could not save your details.';
      renderHead();
    }
  }

  async function pollChat() {
    if (document.hidden || S.disabled) return;
    if (!S.ready) { if (!S.booting && S.visible) await bootChat(); return; }
    try {
      const st = await chatApi('/status');
      if (isGuest() && !st.thread) {
        // Guest token was merged into an account or is no longer valid.
        S.token = ''; S.ready = false; writeToken('');
        if (AP.state.user) { AP.chatAuthChanged && AP.chatAuthChanged(); return; }
        await bootChat();
        if (S.open && S.ready && !S.disabled) await loadOpen(true, true);
        return;
      }
      const prevLatest = S.latestId;
      const newLatest = st.latest_id || 0;
      S.unread = st.unread || 0;
      if (st.thread) S.thread = st.thread;
      S.lastReadId = st.last_read_message_id || S.lastReadId;
      S.latestId = Math.max(S.latestId, newLatest);
      if (isReading() && (S.unread > 0 || newLatest > prevLatest)) {
        await loadOpen(false, true);
      } else {
        syncBadges();
        if (S.open) renderHead();
      }
    } catch (e) {
      if (e && e.data && e.data.code === 'CHAT_TOKEN_INVALID') { S.token = ''; S.ready = false; writeToken(''); }
    }
  }

  function resetState() {
    S.ready = false; S.booting = null; S.disabled = false; S.error = '';
    S.messages = []; S.thread = null; S.unread = 0; S.lastReadId = 0; S.latestId = 0;
    S.dividerBeforeId = 0; S.profileOpen = false; S.profileError = ''; S.profileSaving = false;
    S.sending = false; S.loading = false; S.draft = ''; S.open = false; S.minimized = false;
    const ta = document.getElementById('chat-input'); if (ta) { ta.value = ''; autoGrow(ta); }
    applyPanelVisibility(); syncBadges();
  }

  // Called after login / register / logout / session change.
  AP.chatAuthChanged = function () {
    writeToken('');
    S.token = '';
    resetState();
    const u = AP.state.user;
    S.role = u ? (u.role === 'SUPER_ADMIN' && u.status === 'ACTIVE' ? 'ADMIN' : 'USER') : 'GUEST';
    if (document.getElementById('chat-root')) { renderLauncher(); renderHead(); renderMessages(false); syncComposer(); }
    if (S.visible) {
      bootChat().then(() => { if (S.ready && !S.disabled) syncBadges(); });
    }
  };

  function isHiddenRoute() {
    const p = location.pathname.replace(/\/+$/, '') || '/';
    return p === '/login' || p === '/register' || p === '/admin' || p.indexOf('/admin/') === 0;
  }

  // Called by layout.js after every route render.
  AP.chatOnRoute = function () {
    S.visible = !isHiddenRoute();
    if (S.visible) mountRoot();
    if (!S.visible) {
      if (S.open) { S.open = false; S.minimized = false; }
      applyPanelVisibility(); renderLauncher();
      return;
    }
    renderLauncher(); applyPanelVisibility(); renderHead(); syncComposer();
    if (!S.ready && !S.booting && !S.disabled) bootChat();
    if (S.open && S.ready && !S.disabled) loadOpen(false, true);
  };

  setInterval(pollChat, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollChat(); });
})();

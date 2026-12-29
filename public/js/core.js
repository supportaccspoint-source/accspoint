/* AccsPoint core: API client, helpers, modal system, event bus, toast, router. */
(function () {
  'use strict';
  const AP = window.AP = window.AP || {};
  AP.views = AP.views || {};
  AP.admin = AP.admin || {};

  // ---------- State & event bus ----------
  AP.state = {
    config: null,
    user: null,
    pending: false,
    unread: 0,
    categories: null,
    routeCtx: {},
    popupShown: false
  };
  const listeners = {};
  AP.on = function (name, fn) { (listeners[name] = listeners[name] || []).push(fn); return () => AP.off(name, fn); };
  AP.off = function (name, fn) { listeners[name] = (listeners[name] || []).filter((f) => f !== fn); };
  AP.emit = function (name, data) { (listeners[name] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } }); };

  // ---------- Formatting & escaping ----------
  AP.esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  };
  AP.money = function (cents) {
    const n = Number(cents || 0) / 100;
    const sign = n < 0 ? '-' : '';
    return sign + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  AP.dollars = function (cents) { return (Number(cents || 0) / 100).toFixed(2); };
  AP.fmtDate = function (iso, opts) {
    if (!iso) return '—';
    const d = new Date(iso); if (Number.isNaN(d.getTime())) return '—';
    const o = opts || {};
    const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    if (!o.time) return date;
    return date + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };
  AP.fmtTime = function (iso) {
    if (!iso) return '';
    const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };
  AP.timeAgo = function (iso) {
    if (!iso) return '';
    const t = new Date(iso).getTime(); if (Number.isNaN(t)) return '';
    const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    if (s < 86400 * 7) return Math.floor(s / 86400) + 'd ago';
    return AP.fmtDate(iso);
  };
  AP.countdown = function (ms) {
    if (ms <= 0) return 'Ended';
    const total = Math.floor(ms / 1000);
    const d = Math.floor(total / 86400), h = Math.floor((total % 86400) / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    if (d > 0) return d + 'd ' + h + 'h ' + m + 'm';
    if (h > 0) return h + 'h ' + m + 'm ' + String(s).padStart(2, '0') + 's';
    return m + 'm ' + String(s).padStart(2, '0') + 's';
  };
  AP.clock = function (seconds) {
    const s = Math.max(0, Math.floor(seconds));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  };
  AP.icons = function () {
    try {
      if (window.lucide && window.lucide.createIcons) window.lucide.createIcons({ attrs: { 'stroke-width': 1.75, 'aria-hidden': 'true' } });
    } catch (e) { try { window.lucide.createIcons(); } catch (_) {} }
  };
  AP.iconsIn = function () { AP.icons(); };
  AP.safeNext = function (next, fallback) {
    const n = String(next || '');
    if (n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\')) return n;
    return fallback || '/';
  };
  AP.initials = function (name) {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    return ((parts[0] ? parts[0][0] : '?') + (parts[1] ? parts[1][0] : '')).toUpperCase();
  };
  AP.debounce = function (fn, ms) {
    let t; return function () { const args = arguments, ctx = this; clearTimeout(t); t = setTimeout(() => fn.apply(ctx, args), ms || 250); };
  };
  AP.sleep = function (ms) { return new Promise((r) => setTimeout(r, ms)); };

  const STATUS_TONES = {
    COMPLETED: 'success', APPROVED: 'success', ACTIVE: 'success', SUCCESS: 'success', RESOLVED: 'success', WON: 'success', PUBLISHED: 'success',
    PENDING: 'warn', PROCESSING: 'warn', OPEN: 'warn', WAIT: 'warn', WAITING: 'warn', HOLD: 'warn', DRAFT: 'warn',
    REFUNDED: 'danger', REJECTED: 'danger', FAILED: 'danger', BANNED: 'danger', OUTBID: 'danger', LOST: 'danger', EXPIRED: 'danger',
    UNSOLD: 'success', SOLD: 'info', CLOSED: 'default', MUTED: 'warn', INFO: 'info'
  };
  AP.statusBadge = function (status, label) {
    const key = String(status || '').toUpperCase();
    const tone = STATUS_TONES[key] || 'default';
    const text = label != null ? label : key.replace(/_/g, ' ');
    return '<span class="badge ' + (tone === 'default' ? '' : 'badge-' + tone) + '">' + AP.esc(text) + '</span>';
  };
  AP.roleBadge = function (role) {
    return role === 'SUPER_ADMIN' ? '<span class="badge badge-accent">SUPER ADMIN</span>' : '<span class="badge">BUYER</span>';
  };
  AP.parseDetails = function (raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw); } catch (_) { return { note: String(raw) }; }
  };

  // ---------- API client ----------
  function ApiError(message, status, data) {
    this.name = 'ApiError'; this.message = message; this.status = status; this.data = data || {};
    if (Error.captureStackTrace) Error.captureStackTrace(this, ApiError);
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;
  AP.ApiError = ApiError;

  AP.api = async function (path, opts) {
    opts = opts || {};
    const method = String(opts.method || 'GET').toUpperCase();
    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    const init = { method, credentials: 'same-origin', headers };
    if (method !== 'GET' && method !== 'HEAD') headers['X-Requested-With'] = 'XMLHttpRequest';
    if (opts.body instanceof FormData) init.body = opts.body;
    else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    let res;
    try { res = await fetch('/api' + path, init); }
    catch (e) { throw new ApiError('Network error. Check your connection and try again.', 0, {}); }
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { error: text || ('Request failed (' + res.status + ')') }; }
    if (!res.ok) {
      if (res.status === 401 && AP.state.user && !opts.noAuthRedirect && !path.startsWith('/auth/')) {
        AP.state.user = null; AP.state.pending = false; AP.state.unread = 0;
      }
      throw new ApiError(data.error || ('Request failed (' + res.status + ')'), res.status, data);
    }
    return data;
  };

  AP.refreshUser = async function () {
    try {
      const r = await AP.api('/auth/me', { noAuthRedirect: true });
      AP.state.user = r.user || null;
      AP.state.pending = !!r.pending;
      if (AP.state.user && AP.state.user.status === 'ACTIVE') AP.refreshUnread(); else AP.state.unread = 0;
    } catch (e) { AP.state.user = null; AP.state.pending = false; AP.state.unread = 0; }
    return AP.state.user;
  };
  AP.refreshUnread = async function () {
    if (!AP.state.user || AP.state.user.status !== 'ACTIVE') { AP.state.unread = 0; return 0; }
    try {
      const r = await AP.api('/user/notifications', { noAuthRedirect: true });
      AP.state.unread = r.unread_count || 0;
      updateUnreadBadges();
      return AP.state.unread;
    } catch (e) { return AP.state.unread; }
  };
  function updateUnreadBadges() {
    document.querySelectorAll('[data-unread-badge]').forEach((el) => {
      el.textContent = AP.state.unread > 99 ? '99+' : String(AP.state.unread);
      el.classList.toggle('hidden', !AP.state.unread);
    });
  }
  AP.updateUnreadBadges = updateUnreadBadges;

  // ---------- Config, tracking, notifications poll ----------
  AP.applyTracking = function (tracking) {
    AP._trackingApplied = AP._trackingApplied || {};
    const t = tracking || {};
    function addScript(src, id) {
      return new Promise((resolve) => {
        if (document.getElementById(id)) return resolve();
        const s = document.createElement('script'); s.id = id; s.async = true; s.src = src;
        s.onload = () => resolve(); s.onerror = () => resolve();
        document.head.appendChild(s);
      });
    }
    if (t.gtm && !AP._trackingApplied['gtm:' + t.gtm]) {
      AP._trackingApplied['gtm:' + t.gtm] = true;
      const s = document.createElement('script');
      s.async = true; s.textContent = "(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','" + String(t.gtm).replace(/[^A-Za-z0-9-]/g, '') + "');";
      document.head.appendChild(s);
    }
    if (t.ga4 && !AP._trackingApplied['ga4:' + t.ga4]) {
      AP._trackingApplied['ga4:' + t.ga4] = true;
      window.dataLayer = window.dataLayer || [];
      window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
      addScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(t.ga4), 'ap-ga4-loader').then(() => {
        try { window.gtag('js', new Date()); window.gtag('config', t.ga4); } catch (_) {}
      });
    }
    if (t.meta_pixel && !AP._trackingApplied['meta:' + t.meta_pixel]) {
      AP._trackingApplied['meta:' + t.meta_pixel] = true;
      (function (f, b, e, v, n, t2, s) {
        if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
        if (!f._fbq) f._fbq = n; n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
        t2 = b.createElement(e); t2.async = true; t2.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t2, s);
      })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      try { window.fbq('init', t.meta_pixel); window.fbq('track', 'PageView'); } catch (_) {}
    }
  };

  AP.loadConfig = async function (silent) {
    try {
      const cfg = await AP.api('/public/config');
      const prev = AP.state.config;
      AP.state.config = cfg;
      const contentChanged = !!prev && JSON.stringify(prev.content) !== JSON.stringify(cfg.content);
      const changed = !prev || contentChanged || JSON.stringify(prev.notices) !== JSON.stringify(cfg.notices) || JSON.stringify(prev.tracking) !== JSON.stringify(cfg.tracking) || prev.site_name !== cfg.site_name || prev.require_manual_approval !== cfg.require_manual_approval || prev.google_oauth_enabled !== cfg.google_oauth_enabled;
      if (!prev) { AP.applyTracking(cfg.tracking); AP.emit('config', cfg); return cfg; }
      if (changed) {
        if (JSON.stringify(prev.tracking) !== JSON.stringify(cfg.tracking)) AP.applyTracking(cfg.tracking);
        AP.emit('config', cfg);
        if (!silent) updateNoticeUI();
        if (contentChanged) refreshContentUI();
      }
      return cfg;
    } catch (e) { if (!silent) console.warn('Config load failed', e.message); return AP.state.config; }
  };

  // Re-render editable storefront content when another tab saves it via Admin Settings.
  // Skipped while a modal is open or a form control is focused so typing is never interrupted.
  function refreshContentUI() {
    const ctx = AP.state.routeCtx || {};
    const ae = document.activeElement;
    const editing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
    if (ctx.layout !== 'public' || editing || (AP._modals && AP._modals.length)) return;
    if (typeof AP.renderRoute === 'function' && typeof AP.matchRoute === 'function') {
      AP.renderRoute({ keepScroll: true }).catch(() => {});
    }
  }

  // Re-render notice regions in place when config changes without a full page navigation.
  function updateNoticeUI() {
    const host = document.getElementById('top-notice-host');
    if (host && AP.renderTopNotice) { host.innerHTML = AP.renderTopNotice(); AP.icons(); }
    if (AP.maybeShowCommunityPopup) AP.maybeShowCommunityPopup();
  }
  AP.updateNoticeUI = updateNoticeUI;

  // ---------- Copy & toast ----------
  AP.toast = function (message, type) {
    const root = document.getElementById('toast-root'); if (!root) return;
    type = type || 'success';
    const icon = type === 'error' ? 'alert-circle' : type === 'info' ? 'info' : 'check-circle-2';
    const tone = type === 'error' ? 'text-rose-300' : type === 'info' ? 'text-sky-300' : 'text-emerald-300';
    const el = document.createElement('div');
    el.className = 'pointer-events-auto flex items-start gap-2.5 rounded-[6px] border border-zinc-700 bg-[#18181b] px-3.5 py-3 text-xs font-medium text-zinc-100 shadow-lg animate-slide-up';
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = '<i data-lucide="' + icon + '" class="mt-px h-4 w-4 shrink-0 ' + tone + '"></i><span class="min-w-0 flex-1 break-anywhere">' + AP.esc(message) + '</span><button type="button" class="shrink-0 text-zinc-500 hover:text-zinc-200" aria-label="Dismiss notification"><i data-lucide="x" class="h-3.5 w-3.5"></i></button>';
    el.querySelector('button').addEventListener('click', () => el.remove());
    root.appendChild(el);
    AP.icons();
    setTimeout(() => { if (el.isConnected) el.remove(); }, type === 'error' ? 6500 : 4200);
  };

  AP.copy = async function (text, message) {
    const value = String(text == null ? '' : text);
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(value); ok = true; }
    } catch (_) {}
    if (!ok) {
      try {
        const ta = document.createElement('textarea'); ta.value = value; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
      } catch (_) { ok = false; }
    }
    if (ok) AP.toast(message || 'Copied to clipboard');
    else AP.toast('Could not copy automatically. Select and copy manually.', 'error');
    return ok;
  };

  // ---------- Modal system ----------
  AP._modals = [];
  AP._prevBodyOverflow = '';
  AP.modal = function (opts) {
    opts = opts || {};
    const root = document.getElementById('modal-root'); if (!root) return null;
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 z-[110] flex items-end justify-center overflow-y-auto bg-black/55 p-0 backdrop-blur-[2px] animate-fade-in sm:items-center sm:p-4';
    overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true');
    const titleId = 'modal-title-' + Math.random().toString(36).slice(2, 9);
    overlay.setAttribute('aria-labelledby', titleId);
    const size = opts.size || 'max-w-lg';
    const title = opts.title || '';
    const subtitle = opts.subtitle || '';
    const body = opts.body || '';
    const footer = opts.footer || '';
    const dismissible = opts.dismissible !== false;
    overlay.innerHTML =
      '<div class="relative flex max-h-[92vh] w-full ' + size + ' flex-col rounded-t-[8px] border border-zinc-200 bg-white shadow-xl animate-slide-up dark:border-zinc-700 dark:bg-[#18181b] sm:rounded-[6px]" tabindex="-1" data-modal-panel>' +
        '<div class="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800 sm:px-5">' +
          '<div class="min-w-0"><h2 id="' + titleId + '" class="break-anywhere text-sm font-semibold text-zinc-900 dark:text-zinc-100">' + title + '</h2>' + (subtitle ? '<p class="mt-0.5 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + subtitle + '</p>' : '') + '</div>' +
          (dismissible ? '<button type="button" class="btn btn-ghost btn-icon -mr-1 -mt-0.5 shrink-0" data-modal-close aria-label="Close dialog"><i data-lucide="x"></i></button>' : '') +
        '</div>' +
        '<div class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5" data-modal-body>' + body + '</div>' +
        (footer ? '<div class="flex shrink-0 flex-col-reverse gap-2 border-t border-zinc-200 px-4 py-3 dark:border-zinc-800 sm:flex-row sm:justify-end sm:px-5" data-modal-footer>' + footer + '</div>' : '') +
      '</div>';
    root.appendChild(overlay);
    if (!AP._modals.length) { AP._prevBodyOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    const panel = overlay.querySelector('[data-modal-panel]');
    const previousFocus = document.activeElement;
    const entry = { overlay, panel, opts, closed: false };
    AP._modals.push(entry);

    function focusables() {
      return Array.from(panel.querySelectorAll('a[href], button:not([disabled]):not([hidden]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((el) => el.offsetParent !== null || el === document.activeElement);
    }
    function close(result) {
      if (entry.closed) return;
      entry.closed = true;
      overlay.remove();
      AP._modals = AP._modals.filter((m) => m !== entry);
      if (!AP._modals.length) document.body.style.overflow = AP._prevBodyOverflow || '';
      try { if (previousFocus && previousFocus.focus && document.contains(previousFocus)) previousFocus.focus(); } catch (_) {}
      if (typeof opts.onClose === 'function') { try { opts.onClose(result); } catch (e) { console.error(e); } }
    }
    async function attemptClose() {
      if (dismissible === false) return;
      if (typeof opts.beforeClose === 'function') {
        let ok;
        try { ok = await opts.beforeClose(); } catch (e) { console.error(e); return; }
        if (ok === false) return;
      }
      close();
    }
    entry.close = close; entry.attemptClose = attemptClose;
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) attemptClose(); });
    overlay.querySelectorAll('[data-modal-close]').forEach((b) => b.addEventListener('click', attemptClose));
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); attemptClose(); return; }
      if (e.key === 'Tab') {
        const list = focusables(); if (!list.length) { e.preventDefault(); panel.focus(); return; }
        const first = list[0], last = list[list.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    const bodyEl = overlay.querySelector('[data-modal-body]');
    const footerEl = overlay.querySelector('[data-modal-footer]');
    AP.iconsIn && AP.iconsIn(overlay);
    // Focus first sensible field once mounted
    setTimeout(() => {
      if (entry.closed) return;
      let target = null;
      if (opts.initialFocus) target = panel.querySelector(opts.initialFocus);
      if (!target) target = panel.querySelector('[autofocus]');
      if (!target) target = panel.querySelector('[data-modal-body] input:not([type="hidden"]):not([disabled]), [data-modal-body] select:not([disabled]), [data-modal-body] textarea:not([disabled]), [data-modal-body] button:not([disabled])');
      if (!target) target = panel.querySelector('[data-modal-footer] button:not([disabled])');
      (target || panel).focus({ preventScroll: true });
    }, 30);
    if (typeof opts.onMount === 'function') {
      try { opts.onMount({ overlay, panel, body: bodyEl, footer: footerEl, close, attemptClose, entry }); } catch (e) { console.error(e); }
    }
    return entry;
  };
  AP.closeAllModals = function () {
    AP._modals.slice().reverse().forEach((m) => { if (!m.closed) m.close(); });
  };
  AP.confirm = function (opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
      const entry = AP.modal({
        title: AP.esc(opts.title || 'Are you sure?'),
        size: opts.size || 'max-w-md',
        body: '<p class="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">' + (opts.messageHtml || AP.esc(opts.message || 'Please confirm this action.')) + '</p>',
        footer: '<button type="button" class="btn btn-secondary" data-confirm-cancel>' + AP.esc(opts.cancelText || 'Cancel') + '</button><button type="button" class="' + (opts.danger ? 'btn btn-accent' : 'btn btn-primary') + '" data-confirm-ok>' + AP.esc(opts.confirmText || 'Confirm') + '</button>',
        onClose: () => finish(false),
        onMount: ({ footer, close }) => {
          footer.querySelector('[data-confirm-cancel]').addEventListener('click', () => close());
          footer.querySelector('[data-confirm-ok]').addEventListener('click', () => { finish(true); close(); });
        }
      });
      if (!entry) finish(false);
    });
  };

  // ---------- Router ----------
  AP.routes = [];
  AP._navId = 0;
  AP._fallbackHandler = null;
  AP._cleanup = [];
  AP.onCleanup = function (fn) { AP._cleanup.push(fn); };
  function runCleanup() {
    AP._cleanup.splice(0).forEach((fn) => { try { fn(); } catch (_) {} });
    if (AP.destroyCharts) AP.destroyCharts();
  }
  AP.runCleanup = runCleanup;

  AP.addRoute = function (pattern, handler) {
    if (pattern === '*') { AP._fallbackHandler = handler; return; }
    const keys = [];
    const regex = new RegExp('^' + pattern.replace(/\//g, '\\/').replace(/:([A-Za-z0-9_]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    AP.routes.push({ pattern, regex, keys, handler });
  };
  AP.matchRoute = function (path) {
    for (const r of AP.routes) {
      const m = r.regex.exec(path);
      if (m) {
        const params = {};
        r.keys.forEach((k, i) => { try { params[k] = decodeURIComponent(m[i + 1]); } catch (_) { params[k] = m[i + 1]; } });
        return { handler: r.handler, params };
      }
    }
    return null;
  };
  AP.navigate = function (path, options) {
    options = options || {};
    const url = new URL(path, location.origin);
    const target = url.pathname + url.search + url.hash;
    const cur = location.pathname + location.search + location.hash;
    if (options.replace || target === cur) history.replaceState({}, '', target);
    else history.pushState({}, '', target);
    AP.renderRoute({ keepScroll: !!options.keepScroll });
  };
  AP.replaceQuery = function (href, options) {
    history.replaceState({}, '', href);
    return AP.renderRoute({ keepScroll: options && options.keepScroll !== false });
  };
  // Updates query params on the current admin page and re-renders without losing scroll.
  AP.setQuery = function (patch, options) {
    const url = new URL(location.href);
    if (!options || options.resetPage !== false) url.searchParams.delete('page');
    for (const [k, v] of Object.entries(patch || {})) {
      if (v === null || v === undefined || v === '') url.searchParams.delete(k); else url.searchParams.set(k, v);
    }
    const next = url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '');
    history.replaceState({}, '', next);
    return AP.renderRoute({ keepScroll: true });
  };

  let progressTimer = null;
  function showProgress() {
    let bar = document.getElementById('ap-progress');
    if (!bar) { bar = document.createElement('div'); bar.id = 'ap-progress'; bar.className = 'fixed left-0 right-0 top-0 z-[200] h-[2px] overflow-hidden bg-transparent'; bar.innerHTML = '<div class="h-full w-1/2 animate-pulse bg-[#c81e1e]"></div>'; document.body.appendChild(bar); }
    bar.classList.remove('hidden');
    clearTimeout(progressTimer);
  }
  function hideProgress() { clearTimeout(progressTimer); progressTimer = setTimeout(() => { const bar = document.getElementById('ap-progress'); if (bar) bar.classList.add('hidden'); }, 120); }

  AP.renderRoute = async function (options) {
    options = options || {};
    // Hash routes (#/admin/users) resolve to the same view as the history route (/admin/users).
    if (location.hash.indexOf('#/') === 0) {
      const h = location.hash.slice(1);
      history.replaceState({}, '', h.charAt(0) === '/' ? h : '/' + h);
    }
    const path = location.pathname.replace(/\/+$/, '') || '/';
    const query = {};
    new URLSearchParams(location.search).forEach((v, k) => { query[k] = v; });
    AP._lastQuery = query;
    const match = AP.matchRoute(path);
    // Admin pages need an active SUPER_ADMIN. Guests sign in; other accounts go to the storefront.
    if (match && (path === '/admin' || path.indexOf('/admin/') === 0)) {
      const u = AP.state.user;
      if (!u) { AP.navigate('/login?next=' + encodeURIComponent(path + location.search), { replace: true }); return; }
      if (u.status !== 'ACTIVE' || u.role !== 'SUPER_ADMIN') { AP.navigate('/', { replace: true }); return; }
    }
    const navId = ++AP._navId;
    const app = document.getElementById('app');
    const scrollBefore = window.scrollY;
    if (!app.innerHTML.trim()) {
      app.innerHTML = '<div class="flex min-h-screen items-center justify-center"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>';
    }
    showProgress();
    // Close any open modal on navigation
    AP.closeAllModals();
    runCleanup();
    let view;
    try {
      if (match) view = await match.handler({ params: match.params, query, path, search: location.search });
      else if (AP._fallbackHandler) view = await AP._fallbackHandler({ params: {}, query, path, search: location.search });
      else view = AP.notFoundView();
    } catch (err) {
      if (navId !== AP._navId) return;
      const isAdminPath = path === '/admin' || path.indexOf('/admin/') === 0;
      if (err && err.status === 401 && isAdminPath) { AP.navigate('/login?next=' + encodeURIComponent(path + location.search), { replace: true }); return; }
      if (err && err.status === 403 && isAdminPath) { AP.navigate('/', { replace: true }); return; }
      console.error('Route render failed', err);
      view = AP.errorView(err);
    }
    if (navId !== AP._navId) return;
    if (!view) return;
    try {
      const rendered = AP.renderLayout(view);
      if (rendered && typeof rendered.then === 'function') await rendered;
    } catch (err) {
      console.error('Layout render failed', err);
      app.innerHTML = '<div class="mx-auto max-w-lg px-4 py-16 text-center"><h1 class="text-lg font-semibold">Something went wrong</h1><p class="mt-2 text-sm text-zinc-500">' + AP.esc(err.message || 'Unexpected error') + '</p><button class="btn btn-primary mt-4" data-action="reload">Reload</button></div>';
    }
    hideProgress();
    if (navId !== AP._navId) return;
    document.title = view.docTitle || ((view.title ? view.title + ' — ' : '') + ((AP.state.config && AP.state.config.site_name) || 'AccsPoint'));
    if (options.keepScroll) window.scrollTo(0, scrollBefore);
    else if (location.hash) {
      const id = location.hash.slice(1);
      setTimeout(() => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); else window.scrollTo(0, 0); }, 40);
    } else window.scrollTo(0, 0);
  };

  AP.notFoundView = function () {
    return {
      layout: 'public', title: 'Page not found', activeNav: '',
      html: '<section class="mx-auto max-w-xl px-4 py-20 text-center"><div class="icon-tile mx-auto h-12 w-12"><i data-lucide="compass" class="h-5 w-5 text-zinc-500"></i></div><p class="mono mt-4 text-xs font-semibold text-[#c81e1e]">404</p><h1 class="mt-1 text-2xl font-semibold tracking-tight">Page not found</h1><p class="mt-2 text-sm text-zinc-500 dark:text-zinc-400">The page you were looking for does not exist or has moved.</p><div class="mt-6 flex flex-wrap justify-center gap-2"><a href="/" class="btn btn-primary" data-link><i data-lucide="store"></i>Back to Marketplace</a><a href="/dashboard" class="btn btn-secondary" data-link>My Dashboard</a></div></section>'
    };
  };
  AP.errorView = function (err) {
    const status = err && err.status;
    const msg = (err && err.message) || 'Something went wrong. Please try again.';
    const title = status === 404 ? 'Not found' : status === 403 ? 'Access denied' : 'Something went wrong';
    return {
      layout: 'public', title,
      html: '<section class="mx-auto max-w-xl px-4 py-20 text-center"><div class="icon-tile mx-auto h-12 w-12"><i data-lucide="' + (status === 404 ? 'search-x' : 'alert-triangle') + '" class="h-5 w-5 text-[#c81e1e]"></i></div><h1 class="mt-4 text-2xl font-semibold tracking-tight">' + AP.esc(title) + '</h1><p class="mt-2 text-sm text-zinc-500 dark:text-zinc-400">' + AP.esc(msg) + '</p><div class="mt-6 flex flex-wrap justify-center gap-2"><a href="/" class="btn btn-primary" data-link>Back to Marketplace</a><button class="btn btn-secondary" data-action="reload">Try again</button></div></section>'
    };
  };

  // ---------- Global click handling: SPA links, hash links, copy buttons ----------
  document.addEventListener('click', function (e) {
    const reloadEl = e.target.closest && e.target.closest('[data-action="reload"]');
    if (reloadEl) { e.preventDefault(); location.reload(); return; }
    const copyEl = e.target.closest && e.target.closest('[data-copy]');
    if (copyEl) {
      e.preventDefault();
      AP.copy(copyEl.getAttribute('data-copy') || '', copyEl.getAttribute('data-copy-message') || 'Copied to clipboard');
      return;
    }
    const a = e.target.closest && e.target.closest('a');
    if (!a) return;
    const href = a.getAttribute('href');
    if (!href || a.hasAttribute('download') || a.getAttribute('target') === '_blank') return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (href.startsWith('#/')) { e.preventDefault(); AP.navigate(href.slice(1)); return; }
    if (href.startsWith('#')) {
      if (href.length < 2) { e.preventDefault(); return; }
      const id = href.slice(1);
      const el = document.getElementById(id);
      if (el) { e.preventDefault(); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      e.preventDefault();
      if (id === 'deals' || id === 'auctions') AP.navigate('/deals' + (id === 'auctions' ? '#auctions' : ''));
      return;
    }
    if (href.startsWith('/') && !href.startsWith('//')) {
      e.preventDefault();
      AP.navigate(href);
    }
  });

  window.addEventListener('popstate', () => { AP.renderRoute(); });
  window.addEventListener('hashchange', () => { if (location.hash.indexOf('#/') === 0) AP.renderRoute(); });
})();

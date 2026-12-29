/* AccsPoint admin system: audit trail + settings. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  // ======================= AUDIT TRAIL =======================
  function openAuditModal(log) {
    const parsed = AP.parseDetails(log.details);
    let detailsHtml;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const entries = Object.entries(parsed);
      detailsHtml = entries.length
        ? '<dl class="divide-y divide-zinc-100 rounded-[6px] border border-zinc-200 px-3 dark:divide-zinc-800 dark:border-zinc-700">' + entries.map(([k, v]) => {
            const val = v && typeof v === 'object' ? JSON.stringify(v) : String(v == null ? '' : v);
            return '<div class="grid grid-cols-1 gap-1 py-2 sm:grid-cols-3 sm:gap-3"><dt class="mono break-all text-[10.5px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">' + esc(k) + '</dt><dd class="mono break-all text-[11.5px] leading-relaxed text-zinc-800 dark:text-zinc-100 sm:col-span-2">' + esc(val) + '</dd></div>';
          }).join('') + '</dl>'
        : '<p class="rounded-[6px] border border-dashed border-zinc-200 px-3 py-4 text-center text-xs text-zinc-500 dark:border-zinc-700">No extra details were recorded for this event.</p>';
    } else {
      detailsHtml = '<pre class="mono max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-[6px] border border-zinc-200 bg-zinc-50 p-3 text-[11px] leading-relaxed text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">' + esc(log.details || 'No extra details were recorded for this event.') + '</pre>';
    }
    const pretty = (() => { try { return JSON.stringify(parsed || {}, null, 2); } catch (_) { return String(log.details || ''); } })();
    AP.modal({
      title: 'Audit event #' + log.id,
      subtitle: 'Immutable record of an admin, system or user action.',
      size: 'max-w-2xl',
      body:
        '<div class="space-y-3">' +
          '<div class="flex flex-wrap items-center gap-1.5"><span class="mono badge badge-dark">' + esc(log.action) + '</span>' + AP.statusBadge(log.status) + '<span class="text-[11px] text-zinc-500 dark:text-zinc-400">' + esc(AP.fmtDate(log.created_at, { time: true })) + ' &middot; ' + esc(AP.timeAgo(log.created_at)) + '</span></div>' +
          '<dl class="grid grid-cols-1 gap-2 rounded-[6px] border border-zinc-200 bg-zinc-50 p-3 text-[11.5px] dark:border-zinc-700 dark:bg-zinc-900/60 sm:grid-cols-2">' +
            '<div><dt class="stat-label">Actor</dt><dd class="mt-0.5 break-anywhere font-semibold">' + esc(log.actor_email || 'SYSTEM') + (log.actor_id ? ' <span class="mono text-[10.5px] font-normal text-zinc-500">#' + log.actor_id + '</span>' : '') + '</dd></div>' +
            '<div><dt class="stat-label">Target</dt><dd class="mono mt-0.5 break-anywhere font-semibold">' + esc(log.target || '—') + '</dd></div>' +
            '<div><dt class="stat-label">IP address</dt><dd class="mono mt-0.5">' + esc(log.ip || '—') + '</dd></div>' +
            '<div><dt class="stat-label">Timestamp (UTC)</dt><dd class="mono mt-0.5 break-all">' + esc(log.created_at || '—') + '</dd></div>' +
          '</dl>' +
          '<div><div class="mb-1.5 flex items-center justify-between gap-2"><p class="label mb-0">Details</p>' + (log.details ? '<button type="button" class="btn btn-secondary btn-xs" data-copy="' + esc(pretty) + '" data-copy-message="Details JSON copied"><i data-lucide="copy" class="h-3 w-3"></i>Copy JSON</button>' : '') + '</div>' + detailsHtml + '</div>' +
          '<div class="flex justify-end border-t border-zinc-200 pt-3 dark:border-zinc-800"><button type="button" class="btn btn-secondary" data-modal-close>Close</button></div>' +
        '</div>'
    });
  }

  async function auditView(ctx) {
    const q = ctx.query || {};
    const params = new URLSearchParams();
    ['search', 'action', 'status', 'from', 'to', 'sort', 'page'].forEach((k) => { if (q[k]) params.set(k, q[k]); });
    const r = await AP.api('/admin/audit?' + params.toString());
    const logs = r.logs || [], actions = r.actions || [], pg = r.pagination;
    const actUp = String(q.action || '').toUpperCase();
    const selAction = actUp && actions.includes(actUp) ? actUp : 'ALL';
    const selStatus = ['SUCCESS', 'FAILED'].includes(String(q.status || '').toUpperCase()) ? String(q.status).toUpperCase() : 'ALL';
    const selSort = String(q.sort || '').toUpperCase() === 'OLDEST' ? 'OLDEST' : 'NEWEST';
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(q.from || '')) ? String(q.from) : '';
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(q.to || '')) ? String(q.to) : '';
    const hasFilters = !!(q.search || selAction !== 'ALL' || selStatus !== 'ALL' || from || to || selSort !== 'NEWEST');
    const exportParams = new URLSearchParams();
    if (q.search) exportParams.set('search', q.search);
    if (selAction !== 'ALL') exportParams.set('action', selAction);
    if (selStatus !== 'ALL') exportParams.set('status', selStatus);
    if (from) exportParams.set('from', from);
    if (to) exportParams.set('to', to);
    if (selSort !== 'NEWEST') exportParams.set('sort', selSort);
    const exportHref = '/api/admin/audit/export' + (exportParams.toString() ? '?' + exportParams.toString() : '');

    const rows = logs.length ? logs.map((l) => {
      const target = l.target || '—';
      return '<tr>' +
        '<td data-label="Time"><span class="mono whitespace-nowrap text-[11px]">' + esc(AP.fmtDate(l.created_at, { time: true })) + '</span><p class="text-[10px] text-zinc-400">' + esc(AP.timeAgo(l.created_at)) + '</p></td>' +
        '<td data-label="Actor"><span class="break-anywhere text-[11.5px] font-medium">' + esc(l.actor_email || 'SYSTEM') + '</span></td>' +
        '<td data-label="Action"><span class="mono badge badge-dark">' + esc(l.action) + '</span></td>' +
        '<td data-label="Target"><span class="mono block max-w-[190px] truncate text-[11px] text-zinc-700 dark:text-zinc-300" title="' + esc(target) + '">' + esc(target) + '</span></td>' +
        '<td data-label="Status">' + AP.statusBadge(l.status) + '</td>' +
        '<td data-label="" class="stack-cell"><div class="flex items-center gap-1.5 sm:justify-end"><button type="button" class="btn btn-secondary btn-sm" data-audit-view="' + l.id + '"><i data-lucide="scan-eye"></i>Details</button></div></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="6" data-label="" class="stack-cell">' + AP.admin.empty(hasFilters ? 'No audit events match these filters' : 'No audit events yet', hasFilters ? 'Try a wider date range or clear the filters.' : 'Admin and system actions will be recorded here automatically.', 'scroll-text') + '</td></tr>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Audit Trail', 'Immutable log of admin, system and customer actions — logins, approvals, deposits, orders, refunds, settings and content changes.', '<a href="' + esc(exportHref) + '" download class="btn btn-secondary"><i data-lucide="download"></i>Export Filtered CSV</a>') +
        '<form class="card p-3 sm:p-4" data-audit-filters novalidate>' +
          '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">' +
            '<div class="lg:col-span-3"><label class="label" for="au-search">Search</label><div class="relative"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="au-search" name="search" class="input pl-8" placeholder="Actor, target, details, IP…" value="' + esc(q.search || '') + '"></div></div>' +
            '<div class="lg:col-span-3"><label class="label" for="au-action">Action</label><select id="au-action" name="action" class="input mono"><option value="ALL">All actions</option>' + actions.map((a) => '<option value="' + esc(a) + '"' + (selAction === a ? ' selected' : '') + '>' + esc(a) + '</option>').join('') + '</select></div>' +
            '<div class="lg:col-span-2"><label class="label" for="au-status">Status</label><select id="au-status" name="status" class="input"><option value="ALL"' + (selStatus === 'ALL' ? ' selected' : '') + '>All</option><option value="SUCCESS"' + (selStatus === 'SUCCESS' ? ' selected' : '') + '>Success</option><option value="FAILED"' + (selStatus === 'FAILED' ? ' selected' : '') + '>Failed</option></select></div>' +
            '<div><label class="label" for="au-from">From</label><input id="au-from" name="from" type="date" class="input mono" value="' + esc(from) + '"></div>' +
            '<div><label class="label" for="au-to">To</label><input id="au-to" name="to" type="date" class="input mono" value="' + esc(to) + '"></div>' +
            '<div class="lg:col-span-2"><label class="label" for="au-sort">Order</label><select id="au-sort" name="sort" class="input"><option value="NEWEST"' + (selSort === 'NEWEST' ? ' selected' : '') + '>Newest first</option><option value="OLDEST"' + (selSort === 'OLDEST' ? ' selected' : '') + '>Oldest first</option></select></div>' +
            '<div class="flex items-end gap-2 lg:col-span-12"><button type="submit" class="btn btn-primary"><i data-lucide="filter"></i>Apply filters</button>' + (hasFilters ? '<button type="button" class="btn btn-secondary" data-clear-audit-filters><i data-lucide="rotate-ccw"></i>Clear</button>' : '') + '<p class="ml-auto text-[11px] text-zinc-500 dark:text-zinc-400">Dates are UTC days. Export respects the active filters.</p></div>' +
          '</div>' +
        '</form>' +
        '<section class="card overflow-hidden">' +
          '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><div><h2 class="text-sm font-semibold">Events</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">' + (pg ? '<span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + pg.total + '</span> matching event' + (pg.total === 1 ? '' : 's') : '') + '</p></div><span class="badge">' + esc(selSort === 'OLDEST' ? 'Oldest first' : 'Newest first') + '</span></div>' +
          '<div class="overflow-x-auto"><table class="rtable"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Status</th><th class="text-right">Details</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          (pg && pg.total > 0 ? '<div class="border-t border-zinc-200 px-3 py-3 dark:border-zinc-800 sm:px-4">' + AP.pager(pg) + '</div>' : '') +
        '</section>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'audit', title: 'Audit Trail', docTitle: 'Audit Trail — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const ff = main.querySelector('[data-audit-filters]');
        ff.addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(ff);
          const g = (k) => String(fd.get(k) || '').trim();
          const act = g('action'), st = g('status'), sort = g('sort'), f = g('from'), t = g('to');
          if (f && t && f > t) { AP.toast('From date must be before or equal to the To date.', 'error'); return; }
          AP.setQuery({ search: g('search') || null, action: act === 'ALL' ? null : act, status: st === 'ALL' ? null : st, from: f || null, to: t || null, sort: sort === 'NEWEST' ? null : sort });
        });
        main.querySelectorAll('[data-clear-audit-filters]').forEach((b) => b.addEventListener('click', () => AP.setQuery({ search: null, action: null, status: null, from: null, to: null, sort: null })));
        main.querySelectorAll('[data-audit-view]').forEach((b) => b.addEventListener('click', () => {
          const log = logs.find((l) => l.id === Number(b.getAttribute('data-audit-view')));
          if (log) openAuditModal(log);
        }));
      }
    };
  }

  // ======================= SETTINGS =======================
  function fieldHint(html) { return '<p class="field-hint">' + html + '</p>'; }
  function saveBar(text, label) {
    return '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
      '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between">' +
        '<div class="flex flex-wrap items-center gap-2"><p class="text-[11px] text-zinc-500 dark:text-zinc-400">' + text + '</p><span data-dirty-badge class="badge badge-warn hidden"><i data-lucide="circle-dot" class="h-3 w-3"></i>Unsaved changes</span></div>' +
        '<button type="submit" class="btn btn-primary" data-save><i data-lucide="save"></i>' + (label || 'Save') + '</button>' +
      '</div>';
  }
  function toggleCard(name, checked, title, hint) {
    return '<label class="flex cursor-pointer items-start gap-2.5 rounded-[5px] border border-zinc-200 p-3 dark:border-zinc-700"><input type="checkbox" name="' + name + '" class="mt-0.5 h-4 w-4 accent-[#c81e1e]"' + (checked ? ' checked' : '') + '><span><span class="block text-xs font-semibold">' + title + '</span>' + (hint ? '<span class="mt-0.5 block text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + hint + '</span>' : '') + '</span></label>';
  }
  function inlineToggle(attr, checked, text) {
    return '<label class="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11.5px] font-medium"><input type="checkbox" ' + attr + ' class="h-4 w-4 accent-[#c81e1e]"' + (checked ? ' checked' : '') + '>' + text + '</label>';
  }
  const CONTENT_ICONS = ['package-check', 'key-round', 'shield-check', 'wallet', 'zap', 'life-buoy', 'sparkles', 'send', 'globe', 'mail', 'phone', 'message-circle', 'message-square-text', 'facebook', 'instagram', 'twitter', 'youtube', 'whatsapp', 'link', 'clock', 'server', 'layers', 'badge-check', 'lock', 'headphones', 'star', 'gift', 'credit-card', 'bitcoin', 'store', 'users', 'help-circle', 'info', 'shield-alert', 'refresh-cw', 'circle-dollar-sign', 'book-open', 'headset'];
  function iconSelect(attr, val) {
    const cur = String(val || '');
    const opts = ['<option value="">Default</option>'].concat(CONTENT_ICONS.map((i) => '<option value="' + i + '"' + (i === cur ? ' selected' : '') + '>' + i + '</option>'));
    if (cur && CONTENT_ICONS.indexOf(cur) < 0) opts.push('<option value="' + esc(cur) + '" selected>' + esc(cur) + '</option>');
    return '<select ' + attr + ' class="input">' + opts.join('') + '</select>';
  }
  function moveBtns() {
    return '<button type="button" class="btn btn-secondary btn-xs" data-move-up title="Move up" aria-label="Move up"><i data-lucide="arrow-up" class="h-3.5 w-3.5"></i></button>' +
      '<button type="button" class="btn btn-secondary btn-xs" data-move-down title="Move down" aria-label="Move down"><i data-lucide="arrow-down" class="h-3.5 w-3.5"></i></button>';
  }
  function delBtn(title) {
    return '<button type="button" class="btn btn-secondary btn-xs text-[#c81e1e] hover:border-[#c81e1e]" data-del-row title="' + (title || 'Remove') + '" aria-label="' + (title || 'Remove') + '"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button>';
  }
  function parseList(v) {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string' && v.trim()) { try { const p = JSON.parse(v); if (Array.isArray(p)) return p; } catch (_) {} }
    return [];
  }
  function contentVal(form, name) { const el = form.querySelector('[name="' + name + '"]'); return el ? String(el.value || '').trim() : ''; }
  function contentChk(form, name) { const el = form.querySelector('[name="' + name + '"]'); return !!(el && el.checked); }
  function multilineHtml(text) { return esc(String(text == null ? '' : text)).replace(/\n/g, '<br>'); }
  const PREVIEW_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtPreviewDate(d) { return PREVIEW_MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear(); }
  function fillPlaceholders(text, vars) {
    return String(text == null ? '' : text).replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null) ? String(vars[k]) : '');
  }
  function validUrlish(s, allowChat) {
    if (!s) return false;
    if (/^(javascript|data|vbscript):/i.test(s)) return false;
    if (allowChat && s === '#chat') return true;
    if (/^#[A-Za-z0-9_-]*$/.test(s)) return true;
    if (/^\/(?!\/)[^\s"'<>]*$/.test(s)) return true;
    if (/^https?:\/\/[^\s"'<>]+$/i.test(s)) return true;
    if (/^(mailto:[^\s"'<>]+|tel:[+0-9().\-\s]{3,40})$/i.test(s)) return true;
    return false;
  }

  function statRowHtml(st) {
    st = st || {};
    const mode = (st.mode === 'auto' || st.auto === true) ? 'auto' : 'manual';
    const dyn = st.dynamic === 'keys' ? 'keys' : 'listings';
    return '<div data-stat-row class="rounded-[6px] border border-zinc-200 p-3 dark:border-zinc-700">' +
      '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">' +
        '<div class="sm:col-span-4"><label class="label">Label *</label><input data-stat-label class="input" maxlength="80" placeholder="e.g. Warranty" value="' + esc(st.label || '') + '"></div>' +
        '<div class="sm:col-span-3"><label class="label">Value source</label><select data-stat-mode class="input"><option value="manual"' + (mode === 'manual' ? ' selected' : '') + '>Manual</option><option value="auto"' + (mode === 'auto' ? ' selected' : '') + '>Auto (dynamic)</option></select></div>' +
        '<div class="sm:col-span-3' + (mode === 'auto' ? ' hidden' : '') + '" data-stat-value-wrap><label class="label">Display value *</label><input data-stat-value class="input" maxlength="80" placeholder="Up to lifetime" value="' + esc(st.value || '') + '"></div>' +
        '<div class="sm:col-span-3' + (mode === 'auto' ? '' : ' hidden') + '" data-stat-dynamic-wrap><label class="label">Dynamic source *</label><select data-stat-dynamic class="input"><option value="listings"' + (dyn === 'listings' ? ' selected' : '') + '>Listings (total)</option><option value="keys"' + (dyn === 'keys' ? ' selected' : '') + '>Keys shown (stock)</option></select></div>' +
        '<div class="sm:col-span-2"><label class="label">Icon</label>' + iconSelect('data-stat-icon', st.icon || 'shield-check') + '</div>' +
      '</div>' +
      '<div class="mt-2.5 flex flex-wrap items-center justify-between gap-2">' +
        inlineToggle('data-stat-enabled', st.enabled !== false, 'Show on homepage') +
        '<div class="flex items-center gap-1">' + moveBtns() + delBtn('Remove stat card') + '</div>' +
      '</div>' +
    '</div>';
  }
  function socialRowHtml(it) {
    it = it || {};
    return '<div data-social-row class="rounded-[6px] border border-zinc-200 p-3 dark:border-zinc-700">' +
      '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">' +
        '<div class="sm:col-span-3"><label class="label">Label</label><input data-social-label class="input" maxlength="80" placeholder="Telegram" value="' + esc(it.label || '') + '"></div>' +
        '<div class="sm:col-span-3"><label class="label">Icon</label>' + iconSelect('data-social-icon', it.icon || 'globe') + '</div>' +
        '<div class="sm:col-span-6"><label class="label">URL *</label><input data-social-url class="input mono text-[11px]" maxlength="500" placeholder="https://t.me/accspoint_support" value="' + esc(it.url || '') + '"></div>' +
      '</div>' +
      '<div class="mt-2.5 flex flex-wrap items-center justify-between gap-2">' +
        inlineToggle('data-social-enabled', it.enabled !== false, 'Show in footer') +
        '<div class="flex items-center gap-1">' + moveBtns() + delBtn('Remove social link') + '</div>' +
      '</div>' +
    '</div>';
  }
  function linkRowHtml(l) {
    l = l || {};
    return '<div data-link-row class="flex flex-col gap-2 rounded-[5px] border border-zinc-200 bg-zinc-50/60 p-2.5 dark:border-zinc-700 dark:bg-zinc-900/40 sm:flex-row sm:items-center">' +
      '<input data-link-label class="input sm:w-40" maxlength="80" placeholder="Label" value="' + esc(l.label || '') + '" aria-label="Link label">' +
      '<input data-link-url class="input mono text-[11px] sm:flex-1" maxlength="500" placeholder="/path, https://… or #chat" value="' + esc(l.url || '') + '" aria-label="Link URL">' +
      '<label class="flex shrink-0 items-center gap-1.5 text-[11px]"><input type="checkbox" data-link-enabled class="h-4 w-4 accent-[#c81e1e]"' + (l.enabled !== false ? ' checked' : '') + '>Show</label>' +
      '<div class="flex shrink-0 items-center gap-1">' + moveBtns() + delBtn('Remove link') + '</div>' +
    '</div>';
  }
  function columnRowHtml(c) {
    c = c || {};
    const links = Array.isArray(c.links) ? c.links : [];
    return '<div data-column-row class="rounded-[6px] border border-zinc-200 p-3 dark:border-zinc-700">' +
      '<div class="flex flex-col gap-2 sm:flex-row sm:items-end">' +
        '<div class="flex-1"><label class="label">Column title *</label><input data-column-title class="input" maxlength="60" placeholder="Marketplace" value="' + esc(c.title || '') + '"></div>' +
        '<label class="flex shrink-0 items-center gap-1.5 pb-2 text-[11.5px] font-medium"><input type="checkbox" data-column-enabled class="h-4 w-4 accent-[#c81e1e]"' + (c.enabled !== false ? ' checked' : '') + '>Show column</label>' +
        '<div class="flex shrink-0 items-center gap-1 pb-0.5">' + moveBtns() + delBtn('Remove column') + '</div>' +
      '</div>' +
      '<div class="mt-2.5 space-y-2" data-links-list>' + links.map(linkRowHtml).join('') + '</div>' +
      '<div class="mt-2"><button type="button" class="btn btn-secondary btn-xs" data-add-link><i data-lucide="plus" class="h-3.5 w-3.5"></i>Add link</button></div>' +
    '</div>';
  }
  function featureRowHtml(it) {
    it = it || {};
    return '<div data-feature-row class="rounded-[6px] border border-zinc-200 p-3 dark:border-zinc-700">' +
      '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12">' +
        '<div class="sm:col-span-8"><label class="label">Heading *</label><input data-feature-heading class="input" maxlength="120" placeholder="e.g. Instant key delivery" value="' + esc(it.heading || '') + '"></div>' +
        '<div class="sm:col-span-4"><label class="label">Icon</label>' + iconSelect('data-feature-icon', it.icon || 'sparkles') + '</div>' +
        '<div class="sm:col-span-12"><label class="label">Description</label><textarea data-feature-desc class="input" rows="2" maxlength="600" placeholder="Short supporting text shown on the card.">' + esc(it.description || '') + '</textarea></div>' +
      '</div>' +
      '<div class="mt-2.5 flex flex-wrap items-center justify-between gap-2">' +
        inlineToggle('data-feature-enabled', it.enabled !== false, 'Show card') +
        '<div class="flex items-center gap-1">' + moveBtns() + delBtn('Remove feature card') + '</div>' +
      '</div>' +
    '</div>';
  }
  function warrantyFieldHtml(name, label, val, enabled, rows, hint, placeholder) {
    const id = 'st-' + name.replace(/_/g, '-');
    return '<div class="rounded-[6px] border border-zinc-200 p-3 dark:border-zinc-700">' +
      '<div class="mb-1.5 flex items-center justify-between gap-2"><label class="label mb-0" for="' + id + '">' + label + '</label>' + inlineToggle('name="' + name + '_enabled"', !!enabled, 'Show') + '</div>' +
      (rows > 1
        ? '<textarea id="' + id + '" name="' + name + '" class="input" rows="' + rows + '" maxlength="' + (name === 'warranty_message' ? 2000 : 1000) + '" placeholder="' + esc(placeholder || '') + '">' + esc(val || '') + '</textarea>'
        : '<input id="' + id + '" name="' + name + '" class="input" maxlength="160" placeholder="' + esc(placeholder || '') + '" value="' + esc(val || '') + '">') +
      (hint ? '<p class="field-hint">' + hint + '</p>' : '') +
    '</div>';
  }

  function collectStats(form) {
    return Array.from(form.querySelectorAll('[data-stat-row]')).map((row) => {
      const mode = row.querySelector('[data-stat-mode]').value === 'auto' ? 'auto' : 'manual';
      return {
        label: row.querySelector('[data-stat-label]').value.trim(),
        mode,
        dynamic: mode === 'auto' ? row.querySelector('[data-stat-dynamic]').value : '',
        value: mode === 'manual' ? row.querySelector('[data-stat-value]').value.trim() : '',
        icon: row.querySelector('[data-stat-icon]').value,
        enabled: row.querySelector('[data-stat-enabled]').checked
      };
    });
  }
  function collectSocials(form) {
    return Array.from(form.querySelectorAll('[data-social-row]')).map((row) => ({
      label: row.querySelector('[data-social-label]').value.trim(),
      icon: row.querySelector('[data-social-icon]').value,
      url: row.querySelector('[data-social-url]').value.trim(),
      enabled: row.querySelector('[data-social-enabled]').checked
    }));
  }
  function collectColumns(form) {
    return Array.from(form.querySelectorAll('[data-column-row]')).map((col) => ({
      title: col.querySelector('[data-column-title]').value.trim(),
      enabled: col.querySelector('[data-column-enabled]').checked,
      links: Array.from(col.querySelectorAll('[data-link-row]')).map((row) => ({
        label: row.querySelector('[data-link-label]').value.trim(),
        url: row.querySelector('[data-link-url]').value.trim(),
        enabled: row.querySelector('[data-link-enabled]').checked
      }))
    }));
  }
  function collectFeatures(form) {
    return Array.from(form.querySelectorAll('[data-feature-row]')).map((row) => ({
      heading: row.querySelector('[data-feature-heading]').value.trim(),
      description: row.querySelector('[data-feature-desc]').value.trim(),
      icon: row.querySelector('[data-feature-icon]').value,
      enabled: row.querySelector('[data-feature-enabled]').checked
    }));
  }
  function buildContentPayload(kind, form) {
    if (kind === 'hero') return {
      hero_eyebrow: contentVal(form, 'hero_eyebrow'),
      hero_eyebrow_enabled: contentChk(form, 'hero_eyebrow_enabled'),
      hero_heading: contentVal(form, 'hero_heading'),
      hero_description: contentVal(form, 'hero_description'),
      hero_stats: collectStats(form)
    };
    if (kind === 'footer') return {
      footer_brand_name: contentVal(form, 'footer_brand_name'),
      footer_description: contentVal(form, 'footer_description'),
      footer_description_enabled: contentChk(form, 'footer_description_enabled'),
      footer_logo: contentVal(form, 'footer_logo')
    };
    if (kind === 'social') return { footer_socials: collectSocials(form) };
    if (kind === 'navigation') return { footer_columns: collectColumns(form) };
    if (kind === 'contact') return {
      contact_heading: contentVal(form, 'contact_heading'),
      support_email: contentVal(form, 'support_email'),
      support_telegram: contentVal(form, 'support_telegram'),
      contact_extra_text: contentVal(form, 'contact_extra_text'),
      contact_phone: contentVal(form, 'contact_phone'),
      contact_whatsapp: contentVal(form, 'contact_whatsapp'),
      contact_email_enabled: contentChk(form, 'contact_email_enabled'),
      contact_telegram_enabled: contentChk(form, 'contact_telegram_enabled'),
      contact_extra_enabled: contentChk(form, 'contact_extra_enabled'),
      contact_phone_enabled: contentChk(form, 'contact_phone_enabled'),
      contact_whatsapp_enabled: contentChk(form, 'contact_whatsapp_enabled')
    };
    if (kind === 'features') return { feature_cards: collectFeatures(form) };
    if (kind === 'warranty') {
      const out = {};
      ['warranty_heading', 'warranty_message', 'warranty_key_security', 'warranty_replacement', 'warranty_support'].forEach((k) => {
        out[k] = contentVal(form, k);
        out[k + '_enabled'] = contentChk(form, k + '_enabled');
      });
      return out;
    }
    return {};
  }
  function validateContent(kind, p) {
    if (kind === 'hero') {
      if (!p.hero_heading || p.hero_heading.length < 2) return 'Hero heading must be at least 2 characters.';
      if (!Array.isArray(p.hero_stats) || p.hero_stats.length > 6) return 'At most 6 hero stat cards are allowed.';
      for (let i = 0; i < p.hero_stats.length; i++) {
        const st = p.hero_stats[i];
        if (!st.label) return 'Stat card ' + (i + 1) + ' needs a label.';
        if (st.mode === 'auto') { if (!st.dynamic) return 'Stat card "' + st.label + '" needs a dynamic source (Listings or Keys shown).'; }
        else if (!st.value) return 'Stat card "' + st.label + '" needs a display value.';
      }
    }
    if (kind === 'footer' && (!p.footer_brand_name || !p.footer_brand_name.length)) return 'Footer brand name is required.';
    if (kind === 'social') {
      if (p.footer_socials.length > 12) return 'At most 12 social links are allowed.';
      for (let i = 0; i < p.footer_socials.length; i++) {
        const it = p.footer_socials[i];
        if (!it.url) return 'Social link ' + (i + 1) + ' needs a URL.';
        if (!validUrlish(it.url, true)) return 'Social link "' + (it.label || ('#' + (i + 1))) + '" has an invalid URL.';
      }
    }
    if (kind === 'navigation') {
      if (p.footer_columns.length > 8) return 'At most 8 footer navigation columns are allowed.';
      for (let ci = 0; ci < p.footer_columns.length; ci++) {
        const col = p.footer_columns[ci];
        if (!col.title) return 'Footer column ' + (ci + 1) + ' needs a title.';
        if (col.links.length > 20) return 'Column "' + col.title + '" can have at most 20 links.';
        for (let li = 0; li < col.links.length; li++) {
          const l = col.links[li];
          if (!l.label) return 'Column "' + col.title + '" link ' + (li + 1) + ' needs a label.';
          if (!l.url) return 'Column "' + col.title + '" link "' + l.label + '" needs a URL.';
          if (!validUrlish(l.url, true)) return 'Column "' + col.title + '" link "' + l.label + '" has an invalid URL.';
        }
      }
    }
    if (kind === 'contact') {
      if (!p.support_email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p.support_email.toLowerCase())) return 'Support email is invalid.';
      if (p.support_telegram && !/^https?:\/\/t\.me\/[A-Za-z0-9_]+$/.test(p.support_telegram)) return 'Support Telegram must be a t.me link (https://t.me/username).';
      if (p.contact_phone && !/^[0-9+().\-\s]{3,40}$/.test(p.contact_phone)) return 'Contact phone contains invalid characters.';
      if (p.contact_whatsapp) {
        const wa = p.contact_whatsapp;
        const ok = /^https?:\/\/[^\s"'<>]+$/i.test(wa) || /^\+?[0-9][0-9\s().-]{5,30}$/.test(wa);
        if (!ok) return 'Contact WhatsApp must be a phone number or an http(s) link (e.g. https://wa.me/1234567890).';
      }
    }
    if (kind === 'features') {
      if (p.feature_cards.length > 12) return 'At most 12 feature cards are allowed.';
      for (let i = 0; i < p.feature_cards.length; i++) if (!p.feature_cards[i].heading) return 'Feature card ' + (i + 1) + ' needs a heading.';
    }
    return '';
  }

  function refreshHeroPreview(form) {
    const box = form.querySelector('[data-hero-preview]');
    if (!box) return;
    const eyebrowOn = contentChk(form, 'hero_eyebrow_enabled');
    const eyebrow = contentVal(form, 'hero_eyebrow');
    const heading = contentVal(form, 'hero_heading');
    const desc = contentVal(form, 'hero_description');
    const stats = collectStats(form).filter((c) => c.label && c.enabled !== false);
    let html = '';
    if (eyebrowOn && eyebrow) html += '<p class="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#c81e1e]">' + esc(eyebrow.replace(/\n/g, ' ')) + '</p>';
    html += '<p class="mt-1.5 text-lg font-semibold leading-snug tracking-tight text-zinc-900 dark:text-zinc-100">' + (heading ? multilineHtml(heading) : '<span class="font-normal text-zinc-400">Hero heading…</span>') + '</p>';
    if (desc) html += '<p class="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + multilineHtml(desc) + '</p>';
    if (stats.length) {
      html += '<div class="mt-3 flex flex-wrap gap-2">' + stats.map((c) => {
        const isAuto = c.mode === 'auto';
        const val = isAuto ? (c.dynamic === 'keys' ? '48' : '12') : (c.value || '—');
        return '<div class="rounded-[5px] border border-zinc-200 bg-white px-2.5 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"><p class="text-[9.5px] font-semibold uppercase tracking-wide text-zinc-500">' + esc(c.label) + '</p><p class="text-xs font-bold">' + esc(val) + '</p></div>';
      }).join('') + '</div>';
      if (stats.some((c) => c.mode === 'auto')) html += '<p class="mt-2 text-[10.5px] text-zinc-400">Auto values preview live totals on the homepage (Listings = all products, Keys shown = total unsold stock).</p>';
    }
    box.innerHTML = html;
  }
  function refreshWarrantyPreview(form) {
    const box = form.querySelector('[data-warranty-preview]');
    if (!box) return;
    const now = new Date();
    const exp = new Date(now.getTime() + 30 * 86400000);
    const supportEmail = form.getAttribute('data-support-email') || 'support@accspoint.io';
    const vars = {
      product_name: 'Sample Product',
      warranty_duration: '30 Days',
      warranty_expiry: fmtPreviewDate(exp),
      purchase_date: fmtPreviewDate(now),
      customer_name: 'Alex',
      support_email: supportEmail
    };
    const parts = [];
    if (contentChk(form, 'warranty_heading_enabled')) {
      const t = fillPlaceholders(contentVal(form, 'warranty_heading'), vars).trim();
      if (t) parts.push('<p class="text-xs font-semibold text-zinc-900 dark:text-zinc-100">' + multilineHtml(t) + '</p>');
    }
    ['warranty_message', 'warranty_key_security', 'warranty_replacement', 'warranty_support'].forEach((key) => {
      if (!contentChk(form, key + '_enabled')) return;
      const t = fillPlaceholders(contentVal(form, key), vars).trim();
      if (t) parts.push('<p class="mt-1 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">' + multilineHtml(t) + '</p>');
    });
    box.innerHTML = parts.length ? parts.join('') : '<p class="text-[11px] text-zinc-500 dark:text-zinc-400">Nothing enabled — no warranty block will be displayed.</p>';
  }
  function refreshPreviews(form) {
    if (!form) return;
    const kind = form.getAttribute('data-settings-form');
    if (kind === 'hero') refreshHeroPreview(form);
    if (kind === 'warranty') refreshWarrantyPreview(form);
  }
  async function settingsView(ctx) {
    const r = await AP.api('/admin/settings');
    const s = r.settings || {};
    const q = (ctx && ctx.query) || {};
    const TABS = [
      ['general', 'General & System', 'settings'],
      ['hero', 'Header & Hero', 'megaphone'],
      ['footer', 'Footer Content', 'layout-template'],
      ['social', 'Social Media', 'share-2'],
      ['navigation', 'Footer Navigation', 'list'],
      ['contact', 'Contact Information', 'headset'],
      ['features', 'Feature Cards', 'layout-grid'],
      ['warranty', 'Warranty Settings', 'shield-check']
    ];
    const initialTab = TABS.some((t) => t[0] === q.tab) ? q.tab : 'general';
    const tabBase = 'inline-flex shrink-0 items-center gap-1.5 rounded-[5px] px-3 py-2 text-xs font-semibold transition-colors';
    const tabActive = ' bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900';
    const tabInactive = ' text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800';
    function panelClass(name) { return name === initialTab ? 'space-y-4' : 'hidden space-y-4'; }
    const heroStats = parseList(s.hero_stats);
    const socials = parseList(s.footer_socials);
    const columns = parseList(s.footer_columns);
    const features = parseList(s.feature_cards);

    const generalHtml =
      '<section data-st-panel="general" class="' + panelClass('general') + '">' +
          '<div class="grid grid-cols-1 gap-4 xl:grid-cols-2">' +
            // General
            '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="general" novalidate>' +
              '<div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="store" class="h-4 w-4 text-[#c81e1e]"></i>Store &amp; support</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Brand name and the contact channels shown across the storefront, Direct Contact card and footer.</p></div>' +
              '<div><label class="label" for="st-site">Site name *</label><input id="st-site" name="site_name" class="input" maxlength="60" value="' + esc(s.site_name || 'AccsPoint') + '"></div>' +
              '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
                '<div><label class="label" for="st-email">Support email *</label><input id="st-email" name="support_email" type="email" class="input" maxlength="190" value="' + esc(s.support_email || '') + '">' + fieldHint('Shown in the footer, Contact page and Direct Contact card.') + '</div>' +
                '<div><label class="label" for="st-tg">Support Telegram</label><input id="st-tg" name="support_telegram" class="input mono text-[11px]" maxlength="200" placeholder="https://t.me/accspoint_support" value="' + esc(s.support_telegram || '') + '">' + fieldHint('Must be a full <span class="mono">https://t.me/username</span> link.') + '</div>' +
              '</div>' + saveBar('Updates the header brand, footer and support buttons.') +
            '</form>' +
            // Tracking
            '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="tracking" novalidate>' +
              '<div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="line-chart" class="h-4 w-4 text-[#c81e1e]"></i>Tracking &amp; analytics</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Scripts are injected client-side on public pages only when an ID is configured. Leave blank to disable.</p></div>' +
              '<div><label class="label" for="st-ga4">Google Analytics 4 measurement ID</label><input id="st-ga4" name="ga4_id" class="input mono uppercase" maxlength="40" placeholder="G-XXXXXXXXXX" value="' + esc(s.ga4_id || '') + '">' + fieldHint('Format <span class="mono">G-XXXXXXXXXX</span> (letters and numbers).') + '</div>' +
              '<div><label class="label" for="st-gtm">Google Tag Manager container ID</label><input id="st-gtm" name="gtm_id" class="input mono uppercase" maxlength="40" placeholder="GTM-XXXXXXX" value="' + esc(s.gtm_id || '') + '">' + fieldHint('Format <span class="mono">GTM-XXXXXXX</span>.') + '</div>' +
              '<div><label class="label" for="st-pixel">Meta Pixel ID</label><input id="st-pixel" name="meta_pixel_id" class="input mono" maxlength="40" inputmode="numeric" placeholder="18–20 digits, e.g. 123456789012345678" value="' + esc(s.meta_pixel_id || '') + '">' + fieldHint('Exactly 18–20 digits.') + '</div>' + saveBar('Saved IDs apply to the storefront on the next page load.') +
            '</form>' +
            // Deposits
            '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="deposits" novalidate>' +
              '<div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="wallet" class="h-4 w-4 text-[#c81e1e]"></i>Deposits &amp; wallet fallbacks</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Global minimum and fallback addresses. Active receiving wallets are managed on the <a href="/admin/deposits" data-link class="link">Crypto Deposits &amp; Wallets</a> page.</p></div>' +
              '<div><label class="label" for="st-min">Global minimum deposit ($) *</label><input id="st-min" name="min_deposit" class="input mono" inputmode="decimal" placeholder="1.00" value="' + esc(s.min_deposit || '1.00') + '">' + fieldHint('Between $1.00 and $100,000.00. The effective minimum per wallet is the larger of this and the wallet minimum.') + '</div>' +
              '<div><label class="label" for="st-trc">TRC20 fallback address</label><input id="st-trc" name="trc20_fallback_address" class="input mono text-[11px]" maxlength="80" placeholder="T… (20–64 letters/digits)" value="' + esc(s.trc20_fallback_address || '') + '">' + fieldHint('Used in the deposit wizard only if no active TRC20 wallet is configured.') + '</div>' +
              '<div><label class="label" for="st-bep">BEP20 fallback address</label><input id="st-bep" name="bep20_fallback_address" class="input mono text-[11px]" maxlength="80" placeholder="0x… (42 hex characters)" value="' + esc(s.bep20_fallback_address || '') + '">' + fieldHint('Used only if no active BEP20 wallet is configured.') + '</div>' + saveBar('Overrides lower wallet minimums only when larger.') +
            '</form>' +
            // Registration & Google
            '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="registration" novalidate>' +
              '<div class="flex flex-wrap items-start justify-between gap-2"><div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="shield-check" class="h-4 w-4 text-[#c81e1e]"></i>Registration &amp; Google sign-in</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Manual approval for email sign-ups and Google Identity Services configuration.</p></div><span class="badge ' + (s.google_oauth_enabled ? 'badge-success' : 'badge-warn') + '"><i data-lucide="' + (s.google_oauth_enabled ? 'check-circle-2' : 'alert-triangle') + '" class="h-3 w-3"></i>Google OAuth ' + (s.google_oauth_enabled ? 'configured' : 'not configured') + '</span></div>' +
              '<label class="flex cursor-pointer items-start gap-2.5 rounded-[5px] border border-zinc-200 p-3 dark:border-zinc-700"><input type="checkbox" name="require_manual_approval" class="mt-0.5 h-4 w-4 accent-[#c81e1e]"' + (s.require_manual_approval ? ' checked' : '') + '><span><span class="block text-xs font-semibold">Require manual email approval</span><span class="mt-0.5 block text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">ON: email registrations start as PENDING and wait for approval on the Users page. OFF: email registrations activate instantly. Google sign-ins always activate instantly.</span></span></label>' +
              '<div><label class="label" for="st-google">Google OAuth client ID</label><input id="st-google" name="google_client_id" class="input mono text-[11px]" maxlength="200" placeholder="1234567890-abc123.apps.googleusercontent.com" value="' + esc(s.google_client_id || '') + '">' + fieldHint('Ends with <span class="mono">.apps.googleusercontent.com</span>. Add this site\'s origin to <em>Authorized JavaScript origins</em> in Google Cloud Console. A server env var <span class="mono">GOOGLE_CLIENT_ID</span> is used as fallback.') + '</div>' + saveBar('Google sign-in skips manual approval entirely.') +
            '</form>' +
            // Password
            '<form class="card space-y-3 p-4 sm:p-5 xl:col-span-2" data-password-form novalidate>' +
              '<div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="key-square" class="h-4 w-4 text-[#c81e1e]"></i>Change admin password</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Signed in as <span class="font-semibold text-zinc-700 dark:text-zinc-200">' + esc((AP.state.user && AP.state.user.email) || '') + '</span>. Other admin sessions are signed out after a change.</p></div>' +
              '<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">' +
                '<div><label class="label" for="pw-cur">Current password *</label><input id="pw-cur" name="currentPassword" type="password" class="input" autocomplete="current-password" maxlength="128"></div>' +
                '<div><label class="label" for="pw-new">New password *</label><input id="pw-new" name="newPassword" type="password" class="input" autocomplete="new-password" maxlength="128">' + fieldHint('8–128 characters with at least one letter and one number.') + '</div>' +
                '<div><label class="label" for="pw-conf">Confirm new password *</label><input id="pw-conf" name="confirmPassword" type="password" class="input" autocomplete="new-password" maxlength="128"></div>' +
              '</div>' +
              '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
              '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between"><p class="text-[11px] text-zinc-500 dark:text-zinc-400">You stay signed in on this device.</p><button type="submit" class="btn btn-primary" data-save><i data-lucide="key-round"></i>Update password</button></div>' +
            '</form>' +
          '</div>' +
      '</section>';

    const heroPanel =
      '<section data-st-panel="hero" class="' + panelClass('hero') + '">' +
        '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="hero" novalidate>' +
          '<div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="megaphone" class="h-4 w-4 text-[#c81e1e]"></i>Header &amp; Hero content</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">The eyebrow label, headline, description and stat cards shown at the top of the homepage. Changes go live as soon as you save.</p></div>' +
          '<div class="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">' +
            '<div class="sm:col-span-8"><label class="label" for="st-hero-eyebrow">Eyebrow label</label><input id="st-hero-eyebrow" name="hero_eyebrow" class="input" maxlength="120" placeholder="Instant digital delivery" value="' + esc(s.hero_eyebrow || '') + '">' + fieldHint('Small uppercase label shown above the headline.') + '</div>' +
            '<div class="sm:col-span-4">' + inlineToggle('name="hero_eyebrow_enabled"', s.hero_eyebrow_enabled !== false, 'Show eyebrow') + '<p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">Uncheck to hide the eyebrow.</p></div>' +
          '</div>' +
          '<div><label class="label" for="st-hero-heading">Main heading *</label><textarea id="st-hero-heading" name="hero_heading" class="input" rows="2" maxlength="180" placeholder="Genuine software keys, accounts &amp; subscriptions.">' + esc(s.hero_heading || '') + '</textarea>' + fieldHint('Line breaks are displayed as line breaks on the homepage.') + '</div>' +
          '<div><label class="label" for="st-hero-desc">Description</label><textarea id="st-hero-desc" name="hero_description" class="input" rows="3" maxlength="1000" placeholder="Pay from your crypto-funded wallet…">' + esc(s.hero_description || '') + '</textarea>' + fieldHint('Line breaks are preserved.') + '</div>' +
          '<div class="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800"><div><p class="label mb-0">Hero stat cards</p><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Up to 6 cards, reorderable. Auto cards pull live totals (Listings, Keys shown); manual cards show the value you enter.</p></div><button type="button" class="btn btn-secondary btn-sm" data-add-stat><i data-lucide="plus"></i>Add stat card</button></div>' +
          '<div class="space-y-2.5" data-stats-list>' + heroStats.map(statRowHtml).join('') + '</div>' +
          '<div class="rounded-[6px] border border-dashed border-zinc-300 bg-zinc-50/60 p-4 dark:border-zinc-700 dark:bg-zinc-900/40"><p class="label">Homepage hero preview</p><div data-hero-preview class="mt-2"></div></div>' +
          saveBar('Hero content and stat cards are shown on the homepage and mobile hero.', 'Save Changes') +
        '</form>' +
      '</section>';

    const footerPanel =
      '<section data-st-panel="footer" class="' + panelClass('footer') + '">' +
        '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="footer" novalidate>' +
          '<div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="layout-template" class="h-4 w-4 text-[#c81e1e]"></i>Footer Content</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Footer brand, description and logo. Social links, navigation columns and contact details live in their own sections.</p></div>' +
          '<div><label class="label" for="st-footer-brand">Brand name *</label><input id="st-footer-brand" name="footer_brand_name" class="input" maxlength="60" placeholder="AccsPoint" value="' + esc(s.footer_brand_name || '') + '">' + fieldHint('Shown in the footer brand line and copyright. A trailing "Point" is highlighted in the accent color.') + '</div>' +
          '<div><label class="label" for="st-footer-desc">Brand description</label><textarea id="st-footer-desc" name="footer_description" class="input" rows="3" maxlength="800" placeholder="Digital accounts, license keys and subscriptions…">' + esc(s.footer_description || '') + '</textarea></div>' +
          toggleCard('footer_description_enabled', s.footer_description_enabled !== false, 'Show brand description', 'Hides the paragraph under the footer logo when unchecked.') +
          '<div class="border-t border-zinc-200 pt-3 dark:border-zinc-800"><label class="label" for="st-footer-logo">Footer logo</label>' +
            '<div class="flex flex-col gap-2 sm:flex-row sm:items-center">' +
              '<img data-logo-preview src="' + esc(s.footer_logo || '/logo-64.png') + '" alt="" class="h-11 w-11 shrink-0 rounded-[6px] border border-zinc-200 bg-white object-contain p-1 dark:border-zinc-700 dark:bg-zinc-900">' +
              '<input id="st-footer-logo" name="footer_logo" class="input mono flex-1 text-[11px]" maxlength="500" placeholder="/uploads/logo.png or https://…" value="' + esc(s.footer_logo || '') + '">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-logo-upload><i data-lucide="upload"></i>Upload</button>' +
              '<button type="button" class="btn btn-ghost btn-sm" data-logo-clear>Use default</button>' +
              '<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only" data-logo-file tabindex="-1">' +
            '</div>' + fieldHint('PNG, JPG, WEBP or GIF up to 2 MB. Leave blank to use the default mark.') +
          '</div>' +
          '<div class="flex flex-wrap items-center gap-2 rounded-[5px] border border-zinc-200 bg-zinc-50/60 p-3 text-[11px] text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900/40 dark:text-zinc-400"><span>Related sections:</span><button type="button" class="font-semibold text-[#c81e1e] hover:underline" data-goto-tab="social">Social Media</button><span>&middot;</span><button type="button" class="font-semibold text-[#c81e1e] hover:underline" data-goto-tab="navigation">Footer Navigation</button><span>&middot;</span><button type="button" class="font-semibold text-[#c81e1e] hover:underline" data-goto-tab="contact">Contact Information</button></div>' +
          saveBar('Brand name, description and logo shown in the storefront footer.', 'Save Changes') +
        '</form>' +
      '</section>';

    const socialPanel =
      '<section data-st-panel="social" class="' + panelClass('social') + '">' +
        '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="social" novalidate>' +
          '<div class="flex flex-wrap items-start justify-between gap-2"><div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="share-2" class="h-4 w-4 text-[#c81e1e]"></i>Social Media</h2><p class="mt-0.5 max-w-2xl text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">Icons shown under the footer brand. External links open in a new tab, email links open the mail client, phone numbers open the dialer, and <span class="mono">#chat</span> opens Support Messenger. Up to 12 links.</p></div><button type="button" class="btn btn-secondary btn-sm" data-add-social><i data-lucide="plus"></i>Add social link</button></div>' +
          '<div class="space-y-2.5" data-socials-list>' + socials.map(socialRowHtml).join('') + '</div>' +
          fieldHint('Suggested icons: <span class="mono">send</span> (Telegram), <span class="mono">facebook</span>, <span class="mono">instagram</span>, <span class="mono">twitter</span> (X), <span class="mono">whatsapp</span>, <span class="mono">youtube</span>, <span class="mono">globe</span> (website), <span class="mono">mail</span> (email).') +
          saveBar('Social icons appear beside the footer brand on every storefront page.', 'Save Changes') +
        '</form>' +
      '</section>';

    const navigationPanel =
      '<section data-st-panel="navigation" class="' + panelClass('navigation') + '">' +
        '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="navigation" novalidate>' +
          '<div class="flex flex-wrap items-start justify-between gap-2"><div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="list" class="h-4 w-4 text-[#c81e1e]"></i>Footer Navigation</h2><p class="mt-0.5 max-w-2xl text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">Columns and links shown in the footer. Up to 8 columns and 20 links per column. Internal paths like <span class="mono">/deals</span> use in-app navigation; <span class="mono">https://…</span> links open in a new tab; <span class="mono">#chat</span> opens Support Messenger.</p></div><button type="button" class="btn btn-secondary btn-sm" data-add-column><i data-lucide="plus"></i>Add column</button></div>' +
          '<div class="space-y-3" data-columns-list>' + columns.map(columnRowHtml).join('') + '</div>' +
          '<p class="field-hint">Keep URLs as real page paths. <span class="mono">Support Messenger</span> with URL <span class="mono">#chat</span> opens the live chat widget instead of navigating.</p>' +
          saveBar('Footer columns and links are shown on every storefront page.', 'Save Changes') +
        '</form>' +
      '</section>';

    const contactPanel =
      '<section data-st-panel="contact" class="' + panelClass('contact') + '">' +
        '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="contact" novalidate>' +
          '<div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="headset" class="h-4 w-4 text-[#c81e1e]"></i>Contact Information</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Contact block shown in the footer and used by Contact pages, Direct Contact and warranty placeholders. Enable or disable each item independently.</p></div>' +
          '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
            '<div><label class="label" for="st-contact-heading">Section heading</label><input id="st-contact-heading" name="contact_heading" class="input" maxlength="60" value="' + esc(s.contact_heading || 'Contact') + '"></div>' +
            '<div><label class="label" for="st-contact-extra">Extra text</label><input id="st-contact-extra" name="contact_extra_text" class="input" maxlength="200" placeholder="Crypto deposits only" value="' + esc(s.contact_extra_text || '') + '"></div>' +
            '<div><label class="label" for="st-contact-email">Support email *</label><input id="st-contact-email" name="support_email" type="email" class="input" maxlength="190" value="' + esc(s.support_email || '') + '">' + fieldHint('Used on the Contact page and <span class="mono">{support_email}</span> placeholders.') + '</div>' +
            '<div><label class="label" for="st-contact-tg">Telegram support URL</label><input id="st-contact-tg" name="support_telegram" class="input mono text-[11px]" maxlength="200" placeholder="https://t.me/accspoint_support" value="' + esc(s.support_telegram || '') + '"></div>' +
            '<div><label class="label" for="st-contact-phone">Phone <span class="font-normal normal-case text-zinc-400">(optional)</span></label><input id="st-contact-phone" name="contact_phone" class="input" maxlength="40" placeholder="+1 555 010 2030" value="' + esc(s.contact_phone || '') + '"></div>' +
            '<div><label class="label" for="st-contact-wa">WhatsApp <span class="font-normal normal-case text-zinc-400">(optional)</span></label><input id="st-contact-wa" name="contact_whatsapp" class="input" maxlength="200" placeholder="https://wa.me/15550102030 or +15550102030" value="' + esc(s.contact_whatsapp || '') + '"></div>' +
          '</div>' +
          '<div class="grid grid-cols-1 gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800 sm:grid-cols-2">' +
            toggleCard('contact_email_enabled', s.contact_email_enabled !== false, 'Show support email', 'Email link in the footer contact block.') +
            toggleCard('contact_telegram_enabled', s.contact_telegram_enabled !== false, 'Show Telegram link', 'Telegram support link in the footer contact block.') +
            toggleCard('contact_extra_enabled', s.contact_extra_enabled !== false, 'Show extra text', 'Short note under the contact links.') +
            toggleCard('contact_phone_enabled', !!s.contact_phone_enabled, 'Show phone number', 'Optional phone link in the footer contact block.') +
            toggleCard('contact_whatsapp_enabled', !!s.contact_whatsapp_enabled, 'Show WhatsApp', 'Phone number or https://wa.me/ link.') +
          '</div>' +
          saveBar('Contact details are displayed in the footer and support areas.', 'Save Changes') +
        '</form>' +
      '</section>';

    const featuresPanel =
      '<section data-st-panel="features" class="' + panelClass('features') + '">' +
        '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="features" novalidate>' +
          '<div class="flex flex-wrap items-start justify-between gap-2"><div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="layout-grid" class="h-4 w-4 text-[#c81e1e]"></i>Marketplace Feature Cards</h2><p class="mt-0.5 max-w-2xl text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">Cards shown above the footer on the homepage. Add, remove, reorder, enable or disable each card. Up to 12 cards.</p></div><button type="button" class="btn btn-secondary btn-sm" data-add-feature><i data-lucide="plus"></i>Add feature card</button></div>' +
          '<div class="space-y-2.5" data-features-list>' + features.map(featureRowHtml).join('') + '</div>' +
          saveBar('Feature cards appear on the homepage above the footer.', 'Save Changes') +
        '</form>' +
      '</section>';

    const warrantyPanel =
      '<section data-st-panel="warranty" class="' + panelClass('warranty') + '">' +
        '<form class="card space-y-3 p-4 sm:p-5" data-settings-form="warranty" data-support-email="' + esc(s.support_email || '') + '" novalidate>' +
          '<div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="shield-check" class="h-4 w-4 text-[#c81e1e]"></i>Warranty &amp; Purchase Instructions</h2><p class="mt-0.5 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">Global warranty copy shown after purchase, in Purchases &amp; Keys and on product pages. Individual products can override these fields from their Add/Edit form. Each element can be hidden independently.</p></div>' +
          '<div class="rounded-[5px] border border-zinc-200 bg-zinc-50/60 p-3 text-[11px] leading-relaxed text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900/40 dark:text-zinc-400"><p class="font-semibold text-zinc-700 dark:text-zinc-200">Placeholders</p><p class="mt-1 flex flex-wrap gap-1.5">' + ['{product_name}', '{warranty_duration}', '{warranty_expiry}', '{purchase_date}', '{customer_name}', '{support_email}'].map((p) => '<code class="mono rounded-[3px] border border-zinc-200 bg-white px-1.5 py-0.5 text-[10.5px] dark:border-zinc-700 dark:bg-zinc-900">' + p + '</code>').join('') + '</p><p class="mt-1.5"><span class="mono">{warranty_expiry}</span> is calculated per order from the actual purchase date plus the product warranty duration. Unknown placeholders are stripped automatically so customers never see raw <span class="mono">{...}</span> tokens.</p></div>' +
          warrantyFieldHtml('warranty_heading', 'Heading', s.warranty_heading, s.warranty_heading_enabled !== false, 1, 'Shown at the top of the warranty block.', 'Save your key now') +
          warrantyFieldHtml('warranty_message', 'Default warranty message', s.warranty_message, s.warranty_message_enabled !== false, 3, 'Main warranty notice. Supports line breaks and placeholders.', 'Warranty is valid until {warranty_expiry}.') +
          warrantyFieldHtml('warranty_key_security', 'Key security instructions', s.warranty_key_security, s.warranty_key_security_enabled !== false, 2, 'Security reminder shown with the purchase message.', 'Do not share your keys publicly.') +
          warrantyFieldHtml('warranty_replacement', 'Replacement instructions', s.warranty_replacement, s.warranty_replacement_enabled !== false, 2, 'Explain how customers request a warranty replacement.', 'If a key does not work, open a Warranty Replacement request from your dashboard.') +
          warrantyFieldHtml('warranty_support', 'Support contact line', s.warranty_support, s.warranty_support_enabled !== false, 2, 'Support instructions. Use <span class="mono">{support_email}</span> to insert the configured support email.', 'Questions? Contact {support_email}.') +
          '<div class="rounded-[6px] border border-dashed border-zinc-300 bg-zinc-50/60 p-4 dark:border-zinc-700 dark:bg-zinc-900/40"><p class="label">Preview (sample purchase — 30 Days from today)</p><div data-warranty-preview class="mt-2"></div></div>' +
          saveBar('Global warranty settings apply to all products unless a product enables its own override.', 'Save Changes') +
        '</form>' +
      '</section>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Settings', 'Store identity, tracking, deposits, registration, and the storefront content shown across the marketplace: hero, footer, social links, navigation, contact details, feature cards and warranty instructions.') +
        '<div class="card p-1.5"><nav class="flex gap-1 overflow-x-auto" aria-label="Settings sections" role="tablist">' +
          TABS.map((t) => '<button type="button" role="tab" data-st-tab="' + t[0] + '" aria-selected="' + (t[0] === initialTab ? 'true' : 'false') + '" class="' + tabBase + (t[0] === initialTab ? tabActive : tabInactive) + '"><i data-lucide="' + t[2] + '" class="h-3.5 w-3.5"></i>' + esc(t[1]) + '</button>').join('') +
        '</nav></div>' +
        generalHtml + heroPanel + footerPanel + socialPanel + navigationPanel + contactPanel + featuresPanel + warrantyPanel +
      '</div>';

    return {
      layout: 'admin', adminSection: 'settings', title: 'Settings', docTitle: 'Settings — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const dirtyForms = new Set();
        const FIELDS = {
          general: ['site_name', 'support_email', 'support_telegram'],
          tracking: ['ga4_id', 'gtm_id', 'meta_pixel_id'],
          deposits: ['min_deposit', 'trc20_fallback_address', 'bep20_fallback_address'],
          registration: ['require_manual_approval', 'google_client_id']
        };
        function markDirty(form) {
          if (!form) return;
          dirtyForms.add(form);
          const badge = form.querySelector('[data-dirty-badge]');
          if (badge) badge.classList.remove('hidden');
        }
        function clearDirty(form) {
          if (!form) return;
          dirtyForms.delete(form);
          const badge = form.querySelector('[data-dirty-badge]');
          if (badge) badge.classList.add('hidden');
        }
        function touch(form) { markDirty(form); refreshPreviews(form); }

        // ---------- Section tabs ----------
        function activateTab(name, updateUrl) {
          if (!TABS.some((t) => t[0] === name)) name = 'general';
          main.querySelectorAll('[data-st-tab]').forEach((btn) => {
            const on = btn.getAttribute('data-st-tab') === name;
            btn.className = tabBase + (on ? tabActive : tabInactive);
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          main.querySelectorAll('[data-st-panel]').forEach((p) => p.classList.toggle('hidden', p.getAttribute('data-st-panel') !== name));
          if (updateUrl !== false) {
            const url = new URL(location.href);
            if (name === 'general') url.searchParams.delete('tab'); else url.searchParams.set('tab', name);
            history.replaceState({}, '', url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : ''));
          }
        }
        main.querySelectorAll('[data-st-tab]').forEach((btn) => btn.addEventListener('click', () => activateTab(btn.getAttribute('data-st-tab'))));
        activateTab(initialTab, false);
        main.addEventListener('click', (e) => {
          const goto = e.target.closest ? e.target.closest('[data-goto-tab]') : null;
          if (!goto) return;
          activateTab(goto.getAttribute('data-goto-tab'));
          const host = main.closest('.overflow-y-auto') || main;
          if (host && host.scrollTo) host.scrollTo({ top: 0, behavior: 'smooth' });
        });

        // ---------- Dirty tracking + unsaved change guard ----------
        const onEdit = (e) => {
          const form = e.target && e.target.closest ? e.target.closest('[data-settings-form]') : null;
          if (!form) return;
          markDirty(form);
          refreshPreviews(form);
        };
        main.addEventListener('input', onEdit);
        main.addEventListener('change', onEdit);
        const onBeforeUnload = (e) => {
          if (!dirtyForms.size) return;
          e.preventDefault();
          e.returnValue = '';
          return '';
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        const onDocClick = (e) => {
          if (!dirtyForms.size) return;
          const a = e.target && e.target.closest ? e.target.closest('a[data-link]') : null;
          if (!a) return;
          const href = a.getAttribute('href') || '';
          if (!href || a.target === '_blank') return;
          e.preventDefault();
          e.stopPropagation();
          AP.confirm({ title: 'Unsaved changes', message: 'You have unsaved changes in Settings. Leave this page and discard them?', confirmText: 'Discard & leave', cancelText: 'Stay', danger: true }).then((ok) => {
            if (!ok) return;
            dirtyForms.clear();
            document.removeEventListener('click', onDocClick, true);
            window.removeEventListener('beforeunload', onBeforeUnload);
            AP.navigate(href);
          });
        };
        document.addEventListener('click', onDocClick, true);
        AP.onCleanup(() => {
          window.removeEventListener('beforeunload', onBeforeUnload);
          document.removeEventListener('click', onDocClick, true);
        });

        // ---------- Repeatable row helpers ----------
        function bindListOps(form, cfg) {
          form.addEventListener('click', async (e) => {
            const add = e.target.closest(cfg.addAttr);
            if (add) {
              const list = form.querySelector(cfg.listSel);
              if (list.querySelectorAll(cfg.rowSel).length >= cfg.max) { AP.toast(cfg.maxMsg, 'error'); return; }
              list.insertAdjacentHTML('beforeend', cfg.rowHtml(cfg.defaultItem || {}));
              AP.icons(); touch(form); return;
            }
            const row = e.target.closest(cfg.rowSel);
            if (!row) return;
            if (e.target.closest('[data-del-row]')) {
              const ok = await AP.confirm({ title: cfg.delTitle, message: cfg.delMessage, confirmText: 'Remove', cancelText: 'Keep', danger: true });
              if (!ok) return;
              row.remove(); touch(form); return;
            }
            if (e.target.closest('[data-move-up]')) {
              if (row.previousElementSibling) { row.parentNode.insertBefore(row, row.previousElementSibling); touch(form); }
              return;
            }
            if (e.target.closest('[data-move-down]')) {
              if (row.nextElementSibling) { row.parentNode.insertBefore(row.nextElementSibling, row); touch(form); }
              return;
            }
          });
        }

        const heroForm = main.querySelector('[data-settings-form="hero"]');
        if (heroForm) {
          bindListOps(heroForm, {
            addAttr: '[data-add-stat]', rowSel: '[data-stat-row]', listSel: '[data-stats-list]', max: 6,
            maxMsg: 'At most 6 hero stat cards are allowed.', rowHtml: statRowHtml, defaultItem: { mode: 'manual', enabled: true, icon: 'shield-check' },
            delTitle: 'Remove stat card?', delMessage: 'This stat card will be removed from the hero preview. Save Changes to apply.'
          });
          heroForm.addEventListener('change', (e) => {
            const modeSel = e.target.closest('[data-stat-mode]');
            if (!modeSel) return;
            const row = modeSel.closest('[data-stat-row]');
            if (!row) return;
            const auto = modeSel.value === 'auto';
            const vw = row.querySelector('[data-stat-value-wrap]'), dw = row.querySelector('[data-stat-dynamic-wrap]');
            if (vw) vw.classList.toggle('hidden', auto);
            if (dw) dw.classList.toggle('hidden', !auto);
          });
        }

        const socialForm = main.querySelector('[data-settings-form="social"]');
        if (socialForm) {
          bindListOps(socialForm, {
            addAttr: '[data-add-social]', rowSel: '[data-social-row]', listSel: '[data-socials-list]', max: 12,
            maxMsg: 'At most 12 social links are allowed.', rowHtml: socialRowHtml, defaultItem: { enabled: true, icon: 'globe' },
            delTitle: 'Remove social link?', delMessage: 'This link will be removed from the footer. Save Changes to apply.'
          });
        }

        const featuresForm = main.querySelector('[data-settings-form="features"]');
        if (featuresForm) {
          bindListOps(featuresForm, {
            addAttr: '[data-add-feature]', rowSel: '[data-feature-row]', listSel: '[data-features-list]', max: 12,
            maxMsg: 'At most 12 feature cards are allowed.', rowHtml: featureRowHtml, defaultItem: { enabled: true, icon: 'sparkles' },
            delTitle: 'Remove feature card?', delMessage: 'This card will be removed from the homepage. Save Changes to apply.'
          });
        }

        const navForm = main.querySelector('[data-settings-form="navigation"]');
        if (navForm) {
          navForm.addEventListener('click', async (e) => {
            if (e.target.closest('[data-add-column]')) {
              const list = navForm.querySelector('[data-columns-list]');
              if (list.querySelectorAll('[data-column-row]').length >= 8) { AP.toast('At most 8 footer navigation columns are allowed.', 'error'); return; }
              list.insertAdjacentHTML('beforeend', columnRowHtml({ enabled: true, links: [] }));
              AP.icons(); touch(navForm); return;
            }
            const addLink = e.target.closest('[data-add-link]');
            if (addLink) {
              const col = addLink.closest('[data-column-row]');
              const linkList = col.querySelector('[data-links-list]');
              if (linkList.querySelectorAll('[data-link-row]').length >= 20) { AP.toast('A column can have at most 20 links.', 'error'); return; }
              linkList.insertAdjacentHTML('beforeend', linkRowHtml({ enabled: true }));
              AP.icons(); touch(navForm); return;
            }
            const linkRow = e.target.closest('[data-link-row]');
            if (linkRow) {
              if (e.target.closest('[data-del-row]')) {
                const ok = await AP.confirm({ title: 'Remove navigation link?', message: 'This link will be removed from its footer column. Save Changes to apply.', confirmText: 'Remove', cancelText: 'Keep', danger: true });
                if (!ok) return;
                linkRow.remove(); touch(navForm); return;
              }
              if (e.target.closest('[data-move-up]')) { if (linkRow.previousElementSibling) { linkRow.parentNode.insertBefore(linkRow, linkRow.previousElementSibling); touch(navForm); } return; }
              if (e.target.closest('[data-move-down]')) { if (linkRow.nextElementSibling) { linkRow.parentNode.insertBefore(linkRow.nextElementSibling, linkRow); touch(navForm); } return; }
              return;
            }
            const colRow = e.target.closest('[data-column-row]');
            if (!colRow) return;
            if (e.target.closest('[data-del-row]')) {
              const ok = await AP.confirm({ title: 'Remove footer column?', message: 'This column and its links will be removed from the footer. Save Changes to apply.', confirmText: 'Remove', cancelText: 'Keep', danger: true });
              if (!ok) return;
              colRow.remove(); touch(navForm); return;
            }
            if (e.target.closest('[data-move-up]')) { if (colRow.previousElementSibling) { colRow.parentNode.insertBefore(colRow, colRow.previousElementSibling); touch(navForm); } return; }
            if (e.target.closest('[data-move-down]')) { if (colRow.nextElementSibling) { colRow.parentNode.insertBefore(colRow.nextElementSibling, colRow); touch(navForm); } return; }
          });
        }

        // ---------- Footer logo upload ----------
        const footerForm = main.querySelector('[data-settings-form="footer"]');
        if (footerForm) {
          const logoInput = footerForm.querySelector('[name="footer_logo"]');
          const logoPrev = footerForm.querySelector('[data-logo-preview]');
          const logoFile = footerForm.querySelector('[data-logo-file]');
          const paintLogo = () => { const v = logoInput.value.trim(); logoPrev.src = v || '/logo-64.png'; };
          logoInput.addEventListener('input', paintLogo);
          footerForm.querySelector('[data-logo-upload]').addEventListener('click', () => logoFile.click());
          footerForm.querySelector('[data-logo-clear]').addEventListener('click', () => { logoInput.value = ''; paintLogo(); touch(footerForm); });
          logoFile.addEventListener('change', async () => {
            const f = logoFile.files && logoFile.files[0]; if (!f) return;
            const btn = footerForm.querySelector('[data-logo-upload]'); const old = btn.innerHTML;
            btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Uploading';
            try {
              const up = await AP.admin.uploadFile(f, 'image');
              logoInput.value = up.url || ''; paintLogo(); touch(footerForm);
              AP.toast('Logo uploaded. Save Changes to apply.');
            } catch (err) {
              AP.toast(err.message || 'Upload failed.', 'error');
            }
            btn.disabled = false; btn.innerHTML = old; AP.icons(); logoFile.value = '';
          });
        }

        // ---------- Initial previews ----------
        ['hero', 'warranty'].forEach((k) => { const f = main.querySelector('[data-settings-form="' + k + '"]'); if (f) refreshPreviews(f); });

        // ---------- Settings form submits ----------
        main.querySelectorAll('[data-settings-form]').forEach((form) => {
          const kind = form.getAttribute('data-settings-form');
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = form.querySelector('[data-save]');
            if (!btn || btn.disabled) return;
            const errBox = form.querySelector('[data-form-error]');
            if (errBox) errBox.classList.add('hidden');
            let payload;
            if (FIELDS[kind]) {
              payload = {};
              FIELDS[kind].forEach((name) => {
                const el = form.querySelector('[name="' + name + '"]');
                if (!el) return;
                if (el.type === 'checkbox') payload[name] = el.checked; else payload[name] = el.value.trim();
              });
            } else {
              payload = buildContentPayload(kind, form);
              const msg = validateContent(kind, payload);
              if (msg) { AP.admin.formError(form, msg); return; }
            }
            const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Saving';
            try {
              const res = await AP.api('/admin/settings', { method: 'PUT', body: payload });
              AP.toast(res.message || 'Settings saved.');
              clearDirty(form);
              dirtyForms.clear();
              document.removeEventListener('click', onDocClick, true);
              window.removeEventListener('beforeunload', onBeforeUnload);
              if (AP.loadConfig) await AP.loadConfig(true);
              await AP.admin.reload();
            } catch (err) {
              btn.disabled = false; btn.innerHTML = old; AP.icons();
              AP.admin.formError(form, err.message || 'Could not save settings.');
            }
          });
        });

        // ---------- Password form ----------
        const pwForm = main.querySelector('[data-password-form]');
        pwForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = pwForm.querySelector('[data-save]');
          if (btn.disabled) return;
          const g = (n) => pwForm.querySelector('[name="' + n + '"]').value;
          const cur = g('currentPassword'), np = g('newPassword'), cf = g('confirmPassword');
          if (!cur) { AP.admin.formError(pwForm, 'Enter your current admin password.'); pwForm.querySelector('[name="currentPassword"]').focus(); return; }
          if (np.length < 8 || np.length > 128) { AP.admin.formError(pwForm, 'New password must be between 8 and 128 characters.'); pwForm.querySelector('[name="newPassword"]').focus(); return; }
          if (!/[A-Za-z]/.test(np) || !/\d/.test(np)) { AP.admin.formError(pwForm, 'New password must include at least one letter and one number.'); pwForm.querySelector('[name="newPassword"]').focus(); return; }
          if (np !== cf) { AP.admin.formError(pwForm, 'New password and confirmation do not match.'); pwForm.querySelector('[name="confirmPassword"]').focus(); return; }
          if (np === cur) { AP.admin.formError(pwForm, 'New password must be different from the current one.'); pwForm.querySelector('[name="newPassword"]').focus(); return; }
          const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Updating';
          try {
            const res = await AP.api('/admin/settings/password', { method: 'POST', body: { currentPassword: cur, newPassword: np } });
            AP.toast(res.message || 'Admin password updated.');
            pwForm.reset();
            btn.disabled = false; btn.innerHTML = old; AP.icons();
          } catch (err) {
            btn.disabled = false; btn.innerHTML = old; AP.icons();
            AP.admin.formError(pwForm, err.message || 'Could not update password.');
          }
        });

      }
    };
  }

  AP.addRoute('/admin/audit', auditView);
  AP.addRoute('/admin/settings', settingsView);
})();

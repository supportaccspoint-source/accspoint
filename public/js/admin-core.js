/* AccsPoint admin core: shared helpers, overview dashboard, reports. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  // ---------- Shared admin helpers ----------
  AP.admin.head = function (title, subtitle, actions) {
    return '<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">' +
      '<div class="min-w-0"><h1 class="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 sm:text-2xl">' + esc(title) + '</h1>' + (subtitle ? '<p class="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + subtitle + '</p>' : '') + '</div>' +
      (actions ? '<div class="flex shrink-0 flex-wrap items-center gap-2">' + actions + '</div>' : '') + '</div>';
  };
  AP.admin.thumb = function (item, sizeCls) {
    const cls = sizeCls || 'h-8 w-8';
    const inner = item && item.image_url
      ? '<img src="' + esc(item.image_url) + '" alt="" class="h-full w-full object-cover">'
      : '<span aria-hidden="true">' + esc((item && item.emoji) || '📦') + '</span>';
    return '<span class="inline-flex ' + cls + ' shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-zinc-200 bg-zinc-50 text-sm dark:border-zinc-700 dark:bg-zinc-900">' + inner + '</span>';
  };
  AP.admin.stat = function (label, value, sub, icon, opts) {
    opts = opts || {};
    return '<div class="card p-4">' +
      '<div class="flex items-start justify-between gap-2"><p class="stat-label">' + esc(label) + '</p><span class="icon-tile-sm"><i data-lucide="' + (icon || 'activity') + '" class="h-4 w-4 ' + (opts.tone || 'text-zinc-500 dark:text-zinc-400') + '"></i></span></div>' +
      '<p class="' + (opts.mono === false ? '' : 'mono ') + 'mt-2 text-[22px] font-bold leading-none tracking-tight text-zinc-900 dark:text-zinc-100">' + esc(value) + '</p>' +
      (sub ? '<p class="mt-1.5 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + sub + '</p>' : '') +
      '</div>';
  };
  AP.admin.empty = function (title, sub, icon) {
    return '<div class="px-6 py-12 text-center"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="' + (icon || 'inbox') + '" class="h-5 w-5 text-zinc-400"></i></div><h3 class="mt-3 text-sm font-semibold">' + esc(title) + '</h3>' + (sub ? '<p class="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(sub) + '</p>' : '') + '</div>';
  };
  AP.admin.setSummary = function (summary) {
    AP.state.adminSummary = summary || {};
    const s = AP.state.adminSummary;
    document.querySelectorAll('[data-badge]').forEach((el) => {
      const k = el.getAttribute('data-badge');
      const v = Number(s[k] || 0);
      el.textContent = v > 99 ? '99+' : String(v);
      if (v > 0) el.classList.remove('hidden'); else el.classList.add('hidden');
    });
  };
  AP.refreshAdminSummary = async function () {
    try { const r = await AP.api('/admin/summary', { noAuthRedirect: true }); AP.admin.setSummary(r); return r; } catch (e) { return null; }
  };
  AP.admin.uploadFile = async function (file, type) {
    if (!file) throw new Error('Choose a file first.');
    const fd = new FormData();
    fd.append('file', file);
    return AP.api('/admin/upload?type=' + encodeURIComponent(type || 'image'), { method: 'POST', body: fd });
  };
  AP.admin.formError = function (form, message) {
    let el = form.querySelector('[data-form-error]');
    if (!el) { el = document.createElement('div'); el.setAttribute('data-form-error', ''); el.className = 'alert alert-danger'; el.setAttribute('role', 'alert'); form.prepend(el); }
    if (message) { el.innerHTML = '<i data-lucide="alert-circle" class="mt-px h-4 w-4 shrink-0"></i><span>' + esc(message) + '</span>'; el.classList.remove('hidden'); AP.icons(); if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
    else el.classList.add('hidden');
  };
  // Debounced page re-render after admin mutations while preserving query + scroll.
  AP.admin.reload = async function () { await AP.refreshAdminSummary(); return AP.renderRoute({ keepScroll: true }); };

  // ======================= ADMIN OVERVIEW =======================
  async function overviewView(ctx) {
    const r = await AP.api('/admin/overview');
    const c = r.cards || {};
    const low = r.low_stock || [], top = r.top_selling || [], slow = r.slow_moving || [];
    const pendingBits = [];
    if (c.pending_users_count) pendingBits.push('<a href="/admin/users?status=PENDING" data-link class="alert alert-warn flex-1 min-w-[220px] hover:border-amber-300"><i data-lucide="user-check" class="mt-px h-4 w-4 shrink-0"></i><span><strong>' + c.pending_users_count + '</strong> user' + (c.pending_users_count === 1 ? '' : 's') + ' waiting for approval</span><i data-lucide="arrow-right" class="ml-auto h-3.5 w-3.5"></i></a>');
    if (c.pending_deposits_count) pendingBits.push('<a href="/admin/deposits?status=PENDING" data-link class="alert alert-warn flex-1 min-w-[220px] hover:border-amber-300"><i data-lucide="wallet" class="mt-px h-4 w-4 shrink-0"></i><span><strong>' + c.pending_deposits_count + '</strong> deposit' + (c.pending_deposits_count === 1 ? '' : 's') + ' pending (' + AP.money(c.pending_deposits_cents) + ')</span><i data-lucide="arrow-right" class="ml-auto h-3.5 w-3.5"></i></a>');
    if (c.unread_tickets) pendingBits.push('<a href="/admin/support" data-link class="alert alert-info flex-1 min-w-[220px]"><i data-lucide="messages-square" class="mt-px h-4 w-4 shrink-0"></i><span><strong>' + c.unread_tickets + '</strong> support conversation' + (c.unread_tickets === 1 ? '' : 's') + ' need' + (c.unread_tickets === 1 ? 's' : '') + ' a reply</span><i data-lucide="arrow-right" class="ml-auto h-3.5 w-3.5"></i></a>');

    const cardsHtml =
      AP.admin.stat('Total revenue', AP.money(c.total_revenue_cents), '<span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + (c.total_orders || 0) + '</span> completed order' + (c.total_orders === 1 ? '' : 's') + ' all time', 'trending-up', { tone: 'text-[#c81e1e]' }) +
      AP.admin.stat('Approved deposits', AP.money(c.approved_deposits_cents), '<span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + (c.approved_deposits_count || 0) + '</span> crypto deposit' + (c.approved_deposits_count === 1 ? '' : 's') + ' credited', 'wallet', { tone: 'text-emerald-600 dark:text-emerald-400' }) +
      AP.admin.stat("Today's revenue", AP.money(c.today_revenue_cents), '<span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + (c.today_orders || 0) + '</span> completed &middot; <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + (c.orders_today_all || 0) + '</span> total orders today', 'calendar-check', { tone: 'text-zinc-500 dark:text-zinc-400' }) +
      AP.admin.stat('Pending deposits', AP.money(c.pending_deposits_cents), '<span class="mono font-semibold text-amber-700 dark:text-amber-300">' + (c.pending_deposits_count || 0) + '</span> awaiting manual approval &middot; <a href="/admin/deposits?status=PENDING" data-link class="link">Review</a>', 'hourglass', { tone: 'text-amber-600 dark:text-amber-400' });

    const lowRows = low.length ? '<div class="divide-y divide-zinc-100 dark:divide-zinc-800">' + low.map((p) => {
      const stockBadge = p.stock <= 0 ? '<span class="badge badge-danger">Out of stock</span>' : '<span class="badge badge-warn">Only ' + p.stock + ' left</span>';
      return '<div class="flex flex-wrap items-center gap-3 px-4 py-3">' +
        AP.admin.thumb(p, 'h-8 w-8 rounded-[6px]') +
        '<div class="min-w-0 flex-1"><p class="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">' + esc(p.name) + '</p><p class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="badge">' + esc(p.category_name) + '</span><span class="mono">' + esc(AP.money(p.final_cents)) + '</span>' + (p.hold_count ? '<span class="text-zinc-400">' + p.hold_count + ' on hold</span>' : '') + '</p></div>' +
        '<div class="flex shrink-0 items-center gap-2">' + stockBadge + '<button type="button" class="btn btn-primary btn-sm" data-restock="' + p.id + '"><i data-lucide="key-round"></i>Restock</button></div>' +
        '</div>';
    }).join('') + '</div>' : AP.admin.empty('All products are well stocked', 'No active product has 2 or fewer unsold keys.', 'package-check');

    const topRows = top.length ? '<div class="divide-y divide-zinc-100 dark:divide-zinc-800">' + top.map((p, i) => '<div class="flex items-center gap-3 px-4 py-2.5"><span class="mono w-6 shrink-0 text-center text-[11px] font-bold text-zinc-400">#' + (i + 1) + '</span>' + AP.admin.thumb(p, 'h-8 w-8 rounded-[6px]') + '<div class="min-w-0 flex-1"><p class="truncate text-xs font-semibold">' + esc(p.name) + '</p><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + p.units + '</span> unit' + (p.units === 1 ? '' : 's') + ' sold</p></div><div class="text-right"><p class="mono text-xs font-bold">' + esc(AP.money(p.revenue_cents)) + '</p><p class="text-[10px] text-zinc-400">revenue</p></div></div>').join('') + '</div>' : AP.admin.empty('No sales yet', 'Completed orders will start ranking products here.', 'bar-chart-3');

    const slowRows = slow.length ? '<div class="divide-y divide-zinc-100 dark:divide-zinc-800">' + slow.map((p) => '<div class="flex items-center gap-3 px-4 py-2.5">' + AP.admin.thumb(p, 'h-8 w-8 rounded-[6px]') + '<div class="min-w-0 flex-1"><p class="truncate text-xs font-semibold">' + esc(p.name) + '</p><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + p.stock + '</span> in stock &middot; <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + p.units_sold + '</span> sold</p></div><div class="flex shrink-0 items-center gap-1.5">' + (p.is_active ? '' : '<span class="badge">Draft</span>') + '<span class="badge ' + (p.units_sold === 0 ? 'badge-danger' : 'badge-warn') + '">' + (p.units_sold === 0 ? 'No sales' : 'Slow') + '</span></div></div>').join('') + '</div>' : AP.admin.empty('No products yet', 'Add your first listing to get started.', 'package');

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Overview', 'Store performance, inventory health and everything that needs your attention right now.', '<a href="/admin/reports" data-link class="btn btn-secondary"><i data-lucide="bar-chart-3"></i>Full reports</a><a href="/admin/products?new=1" data-link class="btn btn-primary"><i data-lucide="plus"></i>Add product</a>') +
        (pendingBits.length ? '<div class="flex flex-wrap gap-2">' + pendingBits.join('') + '</div>' : '') +
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">' + cardsHtml + '</div>' +
        '<div class="grid grid-cols-1 gap-4 xl:grid-cols-12">' +
          '<section class="card overflow-hidden xl:col-span-7"><div class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="triangle-alert" class="h-4 w-4 text-[#c81e1e]"></i>Low Stock Alerts</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Active listings with 2 or fewer unsold keys. Restock without leaving this page.</p></div>' + (low.length ? '<span class="badge badge-danger">' + low.length + ' alert' + (low.length === 1 ? '' : 's') + '</span>' : '<span class="badge badge-success">Healthy</span>') + '</div>' + lowRows +
            '<div class="flex items-center justify-between gap-2 border-t border-zinc-200 bg-zinc-50/60 px-4 py-2.5 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400"><span>Tip: keys on HOLD are not counted as sellable stock.</span><a href="/admin/products?stock=low" data-link class="font-semibold text-[#c81e1e] hover:underline">Manage inventory</a></div></section>' +
          '<div class="flex flex-col gap-4 xl:col-span-5">' +
            '<section class="card overflow-hidden"><div class="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="flame" class="h-4 w-4 text-[#c81e1e]"></i>Top Selling</h2><a href="/admin/orders" data-link class="text-[11.5px] font-semibold text-[#c81e1e] hover:underline">Orders</a></div>' + topRows + '</section>' +
            '<section class="card overflow-hidden"><div class="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="snail" class="h-4 w-4 text-zinc-400"></i>Slow Moving</h2><a href="/admin/products?sort=stock_desc" data-link class="text-[11.5px] font-semibold text-[#c81e1e] hover:underline">Inventory</a></div>' + slowRows + '</section>' +
          '</div>' +
        '</div>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'overview', title: 'Admin Overview', docTitle: 'Admin Overview — AccsPoint', html,
      mount(main) {
        AP.refreshAdminSummary();
        main.querySelectorAll('[data-restock]').forEach((b) => b.addEventListener('click', () => {
          const id = Number(b.getAttribute('data-restock'));
          if (typeof AP.admin.openKeysModal !== 'function') { AP.navigate('/admin/products'); return; }
          AP.admin.openKeysModal(id, { reason: 'Restock', onChanged: () => AP.renderRoute({ keepScroll: true }) });
        }));
      }
    };
  }

  // ======================= ADMIN REPORTS =======================
  const DONUT_COLORS = ['#c81e1e', '#18181b', '#059669', '#d97706', '#229ED9', '#71717a', '#a1a1aa', '#52525b', '#be123c', '#0f766e'];

  function donutSvg(byNetwork, totalCents) {
    const items = (byNetwork || []).filter((n) => n.amount_cents > 0);
    if (!items.length) return '';
    const C = 2 * Math.PI * 54;
    let offset = 0;
    const total = items.reduce((s, n) => s + n.amount_cents, 0) || 1;
    const segs = items.map((n, i) => {
      const frac = n.amount_cents / total;
      const dash = (frac * C).toFixed(2) + ' ' + C.toFixed(2);
      const seg = '<circle cx="70" cy="70" r="54" fill="none" stroke="' + DONUT_COLORS[i % DONUT_COLORS.length] + '" stroke-width="18" stroke-dasharray="' + dash + '" stroke-dashoffset="' + (-offset * C).toFixed(2) + '" transform="rotate(-90 70 70)"></circle>';
      offset += frac;
      return seg;
    }).join('');
    return '<svg viewBox="0 0 140 140" class="h-36 w-36 shrink-0" role="img" aria-label="Approved deposits by network">' +
      '<circle cx="70" cy="70" r="54" fill="none" class="stroke-zinc-200 dark:stroke-zinc-800" stroke-width="18"></circle>' + segs +
      '<text x="70" y="66" text-anchor="middle" class="fill-zinc-500 dark:fill-zinc-400" style="font-size:8.5px;font-weight:600;letter-spacing:.04em">APPROVED</text>' +
      '<text x="70" y="81" text-anchor="middle" class="fill-zinc-900 dark:fill-zinc-100 font-mono" style="font-size:13px;font-weight:700">' + esc(AP.money(totalCents)) + '</text></svg>';
  }

  function parseCustomDate(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : ''; }

  async function reportsView(ctx) {
    const q = ctx.query || {};
    const preset = ['today', '7d', '30d', 'month', 'custom'].includes(q.preset) ? q.preset : '30d';
    const from = parseCustomDate(q.from), to = parseCustomDate(q.to);
    const params = new URLSearchParams({ preset: preset });
    if (preset === 'custom' && from && to) { params.set('from', from); params.set('to', to); }
    const r = await AP.api('/admin/reports?' + params.toString());
    const range = r.range || { preset: preset, from: '', to: '' };
    const c = r.cards || {};
    const daily = r.daily || [];
    const byNetwork = r.by_network || [];
    const exportQs = 'preset=' + encodeURIComponent(range.preset) + (range.preset === 'custom' ? '&from=' + encodeURIComponent(range.from) + '&to=' + encodeURIComponent(range.to) : '');

    const tabs = [['today', 'Today'], ['7d', '7 Days'], ['30d', '30 Days'], ['month', 'This Month'], ['custom', 'Custom']].map((t) =>
      '<a href="/admin/reports?preset=' + t[0] + '" data-link class="inline-flex h-8 items-center rounded-[4px] border px-3 text-xs font-semibold transition-colors ' + (range.preset === t[0] ? 'border-transparent bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-700 dark:bg-[#18181b] dark:text-zinc-300 dark:hover:text-white') + '"' + (range.preset === t[0] ? ' aria-current="page"' : '') + '>' + t[1] + '</a>').join('');

    const totalDeposits = byNetwork.reduce((s, n) => s + n.amount_cents, 0);
    const donut = donutSvg(byNetwork, totalDeposits);
    const netList = byNetwork.length
      ? '<div class="min-w-0 flex-1 space-y-2">' + byNetwork.map((n, i) => '<div class="flex items-center gap-2"><span class="h-2.5 w-2.5 shrink-0 rounded-[2px]" style="background:' + DONUT_COLORS[i % DONUT_COLORS.length] + '"></span><span class="mono min-w-0 flex-1 truncate text-[11.5px] font-semibold">' + esc(n.network) + '</span><span class="mono text-[11.5px] text-zinc-500 dark:text-zinc-400">' + n.count + ' &times;</span><span class="mono w-20 text-right text-[11.5px] font-bold">' + esc(AP.money(n.amount_cents)) + '</span></div>').join('') + '</div>'
      : '<p class="flex-1 text-xs text-zinc-500 dark:text-zinc-400">No approved deposits in this range.</p>';

    const dailyDesc = daily.slice().reverse();
    const dailyRows = dailyDesc.length ? dailyDesc.map((d) => '<tr><td data-label="Date" class="mono whitespace-nowrap text-[11.5px]">' + esc(d.date) + '</td><td data-label="Orders" class="mono">' + d.orders + '</td><td data-label="Revenue" class="mono font-semibold">' + esc(AP.money(d.revenue_cents)) + '</td><td data-label="Deposits" class="mono text-emerald-700 dark:text-emerald-400">' + esc(AP.money(d.deposits_cents)) + '</td><td data-label="New users" class="mono">' + d.new_users + '</td></tr>').join('')
      : '<tr><td colspan="5" class="px-4 py-8 text-center text-xs text-zinc-500">No daily data in this range.</td></tr>';

    const cardsHtml =
      AP.admin.stat('Revenue', AP.money(c.revenue_cents), '<span class="mono font-semibold">' + (c.completed_orders || 0) + '</span> completed &middot; <span class="mono font-semibold">' + (c.orders_count || 0) + '</span> orders placed &middot; avg <span class="mono font-semibold">' + esc(AP.money(c.avg_order_cents || 0)) + '</span>', 'trending-up', { tone: 'text-[#c81e1e]' }) +
      AP.admin.stat('Refunds', AP.money(c.refunds_cents), '<span class="mono font-semibold">' + (c.refunds_count || 0) + '</span> refunded order' + (c.refunds_count === 1 ? '' : 's') + ' &middot; net <span class="mono font-semibold">' + esc(AP.money(Math.max(0, (c.revenue_cents || 0) - (c.refunds_cents || 0)))) + '</span>', 'rotate-ccw', { tone: 'text-zinc-500' }) +
      AP.admin.stat('Approved deposits', AP.money(c.deposits_cents), '<span class="mono font-semibold">' + (c.deposits_count || 0) + '</span> crypto deposit' + (c.deposits_count === 1 ? '' : 's') + ' credited in range', 'wallet', { tone: 'text-emerald-600 dark:text-emerald-400' }) +
      AP.admin.stat('New users', String(c.new_users_count || 0), 'Registrations in range &middot; <span class="mono font-semibold">' + (c.pending_deposits_count || 0) + '</span> deposits (' + esc(AP.money(c.pending_deposits_cents || 0)) + ') still pending', 'user-plus', { tone: 'text-zinc-500 dark:text-zinc-400', mono: false });

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Reports', 'Revenue, orders, deposits and user growth for <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + esc(range.from) + '</span> to <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + esc(range.to) + '</span> (UTC).', '<a href="/api/admin/reports/export?' + esc(exportQs) + '" download class="btn btn-secondary"><i data-lucide="download"></i>Export CSV</a>') +
        '<div class="card p-3 sm:p-4">' +
          '<div class="flex flex-wrap items-center gap-1.5">' + tabs + '</div>' +
          '<form class="mt-3 flex flex-col gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800 sm:flex-row sm:flex-wrap sm:items-end" data-report-custom>' +
            '<div><label class="label" for="rep-from">From</label><input id="rep-from" type="date" name="from" class="input mono" value="' + esc(from || range.from) + '" max="' + esc(new Date().toISOString().slice(0, 10)) + '"></div>' +
            '<div><label class="label" for="rep-to">To</label><input id="rep-to" type="date" name="to" class="input mono" value="' + esc(to || range.to) + '" max="' + esc(new Date().toISOString().slice(0, 10)) + '"></div>' +
            '<button type="submit" class="btn btn-primary"><i data-lucide="filter"></i>Apply custom range</button>' +
            '<p class="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400 sm:ml-auto sm:max-w-xs">Custom ranges use UTC days and are capped at 731 days. Presets switch instantly above.</p>' +
          '</form>' +
        '</div>' +
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">' + cardsHtml + '</div>' +
        '<div class="grid grid-cols-1 gap-4 xl:grid-cols-12">' +
          '<section class="card overflow-hidden xl:col-span-8"><div class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><div><h2 class="text-sm font-semibold">Revenue &amp; deposits over time</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Daily totals in USD for the selected range.</p></div><div class="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-[1px] bg-[#c81e1e]"></span>Revenue</span><span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-[1px] bg-emerald-600"></span>Deposits</span></div></div>' +
            '<div class="relative h-[280px] w-full p-3 sm:p-4"><canvas id="report-chart" aria-label="Line chart of daily revenue and approved deposits" role="img"></canvas></div></section>' +
          '<section class="card overflow-hidden xl:col-span-4"><div class="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><h2 class="text-sm font-semibold">Deposits by network</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Approved deposits only.</p></div>' +
            '<div class="flex flex-col items-center gap-4 p-4 sm:flex-row xl:flex-col 2xl:flex-row">' + (donut || '<div class="flex h-36 w-36 items-center justify-center rounded-full border-[18px] border-zinc-100 text-[10px] font-semibold text-zinc-400 dark:border-zinc-800">NO DATA</div>') + netList + '</div></section>' +
        '</div>' +
        '<section class="card overflow-hidden"><div class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><div><h2 class="text-sm font-semibold">Daily breakdown</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Newest day first &middot; ' + daily.length + ' day' + (daily.length === 1 ? '' : 's') + ' &middot; generated ' + esc(AP.fmtDate(r.generated_at, { time: true })) + '</p></div><span class="badge">UTC</span></div>' +
          '<div class="max-h-[420px] overflow-auto"><table class="rtable"><thead class="sticky top-0 z-10 bg-white dark:bg-[#18181b]"><tr><th>Date</th><th>Orders</th><th>Revenue</th><th>Approved deposits</th><th>New users</th></tr></thead><tbody>' + dailyRows + '</tbody></table></div></section>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'reports', title: 'Reports', docTitle: 'Reports — AccsPoint Admin', html,
      mount(main) {
        const form = main.querySelector('[data-report-custom]');
        if (form) form.addEventListener('submit', (e) => {
          e.preventDefault();
          const f = form.querySelector('[name="from"]').value, t = form.querySelector('[name="to"]').value;
          if (!f || !t) { AP.toast('Choose both a From and To date.', 'error'); return; }
          if (f > t) { AP.toast('From date must be before or equal to the To date.', 'error'); return; }
          AP.setQuery({ preset: 'custom', from: f, to: t });
        });
        const canvas = main.querySelector('#report-chart');
        if (canvas && window.Chart) {
          try {
            const dark = document.documentElement.classList.contains('dark');
            const tick = dark ? '#a1a1aa' : '#71717a';
            const grid = dark ? 'rgba(63,63,70,0.55)' : 'rgba(228,228,231,0.9)';
            const legendText = dark ? '#d4d4d8' : '#3f3f46';
            const labels = daily.map((d) => d.date.slice(5));
            const chart = new window.Chart(canvas, {
              type: 'line',
              data: {
                labels: labels,
                datasets: [
                  { label: 'Revenue', data: daily.map((d) => d.revenue_cents / 100), borderColor: '#c81e1e', backgroundColor: 'rgba(200,30,30,0.08)', fill: true, tension: 0.3, borderWidth: 2, pointRadius: daily.length > 40 ? 0 : 2.5, pointHoverRadius: 4, pointBackgroundColor: '#c81e1e' },
                  { label: 'Approved deposits', data: daily.map((d) => d.deposits_cents / 100), borderColor: '#059669', backgroundColor: 'rgba(5,150,105,0.06)', fill: false, tension: 0.3, borderWidth: 2, pointRadius: daily.length > 40 ? 0 : 2.5, pointHoverRadius: 4, pointBackgroundColor: '#059669', borderDash: [4, 3] }
                ]
              },
              options: {
                responsive: true, maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                  legend: { display: true, position: 'bottom', labels: { color: legendText, boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: 'rectRounded', font: { size: 11 } } },
                  tooltip: { callbacks: { label: function (item) { return ' ' + item.dataset.label + ': $' + Number(item.parsed.y || 0).toFixed(2); } } }
                },
                scales: {
                  x: { grid: { display: false }, ticks: { color: tick, maxTicksLimit: 8, maxRotation: 0, autoSkip: true, font: { size: 10 } }, border: { color: grid } },
                  y: { beginAtZero: true, grid: { color: grid }, ticks: { color: tick, font: { size: 10, family: "'JetBrains Mono', monospace" }, callback: function (v) { return '$' + v; } }, border: { display: false } }
                }
              }
            });
            AP.onCleanup(() => { try { chart.destroy(); } catch (e) {} });
          } catch (e) { console.error('Chart failed', e); }
        }
      }
    };
  }

  AP.addRoute('/admin', overviewView);
  AP.addRoute('/admin/overview', overviewView);
  AP.addRoute('/admin/reports', reportsView);
})();

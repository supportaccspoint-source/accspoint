/* AccsPoint admin commerce: coupons + orders. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  // ---------- Generic text/note prompt modal ----------
  AP.admin.askText = function (opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
      const id = 'ask-' + Math.random().toString(36).slice(2, 8);
      const isInput = opts.multiline === false;
      AP.modal({
        title: esc(opts.title || 'Add a note'),
        size: opts.size || 'max-w-md',
        body: '<form data-ask-form novalidate>' +
          (opts.message ? '<div class="text-[12.5px] leading-relaxed text-zinc-600 dark:text-zinc-300">' + opts.message + '</div>' : '') +
          '<label class="label ' + (opts.message ? 'mt-3 ' : '') + '" for="' + id + '">' + esc(opts.label || 'Note') + (opts.optional ? ' <span class="font-normal normal-case text-zinc-400">(optional)</span>' : '') + '</label>' +
          (isInput
            ? '<input id="' + id + '" name="value" class="input' + (opts.mono ? ' mono' : '') + '" maxlength="' + (opts.maxlength || 300) + '" value="' + esc(opts.value || '') + '" placeholder="' + esc(opts.placeholder || '') + '" autocomplete="off">'
            : '<textarea id="' + id + '" name="value" class="input" rows="' + (opts.rows || 3) + '" maxlength="' + (opts.maxlength || 500) + '" placeholder="' + esc(opts.placeholder || '') + '">' + esc(opts.value || '') + '</textarea>') +
          (opts.hint ? '<p class="field-hint">' + esc(opts.hint) + '</p>' : '') +
          '<p class="field-error hidden" data-ask-error role="alert"></p>' +
          '<div class="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" class="btn btn-secondary" data-ask-cancel>' + esc(opts.cancelText || 'Cancel') + '</button><button type="submit" class="' + (opts.danger ? 'btn btn-accent' : 'btn btn-primary') + '">' + esc(opts.confirmText || 'Confirm') + '</button></div>' +
          '</form>',
        onClose: () => finish(null),
        onMount({ body, close }) {
          const form = body.querySelector('[data-ask-form]');
          const input = form.querySelector('[name="value"]');
          const err = form.querySelector('[data-ask-error]');
          form.querySelector('[data-ask-cancel]').addEventListener('click', () => close());
          form.addEventListener('submit', (e) => {
            e.preventDefault();
            const v = input.value.trim();
            const min = opts.minLength == null ? 0 : opts.minLength;
            if (v.length < min) { err.textContent = opts.minMessage || ('Enter at least ' + min + ' characters.'); err.classList.remove('hidden'); input.focus(); return; }
            finish(v); close();
          });
        }
      });
    });
  };

  // ======================= COUPONS =======================
  function discountLabel(c) {
    return c.type === 'FIXED' ? AP.money(Math.round(Number(c.value || 0) * 100)) : (Number(c.value) + '%');
  }
  function isExpired(c) { return !!(c.expires_at && new Date(c.expires_at).getTime() < Date.now()); }

  function openCouponModal(onDone) {
    const state = { saving: false, initial: '' };
    const body =
      '<form data-coupon-form class="space-y-4" novalidate>' +
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
          '<div class="sm:col-span-2"><label class="label" for="cf-code">Coupon code *</label><input id="cf-code" name="code" class="input mono uppercase" maxlength="24" placeholder="e.g. SPRING15" autocomplete="off" required><p class="field-hint">3–24 characters: letters, numbers, - or _. Codes are case-insensitive.</p></div>' +
          '<div><label class="label" for="cf-type">Discount type</label><select id="cf-type" name="type" class="input"><option value="PERCENT">Percentage off (%)</option><option value="FIXED">Fixed amount off ($)</option></select></div>' +
          '<div><label class="label" for="cf-value" data-value-label>Percent off (%) *</label><div class="relative"><span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400" data-value-prefix hidden>$</span><input id="cf-value" name="value" class="input mono" inputmode="decimal" placeholder="10" autocomplete="off"></div></div>' +
          '<div><label class="label" for="cf-min">Minimum order ($)</label><input id="cf-min" name="minOrder" class="input mono" inputmode="decimal" placeholder="0.00" autocomplete="off"><p class="field-hint">0 or blank = no minimum.</p></div>' +
          '<div><label class="label" for="cf-maxdisc">Max discount ($)</label><input id="cf-maxdisc" name="maxDiscount" class="input mono" inputmode="decimal" placeholder="0.00" autocomplete="off"><p class="field-hint" data-maxdisc-hint>Blank or 0 = no cap (percent coupons).</p></div>' +
          '<div><label class="label" for="cf-maxuses">Total max uses *</label><input id="cf-maxuses" name="maxUses" type="number" min="1" step="1" class="input mono" value="100"></div>' +
          '<div><label class="label" for="cf-peruser">Per-user limit *</label><input id="cf-peruser" name="perUserLimit" type="number" min="1" step="1" class="input mono" value="1"></div>' +
          '<div><label class="label" for="cf-expires">Expiry date</label><input id="cf-expires" name="expiresAt" type="date" class="input mono" min="' + new Date(Date.now() + 86400000).toISOString().slice(0, 10) + '"><p class="field-hint">Expires at 23:59 UTC. Blank = never expires.</p></div>' +
          '<div class="flex items-end"><label class="inline-flex cursor-pointer items-center gap-2 pb-2 text-xs font-medium"><input type="checkbox" name="active" class="h-4 w-4 accent-[#c81e1e]" checked>Active immediately</label></div>' +
        '</div>' +
        '<div class="rounded-[5px] border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-[11.5px] leading-relaxed text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300" data-coupon-preview>Fill in the fields to preview this coupon.</div>' +
        '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
        '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800 sm:flex-row sm:justify-end"><button type="button" class="btn btn-secondary" data-modal-close>Cancel</button><button type="submit" class="btn btn-primary" data-save><i data-lucide="ticket-percent"></i>Create coupon</button></div>' +
      '</form>';

    AP.modal({
      title: 'Create coupon',
      subtitle: 'Discounts are re-validated server-side at checkout — limits are enforced atomically.',
      size: 'max-w-2xl',
      body: body,
      beforeClose: async function () {
        if (state.saving) return false;
        const form = document.querySelector('[data-coupon-form]');
        if (!form) return true;
        const cur = Array.from(form.querySelectorAll('input,select')).map((el) => el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value).join('\u0001');
        if (cur === state.initial) return true;
        return await AP.confirm({ title: 'Discard unsaved coupon?', message: 'You have not created this coupon yet. Closing now will discard the details.', confirmText: 'Discard', cancelText: 'Keep editing', danger: true });
      },
      onMount({ body: b, close }) {
        const form = b.querySelector('[data-coupon-form]');
        const errBox = form.querySelector('[data-form-error]');
        const typeEl = form.querySelector('[name="type"]'), valueEl = form.querySelector('[name="value"]');
        const valLabel = form.querySelector('[data-value-label]'), valPrefix = form.querySelector('[data-value-prefix]');
        const minEl = form.querySelector('[name="minOrder"]'), maxDiscEl = form.querySelector('[name="maxDiscount"]'), maxDiscHint = form.querySelector('[data-maxdisc-hint]');
        const maxUsesEl = form.querySelector('[name="maxUses"]'), perUserEl = form.querySelector('[name="perUserLimit"]'), expEl = form.querySelector('[name="expiresAt"]'), activeEl = form.querySelector('[name="active"]');
        const codeEl = form.querySelector('[name="code"]');
        const preview = form.querySelector('[data-coupon-preview]');

        function paintType() {
          const pct = typeEl.value === 'PERCENT';
          valLabel.textContent = pct ? 'Percent off (%) *' : 'Discount amount ($) *';
          valueEl.placeholder = pct ? '10' : '5.00';
          valPrefix.hidden = pct;
          valueEl.classList.toggle('pl-6', !pct);
          maxDiscHint.textContent = pct ? 'Blank or 0 = no cap on percentage discounts.' : 'Blank = same as the fixed amount.';
          paintPreview();
        }
        function paintPreview() {
          const code = codeEl.value.trim().toUpperCase() || 'CODE';
          const pct = typeEl.value === 'PERCENT';
          const rawVal = valueEl.value.trim().replace(/[$,\s]/g, '');
          let valTxt = '…';
          if (rawVal && /^\d+(\.\d{1,2})?$/.test(rawVal) && Number(rawVal) > 0) valTxt = pct ? rawVal + '% off' : AP.money(Math.round(Number(rawVal) * 100)) + ' off';
          const min = minEl.value.trim().replace(/[$,\s]/g, '');
          const maxD = maxDiscEl.value.trim().replace(/[$,\s]/g, '');
          const bits = [valTxt];
          if (min && Number(min) > 0) bits.push('on orders of ' + AP.money(Math.round(Number(min) * 100)) + '+');
          if (pct && maxD && Number(maxD) > 0) bits.push('capped at ' + AP.money(Math.round(Number(maxD) * 100)));
          bits.push('up to ' + (parseInt(maxUsesEl.value, 10) || 0) + ' use' + ((parseInt(maxUsesEl.value, 10) || 0) === 1 ? '' : 's'));
          bits.push((parseInt(perUserEl.value, 10) || 0) + ' per user');
          if (expEl.value) bits.push('expires ' + expEl.value + ' 23:59 UTC');
          preview.innerHTML = '<span class="mono font-bold text-zinc-900 dark:text-zinc-100">' + esc(code) + '</span> — ' + esc(bits.join(', ')) + (activeEl.checked ? '' : ' <span class="badge">starts paused</span>');
        }
        codeEl.addEventListener('input', () => { codeEl.value = codeEl.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''); paintPreview(); });
        typeEl.addEventListener('change', paintType);
        [valueEl, minEl, maxDiscEl, maxUsesEl, perUserEl, expEl].forEach((el) => el.addEventListener('input', paintPreview));
        activeEl.addEventListener('change', paintPreview);
        paintType();
        state.initial = Array.from(form.querySelectorAll('input,select')).map((el) => el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value).join('\u0001');

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (state.saving) return;
          errBox.classList.add('hidden');
          const code = codeEl.value.trim().toUpperCase();
          if (!/^[A-Z0-9_-]{3,24}$/.test(code)) { AP.admin.formError(form, 'Coupon code must be 3–24 characters (letters, numbers, - or _).'); codeEl.focus(); return; }
          const rawVal = valueEl.value.trim().replace(/[$,\s]/g, '');
          if (!/^\d+(\.\d{1,2})?$/.test(rawVal) || Number(rawVal) <= 0) { AP.admin.formError(form, typeEl.value === 'PERCENT' ? 'Enter a percent between 0 and 100.' : 'Enter a valid discount amount greater than 0.'); valueEl.focus(); return; }
          if (typeEl.value === 'PERCENT' && Number(rawVal) > 100) { AP.admin.formError(form, 'Percent value must be between 0 and 100.'); valueEl.focus(); return; }
          const maxUses = parseInt(maxUsesEl.value, 10), perUser = parseInt(perUserEl.value, 10);
          if (!Number.isInteger(maxUses) || maxUses < 1) { AP.admin.formError(form, 'Max uses must be a whole number of at least 1.'); maxUsesEl.focus(); return; }
          if (!Number.isInteger(perUser) || perUser < 1) { AP.admin.formError(form, 'Per-user limit must be a whole number of at least 1.'); perUserEl.focus(); return; }
          const payload = {
            code: code, type: typeEl.value, value: rawVal,
            minOrder: minEl.value.trim() || '', maxDiscount: maxDiscEl.value.trim() || '',
            maxUses: maxUses, perUserLimit: perUser, expiresAt: expEl.value || '', active: activeEl.checked
          };
          const btn = form.querySelector('[data-save]'); const old = btn.innerHTML;
          state.saving = true; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Creating';
          try {
            const r = await AP.api('/admin/coupons', { method: 'POST', body: payload });
            state.saving = false; state.initial = '';
            AP.toast(r.message || 'Coupon created.');
            close();
            if (typeof onDone === 'function') onDone(r.coupon);
          } catch (err) {
            state.saving = false; btn.disabled = false; btn.innerHTML = old; AP.icons();
            AP.admin.formError(form, err.message || 'Could not create coupon.');
          }
        });
      }
    });
  }

  async function couponsView(ctx) {
    const q = ctx.query || {};
    const params = new URLSearchParams();
    ['search', 'status', 'page'].forEach((k) => { if (q[k]) params.set(k, q[k]); });
    const r = await AP.api('/admin/coupons?' + params.toString());
    const coupons = r.coupons || [], stats = r.stats || {}, pg = r.pagination;
    const selStatus = q.status === 'active' || q.status === 'paused' ? q.status : 'ALL';
    const hasFilters = !!(q.search || selStatus !== 'ALL');

    const rows = coupons.length ? coupons.map((c) => {
      const expired = isExpired(c);
      const statusHtml = !c.active ? '<span class="badge">Paused</span>' : expired ? '<span class="badge badge-warn">Expired</span>' : '<span class="badge badge-success">Active</span>';
      return '<tr>' +
        '<td data-label="Coupon"><div class="flex flex-wrap items-center gap-1.5"><span class="mono text-[12.5px] font-bold text-zinc-900 dark:text-zinc-100">' + esc(c.code) + '</span>' + statusHtml + '</div><p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">Created ' + esc(AP.fmtDate(c.created_at)) + '</p></td>' +
        '<td data-label="Discount"><span class="mono text-[12.5px] font-semibold">' + esc(discountLabel(c)) + '</span>' + (c.type === 'PERCENT' && c.max_discount_cents > 0 ? '<p class="text-[10.5px] text-zinc-500 dark:text-zinc-400">max ' + esc(AP.money(c.max_discount_cents)) + '</p>' : '<p class="text-[10.5px] text-zinc-500 dark:text-zinc-400">' + esc(c.type === 'FIXED' ? 'fixed amount' : 'no cap') + '</p>') + '</td>' +
        '<td data-label="Min order"><span class="mono text-[12px]">' + (c.min_order_cents > 0 ? esc(AP.money(c.min_order_cents)) : 'None') + '</span></td>' +
        '<td data-label="Usage"><span class="mono text-[12px] font-semibold">' + c.used_count + ' / ' + c.max_uses + '</span><p class="text-[10.5px] text-zinc-500 dark:text-zinc-400">' + c.per_user_limit + ' per user</p></td>' +
        '<td data-label="Expires"><span class="mono text-[11.5px]">' + (c.expires_at ? esc(AP.fmtDate(c.expires_at)) : 'Never') + '</span></td>' +
        '<td data-label="" class="stack-cell"><div class="flex flex-wrap items-center gap-1.5 sm:justify-end"><button type="button" class="btn btn-secondary btn-sm" data-coupon-toggle="' + c.id + '" data-active="' + (c.active ? '1' : '0') + '"><i data-lucide="' + (c.active ? 'pause' : 'play') + '"></i>' + (c.active ? 'Pause' : 'Resume') + '</button><button type="button" class="btn btn-accent btn-sm" data-coupon-delete="' + c.id + '" data-code="' + esc(c.code) + '" data-used="' + c.used_count + '"><i data-lucide="trash-2"></i>Delete</button></div></td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="6" data-label="" class="stack-cell">' + AP.admin.empty(hasFilters ? 'No coupons match these filters' : 'No coupons yet', hasFilters ? 'Try a different search or status filter.' : 'Create your first promo code to run discounts in checkout.', 'ticket-percent') + '</td></tr>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Coupons', 'Promo codes applied in checkout. Stacking is not allowed — one coupon per order, re-validated atomically when the order is placed.', '<button type="button" class="btn btn-primary" data-new-coupon><i data-lucide="plus"></i>New coupon</button>') +
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">' +
          AP.admin.stat('Total coupons', String(stats.total || 0), 'All promo codes ever created', 'ticket-percent', { tone: 'text-[#c81e1e]' }) +
          AP.admin.stat('Active coupons', String(stats.active || 0), 'Currently enabled for checkout', 'badge-check', { tone: 'text-emerald-600 dark:text-emerald-400' }) +
          AP.admin.stat('Total redemptions', String(stats.redemptions || 0), 'Completed orders that used a coupon', 'repeat', { tone: 'text-zinc-500' }) +
        '</div>' +
        '<form class="card p-3 sm:p-4" data-coupon-filters novalidate>' +
          '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">' +
            '<div class="sm:col-span-5"><label class="label" for="cp-search">Search</label><div class="relative"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="cp-search" name="search" class="input mono pl-8 uppercase" placeholder="Coupon code…" value="' + esc(q.search || '') + '"></div></div>' +
            '<div class="sm:col-span-3"><label class="label" for="cp-status">Status</label><select id="cp-status" name="status" class="input"><option value="ALL"' + (selStatus === 'ALL' ? ' selected' : '') + '>All coupons</option><option value="active"' + (selStatus === 'active' ? ' selected' : '') + '>Active</option><option value="paused"' + (selStatus === 'paused' ? ' selected' : '') + '>Paused</option></select></div>' +
            '<div class="flex items-end gap-2 sm:col-span-4"><button type="submit" class="btn btn-primary"><i data-lucide="filter"></i>Apply</button>' + (hasFilters ? '<button type="button" class="btn btn-secondary" data-clear-coupon-filters><i data-lucide="rotate-ccw"></i>Clear</button>' : '') + '</div>' +
          '</div>' +
        '</form>' +
        '<section class="card overflow-hidden">' +
          '<div class="overflow-x-auto"><table class="rtable"><thead><tr><th>Coupon</th><th>Discount</th><th>Min order</th><th>Usage</th><th>Expires</th><th class="text-right">Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          (pg && pg.total > 0 ? '<div class="border-t border-zinc-200 px-3 py-3 dark:border-zinc-800 sm:px-4">' + AP.pager(pg) + '</div>' : '') +
        '</section>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'coupons', title: 'Coupons', docTitle: 'Coupons — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const ff = main.querySelector('[data-coupon-filters]');
        ff.addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(ff);
          const st = String(fd.get('status') || 'ALL');
          AP.setQuery({ search: String(fd.get('search') || '').trim() || null, status: st === 'ALL' ? null : st });
        });
        ff.querySelector('[name="status"]').addEventListener('change', () => ff.requestSubmit ? ff.requestSubmit() : ff.dispatchEvent(new Event('submit', { cancelable: true })));
        main.querySelectorAll('[data-clear-coupon-filters]').forEach((b) => b.addEventListener('click', () => AP.setQuery({ search: null, status: null })));
        main.querySelectorAll('[data-new-coupon]').forEach((b) => b.addEventListener('click', () => openCouponModal(() => AP.admin.reload())));
        main.querySelectorAll('[data-coupon-toggle]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-coupon-toggle'); const active = b.getAttribute('data-active') === '1';
          b.disabled = true;
          try { const res = await AP.api('/admin/coupons/' + id, { method: 'PATCH', body: { active: !active } }); AP.toast(res.message || 'Coupon updated.'); await AP.admin.reload(); }
          catch (e) { AP.toast(e.message, 'error'); b.disabled = false; }
        }));
        main.querySelectorAll('[data-coupon-delete]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-coupon-delete'), code = b.getAttribute('data-code'), used = Number(b.getAttribute('data-used') || 0);
          const ok = await AP.confirm({
            title: 'Delete coupon ' + code + '?',
            messageHtml: used > 0
              ? '<span class="mono font-semibold">' + esc(code) + '</span> has been redeemed <span class="mono font-semibold">' + used + '</span> time' + (used === 1 ? '' : 's') + '. Deleting removes the code from checkout; past orders keep their coupon code and redemption records. This cannot be undone.'
              : 'This permanently removes <span class="mono font-semibold">' + esc(code) + '</span> from checkout. This cannot be undone.',
            confirmText: 'Delete coupon', cancelText: 'Keep coupon', danger: true
          });
          if (!ok) return;
          try { const res = await AP.api('/admin/coupons/' + id, { method: 'DELETE' }); AP.toast(res.message || 'Coupon deleted.'); await AP.admin.reload(); }
          catch (e) { AP.toast(e.message, 'error'); }
        }));
      }
    };
  }

  // ======================= ORDERS =======================
  function orderSummaryStrip(o) {
    return '<div class="rounded-[6px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900/60">' +
      '<div class="flex flex-wrap items-center justify-between gap-2"><div class="min-w-0"><p class="flex flex-wrap items-center gap-1.5"><span class="mono text-[12.5px] font-bold">' + esc(o.order_code) + '</span>' + AP.statusBadge(o.status) + '</p><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">' + esc(AP.fmtDate(o.created_at, { time: true })) + ' &middot; ' + esc(o.user_name) + ' &lt;' + esc(o.user_email) + '&gt;</p></div><div class="text-right"><p class="mono text-sm font-bold">' + esc(AP.money(o.total_cents)) + '</p><p class="text-[10.5px] text-zinc-500 dark:text-zinc-400">' + o.qty + ' &times; ' + esc(AP.money(o.unit_price_cents)) + '</p></div></div>' +
      '<dl class="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-zinc-200 pt-2.5 text-[11.5px] dark:border-zinc-700 sm:grid-cols-4">' +
        '<div><dt class="text-zinc-500 dark:text-zinc-400">Product</dt><dd class="mt-0.5 truncate font-semibold">' + esc(o.product_name) + '</dd></div>' +
        '<div><dt class="text-zinc-500 dark:text-zinc-400">Subtotal</dt><dd class="mono mt-0.5 font-medium">' + esc(AP.money(o.subtotal_cents)) + '</dd></div>' +
        '<div><dt class="text-zinc-500 dark:text-zinc-400">Discount' + (o.coupon_code ? ' (' + esc(o.coupon_code) + ')' : '') + '</dt><dd class="mono mt-0.5 font-medium text-emerald-700 dark:text-emerald-400">' + (o.discount_cents ? '-' + esc(AP.money(o.discount_cents)) : '$0.00') + '</dd></div>' +
        '<div><dt class="text-zinc-500 dark:text-zinc-400">Wallet before &rarr; after</dt><dd class="mono mt-0.5 font-medium">' + esc(AP.money(o.balance_before_cents)) + ' &rarr; ' + esc(AP.money(o.balance_after_cents)) + '</dd></div>' +
      '</dl>' +
      (o.warranty_until ? '<p class="mt-2 text-[10.5px] text-zinc-500 dark:text-zinc-400">Warranty valid until <span class="mono font-semibold">' + esc(AP.fmtDate(o.warranty_until)) + '</span></p>' : '') +
      '</div>';
  }

  function openOrderKeysModal(order, opts) {
    opts = opts || {};
    let current = order;
    let busy = false;
    const entry = AP.modal({
      title: 'Order keys',
      subtitle: 'Keys delivered for this order. They stay linked to the order forever — replacements swap the delivered key only.',
      size: 'max-w-2xl',
      body: '<div data-ok-root></div>',
      onMount({ body, close }) {
        const root = body.querySelector('[data-ok-root]');
        function paint() {
          const o = current;
          const allKeys = (o.keys || []).map((k) => k.key_value).join('\n');
          const keysHtml = o.keys.length ? o.keys.map((k, i) =>
            '<div class="flex flex-col gap-2 rounded-[5px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900 sm:flex-row sm:items-center">' +
              '<span class="mono inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] bg-white text-[10px] font-bold text-zinc-500 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700">' + (i + 1) + '</span>' +
              '<div class="min-w-0 flex-1"><code class="mono block break-all text-[12px] font-semibold leading-relaxed text-zinc-800 dark:text-zinc-100">' + esc(k.key_value) + '</code><p class="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400"><span class="mono">key #' + k.product_key_id + '</span>' + (k.key_status ? '<span class="badge ' + (k.key_status === 'SOLD' ? 'badge-info' : k.key_status === 'HOLD' ? 'badge-warn' : 'badge-success') + '">' + esc(k.key_status) + '</span>' : '') + '</p></div>' +
              '<div class="flex shrink-0 flex-wrap items-center gap-1.5"><button type="button" class="btn btn-primary btn-sm" data-ok-copy="' + esc(k.key_value) + '"><i data-lucide="copy"></i>Copy Key</button>' + (o.status === 'COMPLETED' ? '<button type="button" class="btn btn-secondary btn-sm" data-ok-replace="' + k.id + '"' + (busy ? ' disabled' : '') + '><i data-lucide="refresh-cw"></i>Replace</button>' : '') + '</div>' +
            '</div>').join('') : '<div class="rounded-[5px] border border-dashed border-zinc-200 px-3 py-6 text-center text-[11.5px] text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">No keys are recorded for this order.</div>';
          root.innerHTML = orderSummaryStrip(o) +
            '<div class="mt-3 flex flex-wrap items-center justify-between gap-2"><h3 class="flex items-center gap-1.5 text-xs font-semibold"><i data-lucide="key-round" class="h-4 w-4 text-[#c81e1e]"></i>Delivered keys (' + o.keys.length + ')</h3>' + (o.keys.length > 1 ? '<button type="button" class="btn btn-secondary btn-sm" data-ok-copy-all><i data-lucide="copy-check"></i>Copy All Keys</button>' : '') + '</div>' +
            '<div class="mt-2 space-y-2">' + keysHtml + '</div>' +
            '<div class="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" class="btn btn-secondary" data-modal-close>Close</button>' + (o.status === 'COMPLETED' ? '<button type="button" class="btn btn-accent" data-ok-replace-all><i data-lucide="refresh-cw"></i>Replace all keys</button>' : '') + '</div>';
          AP.iconsIn(root);
          root.querySelector('[data-ok-copy-all]') && root.querySelector('[data-ok-copy-all]').addEventListener('click', () => AP.copy(allKeys, 'All keys copied'));
          root.querySelectorAll('[data-ok-copy]').forEach((b) => b.addEventListener('click', () => AP.copy(b.getAttribute('data-ok-copy'), 'Key copied')));
          root.querySelectorAll('[data-ok-replace]').forEach((b) => b.addEventListener('click', () => doReplace(Number(b.getAttribute('data-ok-replace')))));
          const all = root.querySelector('[data-ok-replace-all]');
          if (all) all.addEventListener('click', () => doReplace(null));
          // Close buttons injected after mount aren't bound by the modal helper.
          root.querySelectorAll('[data-modal-close]').forEach((b) => b.addEventListener('click', () => close()));
        }
        async function doReplace(orderKeyId) {
          if (busy) return;
          const label = orderKeyId ? 'Replace this key?' : 'Replace all ' + current.keys.length + ' key(s)?';
          const ok = await AP.confirm({
            title: label,
            messageHtml: 'The current ' + (orderKeyId ? 'key is' : 'keys are') + ' moved to <span class="font-semibold">HOLD</span> and the next UNSOLD key' + (orderKeyId ? ' is' : 's are') + ' pulled from stock. The customer is notified automatically.',
            confirmText: 'Replace key' + (orderKeyId ? '' : 's'), cancelText: 'Cancel'
          });
          if (!ok) return;
          busy = true; paint();
          try {
            const r = await AP.api('/admin/orders/' + current.id + '/replace', { method: 'POST', body: orderKeyId ? { orderKeyId: orderKeyId } : {} });
            current = r.order; busy = false;
            AP.toast(r.message || 'Key replaced.');
            paint();
            if (typeof opts.onDone === 'function') opts.onDone();
          } catch (e) { busy = false; paint(); AP.toast(e.message || 'Could not replace key.', 'error'); }
        }
        paint();
      }
    });
    return entry;
  }

  function openReplaceModal(order, onDone) {
    if (!order.keys || !order.keys.length) { AP.toast('This order has no keys to replace.', 'error'); return; }
    if (order.status !== 'COMPLETED') { AP.toast('Refunded orders cannot have keys replaced.', 'error'); return; }
    const state = { busy: false, selected: order.keys[0].id };
    AP.modal({
      title: 'Replace a key',
      subtitle: 'Choose which delivered key to swap. The old key is placed on HOLD and the next UNSOLD key is delivered.',
      size: 'max-w-lg',
      body: '<div class="space-y-3">' + orderSummaryStrip(order) +
        '<div class="space-y-2" role="radiogroup" aria-label="Key to replace">' + order.keys.map((k, i) =>
          '<label class="flex cursor-pointer items-start gap-2.5 rounded-[5px] border border-zinc-200 p-3 transition-colors hover:bg-zinc-50 has-[:checked]:border-rose-300 has-[:checked]:bg-rose-50/60 dark:border-zinc-700 dark:hover:bg-zinc-900 dark:has-[:checked]:border-rose-900/60 dark:has-[:checked]:bg-rose-950/20">' +
            '<input type="radio" name="rk" class="mt-1 h-4 w-4 accent-[#c81e1e]" value="' + k.id + '"' + (i === 0 ? ' checked' : '') + '><span class="min-w-0 flex-1"><code class="mono block break-all text-[11.5px] font-semibold leading-relaxed">' + esc(k.key_value) + '</code><span class="mt-1 block text-[10.5px] text-zinc-500 dark:text-zinc-400">Delivered key #' + k.product_key_id + '</span></span></label>').join('') + '</div>' +
        '<p class="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">A replacement needs an UNSOLD key in stock for this product. If stock is empty the request fails and nothing changes.</p>' +
        '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
        '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800 sm:flex-row sm:justify-end"><button type="button" class="btn btn-secondary" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" data-rk-submit><i data-lucide="refresh-cw"></i>Replace key</button></div></div>',
      beforeClose: () => !state.busy,
      onMount({ body, close }) {
        body.querySelectorAll('input[name="rk"]').forEach((r) => r.addEventListener('change', () => { if (r.checked) state.selected = Number(r.value); }));
        const btn = body.querySelector('[data-rk-submit]');
        btn.addEventListener('click', async () => {
          if (state.busy) return;
          const errBox = body.querySelector('[data-form-error]');
          errBox.classList.add('hidden');
          state.busy = true; btn.disabled = true; const old = btn.innerHTML; btn.innerHTML = '<span class="spinner"></span>Replacing';
          try {
            const r = await AP.api('/admin/orders/' + order.id + '/replace', { method: 'POST', body: { orderKeyId: state.selected } });
            state.busy = false;
            AP.toast(r.message || 'Key replaced. Customer notified.');
            close();
            if (typeof onDone === 'function') onDone(r.order);
          } catch (e) {
            state.busy = false; btn.disabled = false; btn.innerHTML = old; AP.icons();
            AP.admin.formError(body, e.message || 'Could not replace the key.');
          }
        });
      }
    });
  }

  function openRefundModal(order, onDone) {
    const state = { busy: false };
    AP.modal({
      title: 'Refund ' + order.order_code + '?',
      subtitle: 'The order is marked REFUNDED and the full amount is credited back to the customer wallet in one atomic transaction.',
      size: 'max-w-lg',
      body: '<form data-refund-form class="space-y-3" novalidate>' + orderSummaryStrip(order) +
        '<div class="alert alert-warn"><i data-lucide="triangle-alert" class="mt-px h-4 w-4 shrink-0"></i><div><p class="font-semibold">' + esc(AP.money(order.total_cents)) + ' will be returned to ' + esc(order.user_email) + '</p><p class="mt-0.5">Delivered keys stay visible to the customer for reference, but the order can no longer be replaced. This cannot be undone.</p></div></div>' +
        '<div><label class="label" for="rf-note">Internal note <span class="font-normal normal-case text-zinc-400">(optional — shown to the customer)</span></label><textarea id="rf-note" name="note" class="input" rows="2" maxlength="300" placeholder="e.g. Key did not activate on the customer machine."></textarea></div>' +
        '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
        '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800 sm:flex-row sm:justify-end"><button type="button" class="btn btn-secondary" data-modal-close>Cancel</button><button type="submit" class="btn btn-accent"><i data-lucide="rotate-ccw"></i>Refund ' + esc(AP.money(order.total_cents)) + '</button></div></form>',
      beforeClose: () => !state.busy,
      onMount({ body, close }) {
        const form = body.querySelector('[data-refund-form]');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (state.busy) return;
          const btn = form.querySelector('button[type="submit"]'); const old = btn.innerHTML;
          state.busy = true; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Refunding';
          try {
            const r = await AP.api('/admin/orders/' + order.id + '/refund', { method: 'POST', body: { note: form.querySelector('[name="note"]').value.trim() } });
            state.busy = false;
            AP.toast(r.message || 'Order refunded.');
            close();
            if (typeof onDone === 'function') onDone(r.order);
          } catch (err) {
            state.busy = false; btn.disabled = false; btn.innerHTML = old; AP.icons();
            AP.admin.formError(form, err.message || 'Could not refund this order.');
          }
        });
      }
    });
  }

  async function ordersView(ctx) {
    const q = ctx.query || {};
    const params = new URLSearchParams();
    ['search', 'status', 'page'].forEach((k) => { if (q[k]) params.set(k, q[k]); });
    const r = await AP.api('/admin/orders?' + params.toString());
    const orders = r.orders || [], stats = r.stats || {}, pg = r.pagination;
    const selStatus = ['COMPLETED', 'REFUNDED'].includes(String(q.status || '').toUpperCase()) ? String(q.status).toUpperCase() : 'ALL';
    const hasFilters = !!(q.search || selStatus !== 'ALL');

    const rows = orders.length ? orders.map((o) => {
      const keyCount = (o.keys || []).length;
      return '<tr>' +
        '<td data-label="Order"><span class="mono text-[12px] font-bold text-zinc-900 dark:text-zinc-100">' + esc(o.order_code) + '</span><p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">' + esc(AP.fmtDate(o.created_at, { time: true })) + '</p></td>' +
        '<td data-label="Customer"><p class="break-anywhere text-[12px] font-semibold text-zinc-900 dark:text-zinc-100">' + esc(o.user_name) + '</p><p class="break-anywhere text-[10.5px] text-zinc-500 dark:text-zinc-400">' + esc(o.user_email) + '</p></td>' +
        '<td data-label="Product"><p class="text-[12px] font-medium">' + esc(o.product_name) + '</p><p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400"><span class="mono">&times; ' + o.qty + '</span> &middot; <span class="mono">' + keyCount + '</span> key' + (keyCount === 1 ? '' : 's') + '</p></td>' +
        '<td data-label="Total"><span class="mono text-[12.5px] font-bold">' + esc(AP.money(o.total_cents)) + '</span>' + (o.discount_cents ? '<p class="text-[10.5px] text-emerald-700 dark:text-emerald-400"><span class="mono">-' + esc(AP.money(o.discount_cents)) + '</span>' + (o.coupon_code ? ' <span class="badge">' + esc(o.coupon_code) + '</span>' : '') + '</p>' : '') + '</td>' +
        '<td data-label="Wallet"><span class="mono text-[11px] text-zinc-600 dark:text-zinc-300">' + esc(AP.money(o.balance_before_cents)) + ' &rarr; ' + esc(AP.money(o.balance_after_cents)) + '</span></td>' +
        '<td data-label="Status">' + AP.statusBadge(o.status) + (o.warranty_until && o.status === 'COMPLETED' ? '<p class="mt-1 text-[10px] text-zinc-500 dark:text-zinc-400">Warranty to <span class="mono">' + esc(AP.fmtDate(o.warranty_until)) + '</span></p>' : '') + '</td>' +
        '<td data-label="" class="stack-cell"><div class="flex flex-wrap items-center gap-1.5 sm:justify-end">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-order-keys="' + o.id + '"><i data-lucide="key-round"></i>View Keys</button>' +
          (o.status === 'COMPLETED'
            ? '<button type="button" class="btn btn-secondary btn-sm" data-order-replace="' + o.id + '"><i data-lucide="refresh-cw"></i>Replace Key</button><button type="button" class="btn btn-accent btn-sm" data-order-refund="' + o.id + '"><i data-lucide="rotate-ccw"></i>Refund</button>'
            : '<span class="text-[10.5px] text-zinc-400">No actions — refunded</span>') +
        '</div></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="7" data-label="" class="stack-cell">' + AP.admin.empty(hasFilters ? 'No orders match these filters' : 'No orders yet', hasFilters ? 'Try a different search term or clear the status filter.' : 'Completed customer orders will appear here with their delivered keys.', 'shopping-cart') + '</td></tr>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Orders', 'Every completed and refunded order. View delivered keys, replace a key from stock, or refund the full amount to the customer wallet.') +
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">' +
          AP.admin.stat('Completed orders', String(stats.completed || 0), 'Paid and delivered', 'check-circle-2', { tone: 'text-emerald-600 dark:text-emerald-400' }) +
          AP.admin.stat('Completed revenue', AP.money(stats.revenue || 0), 'Gross sales of completed orders', 'trending-up', { tone: 'text-[#c81e1e]' }) +
          AP.admin.stat('Refunded orders', String(stats.refunded || 0), 'Credited back to wallets', 'rotate-ccw', { tone: 'text-zinc-500' }) +
          AP.admin.stat('Total orders', String(stats.total || 0), 'Completed + refunded', 'shopping-cart', { tone: 'text-zinc-500' }) +
        '</div>' +
        '<form class="card p-3 sm:p-4" data-order-filters novalidate>' +
          '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">' +
            '<div class="sm:col-span-6"><label class="label" for="or-search">Search</label><div class="relative"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="or-search" name="search" class="input pl-8" placeholder="Order code, product, customer name or email…" value="' + esc(q.search || '') + '"></div></div>' +
            '<div class="sm:col-span-2"><label class="label" for="or-status">Status</label><select id="or-status" name="status" class="input"><option value="ALL"' + (selStatus === 'ALL' ? ' selected' : '') + '>All statuses</option><option value="COMPLETED"' + (selStatus === 'COMPLETED' ? ' selected' : '') + '>Completed</option><option value="REFUNDED"' + (selStatus === 'REFUNDED' ? ' selected' : '') + '>Refunded</option></select></div>' +
            '<div class="flex items-end gap-2 sm:col-span-4"><button type="submit" class="btn btn-primary"><i data-lucide="filter"></i>Apply</button>' + (hasFilters ? '<button type="button" class="btn btn-secondary" data-clear-order-filters><i data-lucide="rotate-ccw"></i>Clear</button>' : '') + '</div>' +
          '</div>' +
        '</form>' +
        '<section class="card overflow-hidden">' +
          '<div class="overflow-x-auto"><table class="rtable"><thead><tr><th>Order</th><th>Customer</th><th>Product</th><th>Total</th><th>Wallet</th><th>Status</th><th class="text-right">Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          (pg && pg.total > 0 ? '<div class="border-t border-zinc-200 px-3 py-3 dark:border-zinc-800 sm:px-4">' + AP.pager(pg) + '</div>' : '') +
        '</section>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'orders', title: 'Orders', docTitle: 'Orders — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const ff = main.querySelector('[data-order-filters]');
        ff.addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(ff);
          const st = String(fd.get('status') || 'ALL');
          AP.setQuery({ search: String(fd.get('search') || '').trim() || null, status: st === 'ALL' ? null : st });
        });
        ff.querySelector('[name="status"]').addEventListener('change', () => { if (ff.requestSubmit) ff.requestSubmit(); else ff.dispatchEvent(new Event('submit', { cancelable: true })); });
        main.querySelectorAll('[data-clear-order-filters]').forEach((b) => b.addEventListener('click', () => AP.setQuery({ search: null, status: null })));
        const reload = () => AP.admin.reload();
        const find = (id) => orders.find((o) => o.id === id);
        main.querySelectorAll('[data-order-keys]').forEach((b) => b.addEventListener('click', () => { const o = find(Number(b.getAttribute('data-order-keys'))); if (o) openOrderKeysModal(o, { onDone: reload }); }));
        main.querySelectorAll('[data-order-replace]').forEach((b) => b.addEventListener('click', () => { const o = find(Number(b.getAttribute('data-order-replace'))); if (o) openReplaceModal(o, reload); }));
        main.querySelectorAll('[data-order-refund]').forEach((b) => b.addEventListener('click', () => { const o = find(Number(b.getAttribute('data-order-refund'))); if (o) openRefundModal(o, reload); }));
      }
    };
  }

  AP.admin.openOrderKeysModal = openOrderKeysModal;
  AP.addRoute('/admin/coupons', couponsView);
  AP.addRoute('/admin/orders', ordersView);
})();

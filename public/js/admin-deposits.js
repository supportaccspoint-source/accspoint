/* AccsPoint admin deposits + crypto wallets manager. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  function shortAddr(a) {
    const s = String(a || '');
    if (s.length <= 18) return s;
    return s.slice(0, 9) + '…' + s.slice(-6);
  }

  // ======================= WALLET MODAL =======================
  function openWalletModal(wallet, onDone) {
    const isEdit = !!(wallet && wallet.id);
    const w = wallet || {};
    const state = { saving: false, initial: '' };
    const body =
      '<form data-wallet-form class="space-y-3" novalidate>' +
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
          '<div><label class="label" for="wf-network">Network code *</label><input id="wf-network" name="network" class="input mono uppercase" maxlength="24" placeholder="e.g. USDT_TRC20" value="' + esc(w.network || '') + '" autocomplete="off"><p class="field-hint">2–24 chars: A–Z, 0–9, underscore. Shown in the deposit wizard.</p></div>' +
          '<div><label class="label" for="wf-label">Display label *</label><input id="wf-label" name="label" class="input" maxlength="80" placeholder="e.g. USDT — TRC20 (Tron)" value="' + esc(w.label || '') + '"></div>' +
          '<div class="sm:col-span-2"><label class="label" for="wf-address">Wallet address *</label><textarea id="wf-address" name="address" class="input mono text-[11.5px]" rows="2" maxlength="200" placeholder="Paste the receiving address exactly…" spellcheck="false" autocomplete="off">' + esc(w.address || '') + '</textarea><p class="field-hint">No spaces allowed. Customers copy this address from the deposit wizard — double-check it.</p></div>' +
          '<div><label class="label" for="wf-min">Minimum deposit ($) *</label><input id="wf-min" name="min_amount" class="input mono" inputmode="decimal" placeholder="1.00" value="' + (w.min_amount_cents != null ? AP.dollars(w.min_amount_cents) : '1.00') + '"><p class="field-hint">At least $1.00. The effective minimum is the larger of this and the global setting.</p></div>' +
          '<div class="flex items-end"><label class="inline-flex cursor-pointer items-center gap-2 pb-2 text-xs font-medium"><input type="checkbox" name="active" class="h-4 w-4 accent-[#c81e1e]"' + (w.active === false ? '' : ' checked') + '>Active — offered in the deposit wizard</label></div>' +
          '<div class="sm:col-span-2"><label class="label" for="wf-warning">Network warning <span class="font-normal normal-case text-zinc-400">(optional, shown to the customer)</span></label><textarea id="wf-warning" name="warning" class="input" rows="2" maxlength="300" placeholder="e.g. Send only USDT on the Tron (TRC20) network. Other assets or networks will be lost.">' + esc(w.warning || '') + '</textarea></div>' +
        '</div>' +
        '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
        '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800 sm:flex-row sm:justify-end"><button type="button" class="btn btn-secondary" data-modal-close>Cancel</button><button type="submit" class="btn btn-primary" data-save><i data-lucide="save"></i>' + (isEdit ? 'Save wallet' : 'Add wallet') + '</button></div>' +
      '</form>';
    const snap = (form) => Array.from(form.querySelectorAll('input,textarea')).map((el) => el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value).join('\u0001');

    AP.modal({
      title: isEdit ? 'Edit wallet ' + esc(w.network) : 'Add crypto wallet',
      subtitle: isEdit ? 'Changing the address affects new deposits immediately. Pending deposits keep the address they were quoted.' : 'Active wallets appear in the customer deposit wizard instantly.',
      size: 'max-w-2xl',
      body: body,
      beforeClose: async function () {
        if (state.saving) return false;
        const form = document.querySelector('[data-wallet-form]');
        if (!form || snap(form) === state.initial) return true;
        return await AP.confirm({ title: 'Discard unsaved changes?', message: 'Your wallet changes have not been saved yet.', confirmText: 'Discard changes', cancelText: 'Keep editing', danger: true });
      },
      onMount({ body: b, close }) {
        const form = b.querySelector('[data-wallet-form]');
        const errBox = form.querySelector('[data-form-error]');
        const netEl = form.querySelector('[name="network"]');
        netEl.addEventListener('input', () => { netEl.value = netEl.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''); });
        state.initial = snap(form);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (state.saving) return;
          errBox.classList.add('hidden');
          const val = (n) => String(form.querySelector('[name="' + n + '"]').value || '').trim();
          const network = val('network').toUpperCase();
          if (!/^[A-Z0-9_]{2,24}$/.test(network)) { AP.admin.formError(form, 'Network code must be 2–24 characters (A–Z, 0–9, underscore), e.g. USDT_TRC20.'); netEl.focus(); return; }
          if (val('label').length < 2) { AP.admin.formError(form, 'Display label must be at least 2 characters.'); form.querySelector('[name="label"]').focus(); return; }
          const address = val('address');
          if (address.length < 4) { AP.admin.formError(form, 'Wallet address is required.'); form.querySelector('[name="address"]').focus(); return; }
          if (/\s/.test(address)) { AP.admin.formError(form, 'Wallet address cannot contain spaces.'); form.querySelector('[name="address"]').focus(); return; }
          const minRaw = val('min_amount').replace(/[$,\s]/g, '');
          if (!/^\d+(\.\d{1,2})?$/.test(minRaw) || Number(minRaw) < 1) { AP.admin.formError(form, 'Minimum deposit must be at least $1.00 (max 2 decimals).'); form.querySelector('[name="min_amount"]').focus(); return; }
          const payload = { network: network, label: val('label'), address: address, min_amount: minRaw, warning: val('warning'), active: form.querySelector('[name="active"]').checked };
          const btn = form.querySelector('[data-save]'); const old = btn.innerHTML;
          state.saving = true; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Saving';
          try {
            const r = isEdit ? await AP.api('/admin/wallets/' + w.id, { method: 'PUT', body: payload }) : await AP.api('/admin/wallets', { method: 'POST', body: payload });
            state.saving = false; state.initial = snap(form);
            AP.toast(r.message || (isEdit ? 'Wallet updated.' : 'Wallet added.'));
            close();
            if (typeof onDone === 'function') onDone(r.wallets);
          } catch (err) {
            state.saving = false; btn.disabled = false; btn.innerHTML = old; AP.icons();
            AP.admin.formError(form, err.message || 'Could not save wallet.');
          }
        });
      }
    });
  }

  // ======================= DEPOSIT APPROVE / REJECT =======================
  async function approveDeposit(dep) {
    const note = await AP.admin.askText({
      title: 'Approve & credit ' + dep.ref + '?',
      message: '<div class="rounded-[5px] border border-zinc-200 bg-zinc-50 p-3 text-[11.5px] dark:border-zinc-700 dark:bg-zinc-900">' +
        '<div class="flex items-center justify-between gap-2"><span class="font-semibold text-zinc-900 dark:text-zinc-100">' + esc(dep.user_name) + '</span><span class="mono text-sm font-bold text-emerald-700 dark:text-emerald-400">+' + esc(AP.money(dep.amount_cents)) + '</span></div>' +
        '<p class="mt-1 break-anywhere text-zinc-500 dark:text-zinc-400">' + esc(dep.user_email) + ' &middot; <span class="mono">' + esc(dep.network) + '</span></p>' +
        '<p class="mono mt-1 break-all text-[10.5px] text-zinc-500 dark:text-zinc-400">TX ' + esc(dep.tx_hash) + '</p></div>' +
        '<p class="mt-2">Crediting is atomic: the deposit is locked, marked APPROVED and the wallet balance increases once. Double-approval is rejected server-side.</p>',
      label: 'Approval note', optional: true, value: '', placeholder: 'Optional note saved on the deposit…', maxlength: 300,
      confirmText: 'Approve & Credit ' + AP.money(dep.amount_cents), cancelText: 'Cancel', multiline: false
    });
    if (note === null) return false;
    try {
      const r = await AP.api('/admin/deposits/' + dep.id + '/approve', { method: 'POST', body: { note: note } });
      AP.toast(r.message || 'Deposit approved and credited.');
      return true;
    } catch (e) { AP.toast(e.message || 'Could not approve deposit.', 'error'); return false; }
  }

  async function rejectDeposit(dep) {
    const note = await AP.admin.askText({
      title: 'Reject ' + dep.ref + '?',
      message: 'Rejecting <span class="mono font-semibold">' + esc(dep.ref) + '</span> for <span class="mono font-semibold">' + esc(AP.money(dep.amount_cents)) + '</span> (' + esc(dep.user_name) + '). No funds are credited. The customer sees your reason and is notified.',
      label: 'Rejection reason *', value: '', placeholder: 'e.g. Transaction ID not found on-chain or amount mismatch.', maxlength: 500, rows: 3,
      minLength: 3, minMessage: 'Add a short note explaining why this deposit was rejected (at least 3 characters).',
      confirmText: 'Reject deposit', cancelText: 'Cancel', danger: true
    });
    if (note === null) return false;
    try {
      const r = await AP.api('/admin/deposits/' + dep.id + '/reject', { method: 'POST', body: { note: note } });
      AP.toast(r.message || 'Deposit rejected. User notified.');
      return true;
    } catch (e) { AP.toast(e.message || 'Could not reject deposit.', 'error'); return false; }
  }

  // ======================= DEPOSITS VIEW =======================
  async function depositsView(ctx) {
    const q = ctx.query || {};
    const params = new URLSearchParams();
    ['search', 'status', 'network', 'page'].forEach((k) => { if (q[k]) params.set(k, q[k]); });
    const [r, wRes] = await Promise.all([AP.api('/admin/deposits?' + params.toString()), AP.api('/admin/wallets')]);
    const deposits = r.deposits || [], stats = r.stats || {}, pg = r.pagination, filterWallets = r.wallets || [];
    const wallets = wRes.wallets || [], fallbacks = wRes.fallbacks || {};
    const selStatus = ['PENDING', 'APPROVED', 'REJECTED'].includes(String(q.status || '').toUpperCase()) ? String(q.status).toUpperCase() : 'ALL';
    const selNetwork = String(q.network || 'ALL').toUpperCase();
    const hasFilters = !!(q.search || selStatus !== 'ALL' || selNetwork !== 'ALL');

    const rows = deposits.length ? deposits.map((d) => {
      const pending = d.status === 'PENDING';
      const addr = shortAddr(d.wallet_address);
      return '<tr' + (pending ? ' class="bg-amber-50/40 dark:bg-amber-950/10"' : '') + '>' +
        '<td data-label="Deposit"><span class="mono text-[12px] font-bold text-zinc-900 dark:text-zinc-100">' + esc(d.ref) + '</span><p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">' + esc(AP.fmtDate(d.created_at, { time: true })) + '</p></td>' +
        '<td data-label="User"><p class="break-anywhere text-[12px] font-semibold text-zinc-900 dark:text-zinc-100">' + esc(d.user_name) + '</p><p class="break-anywhere text-[10.5px] text-zinc-500 dark:text-zinc-400">' + esc(d.user_email) + '</p></td>' +
        '<td data-label="Network"><span class="badge badge-dark mono">' + esc(d.network) + '</span><p class="mono mt-1 break-all text-[10.5px] leading-relaxed text-zinc-500 dark:text-zinc-400" title="' + esc(d.wallet_address) + '">' + esc(addr) + '</p></td>' +
        '<td data-label="Amount"><span class="mono text-[12.5px] font-bold">' + esc(AP.money(d.amount_cents)) + '</span></td>' +
        '<td data-label="TX ID"><code class="mono block max-w-[220px] break-all text-[10.5px] leading-relaxed text-zinc-700 dark:text-zinc-300">' + esc(d.tx_hash) + '</code><button type="button" class="btn btn-ghost btn-xs mt-1" data-copy="' + esc(d.tx_hash) + '" data-copy-message="TX ID copied"><i data-lucide="copy"></i>Copy TX</button></td>' +
        '<td data-label="Status">' + AP.statusBadge(d.status) + (d.reviewed_at ? '<p class="mt-1 text-[10.5px] text-zinc-500 dark:text-zinc-400">' + esc(AP.fmtDate(d.reviewed_at, { time: true })) + (d.reviewed_by_email ? ' by ' + esc(d.reviewed_by_email) : '') + '</p>' : '') + (d.admin_note ? '<p class="mt-1 max-w-[200px] break-anywhere rounded-[3px] bg-zinc-100 px-1.5 py-1 text-[10.5px] leading-relaxed text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">' + esc(d.admin_note) + '</p>' : '') + '</td>' +
        '<td data-label="" class="stack-cell">' + (pending
          ? '<div class="flex flex-wrap items-center gap-1.5 sm:justify-end"><button type="button" class="btn btn-primary btn-sm" data-dep-approve="' + d.id + '"><i data-lucide="check"></i>Approve &amp; Credit</button><button type="button" class="btn btn-accent btn-sm" data-dep-reject="' + d.id + '"><i data-lucide="x"></i>Reject</button><button type="button" class="btn btn-secondary btn-sm" data-dep-contact="' + d.user_id + '" title="Open live chat thread"><i data-lucide="message-circle"></i>Contact</button></div>'
          : '<div class="flex flex-wrap items-center gap-1.5 sm:justify-end"><p class="mr-auto text-[10.5px] text-zinc-400 sm:order-first sm:mr-0 sm:text-right">' + (d.status === 'APPROVED' ? 'Credited to wallet' : 'No credit issued') + '</p><button type="button" class="btn btn-secondary btn-sm" data-dep-contact="' + d.user_id + '" title="Open live chat thread"><i data-lucide="message-circle"></i>Contact</button></div>') + '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="7" data-label="" class="stack-cell">' + AP.admin.empty(hasFilters ? 'No deposits match these filters' : 'No deposits yet', hasFilters ? 'Try clearing the search, status or network filter.' : 'Customer crypto deposit claims will appear here for manual review.', 'wallet') + '</td></tr>';

    const walletCards = wallets.length ? wallets.map((w) => {
      const effMin = Math.max(100, w.min_amount_cents || 0, fallbacks.min_deposit_cents || 100);
      return '<div class="rounded-[6px] border border-zinc-200 bg-white p-3.5 dark:border-zinc-700 dark:bg-[#18181b]">' +
        '<div class="flex items-start justify-between gap-2"><div class="flex flex-wrap items-center gap-1.5"><span class="badge badge-dark mono">' + esc(w.network) + '</span>' + (w.active ? '<span class="badge badge-success">Active</span>' : '<span class="badge">Inactive</span>') + (w.pending_deposits ? '<span class="badge badge-warn">' + w.pending_deposits + ' pending</span>' : '') + '</div><div class="flex shrink-0 items-center gap-1"><button type="button" class="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800" data-wallet-edit="' + w.id + '" title="Edit wallet" aria-label="Edit wallet ' + esc(w.network) + '"><i data-lucide="pencil" class="h-3.5 w-3.5"></i></button><button type="button" class="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-rose-200 bg-rose-50 text-[#c81e1e] hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300" data-wallet-delete="' + w.id + '" data-network="' + esc(w.network) + '" title="Delete wallet" aria-label="Delete wallet ' + esc(w.network) + '"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button></div></div>' +
        '<p class="mt-2 text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100">' + esc(w.label) + '</p>' +
        '<div class="mt-1.5 flex items-start gap-1.5"><code class="mono min-w-0 flex-1 break-all rounded-[4px] bg-zinc-50 px-2 py-1.5 text-[10.5px] leading-relaxed text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">' + esc(w.address) + '</code><button type="button" class="btn btn-secondary btn-xs shrink-0" data-copy="' + esc(w.address) + '" data-copy-message="Address copied" aria-label="Copy address"><i data-lucide="copy" class="h-3 w-3"></i></button></div>' +
        '<p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-zinc-500 dark:text-zinc-400"><span>Min <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + esc(AP.money(w.min_amount_cents)) + '</span></span><span>Effective <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + esc(AP.money(effMin)) + '</span></span>' + (w.warning ? '<span class="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300"><i data-lucide="triangle-alert" class="h-3 w-3"></i>Warning set</span>' : '') + '</p>' +
        (w.warning ? '<p class="mt-1.5 break-anywhere text-[10.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(w.warning) + '</p>' : '') +
      '</div>';
    }).join('') : '<div class="xl:col-span-2">' + AP.admin.empty('No wallets configured', 'Add at least one active crypto wallet so customers can deposit.', 'wallet-cards') + '</div>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Crypto Deposits & Wallets', 'Review manual deposit claims, credit balances atomically, and manage the receiving wallets shown in the deposit wizard.', '<button type="button" class="btn btn-primary" data-add-wallet><i data-lucide="plus"></i>Add wallet</button>') +
        '<div class="grid grid-cols-2 gap-3 xl:grid-cols-4">' +
          AP.admin.stat('Pending approval', AP.money(stats.pending_cents || 0), '<span class="mono font-semibold text-amber-700 dark:text-amber-300">' + (stats.pending_count || 0) + '</span> deposit' + ((stats.pending_count || 0) === 1 ? '' : 's') + ' awaiting review', 'hourglass', { tone: 'text-amber-600 dark:text-amber-400' }) +
          AP.admin.stat('Approved & credited', AP.money(stats.approved_cents || 0), '<span class="mono font-semibold text-emerald-700 dark:text-emerald-400">' + (stats.approved_count || 0) + '</span> deposit' + ((stats.approved_count || 0) === 1 ? '' : 's') + ' credited', 'badge-check', { tone: 'text-emerald-600 dark:text-emerald-400' }) +
          AP.admin.stat('Rejected', String(stats.rejected_count || 0), 'Claims rejected with a reason', 'x-circle', { tone: 'text-zinc-500' }) +
          AP.admin.stat('Active wallets', String(wallets.filter((w) => w.active).length) + ' / ' + wallets.length, 'Offered in the deposit wizard', 'wallet', { tone: 'text-[#c81e1e]' }) +
        '</div>' +
        (stats.pending_count ? '<div class="alert alert-warn"><i data-lucide="hourglass" class="mt-px h-4 w-4 shrink-0"></i><div><p class="font-semibold">' + stats.pending_count + ' deposit' + (stats.pending_count === 1 ? '' : 's') + ' waiting for manual approval</p><p class="mt-0.5">Verify the TX ID on-chain before approving. Approval credits the customer wallet exactly once.</p></div></div>' : '') +
        '<form class="card p-3 sm:p-4" data-dep-filters novalidate>' +
          '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">' +
            '<div class="sm:col-span-4"><label class="label" for="dp-search">Search</label><div class="relative"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="dp-search" name="search" class="input pl-8" placeholder="Ref, TX ID, network, email, name…" value="' + esc(q.search || '') + '"></div></div>' +
            '<div class="sm:col-span-2"><label class="label" for="dp-status">Status</label><select id="dp-status" name="status" class="input"><option value="ALL"' + (selStatus === 'ALL' ? ' selected' : '') + '>All statuses</option><option value="PENDING"' + (selStatus === 'PENDING' ? ' selected' : '') + '>Pending</option><option value="APPROVED"' + (selStatus === 'APPROVED' ? ' selected' : '') + '>Approved</option><option value="REJECTED"' + (selStatus === 'REJECTED' ? ' selected' : '') + '>Rejected</option></select></div>' +
            '<div class="sm:col-span-2"><label class="label" for="dp-network">Network</label><select id="dp-network" name="network" class="input"><option value="ALL">All networks</option>' + filterWallets.map((w) => '<option value="' + esc(w.network) + '"' + (selNetwork === w.network ? ' selected' : '') + '>' + esc(w.network) + '</option>').join('') + '</select></div>' +
            '<div class="flex items-end gap-2 sm:col-span-4"><button type="submit" class="btn btn-primary"><i data-lucide="filter"></i>Apply</button>' + (hasFilters ? '<button type="button" class="btn btn-secondary" data-clear-dep-filters><i data-lucide="rotate-ccw"></i>Clear</button>' : '') + '</div>' +
          '</div>' +
        '</form>' +
        '<section class="card overflow-hidden">' +
          '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><div><h2 class="text-sm font-semibold">Deposit claims</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Pending claims are listed first. Duplicate TX IDs are blocked by a unique index.</p></div>' + (pg && pg.total ? '<span class="badge">' + pg.total + ' total</span>' : '') + '</div>' +
          '<div class="overflow-x-auto"><table class="rtable"><thead><tr><th>Deposit</th><th>User</th><th>Network</th><th>Amount</th><th>TX ID</th><th>Status</th><th class="text-right">Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          (pg && pg.total > 0 ? '<div class="border-t border-zinc-200 px-3 py-3 dark:border-zinc-800 sm:px-4">' + AP.pager(pg) + '</div>' : '') +
        '</section>' +
        '<section class="space-y-3">' +
          '<div class="flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold tracking-tight">Receiving wallets</h2><p class="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">Global minimum deposit is <span class="mono font-semibold">' + esc(AP.money(fallbacks.min_deposit_cents || 100)) + '</span> (change it in Settings). Fallbacks: TRC20 <span class="mono">' + (fallbacks.trc20 ? esc(shortAddr(fallbacks.trc20)) : 'not set') + '</span>, BEP20 <span class="mono">' + (fallbacks.bep20 ? esc(shortAddr(fallbacks.bep20)) : 'not set') + '</span>.</p></div><button type="button" class="btn btn-secondary btn-sm" data-add-wallet><i data-lucide="plus"></i>Add wallet</button></div>' +
          '<div class="grid grid-cols-1 gap-3 lg:grid-cols-2">' + walletCards + '</div>' +
        '</section>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'deposits', title: 'Crypto Deposits & Wallets', docTitle: 'Crypto Deposits & Wallets — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const ff = main.querySelector('[data-dep-filters]');
        ff.addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(ff);
          const st = String(fd.get('status') || 'ALL'), net = String(fd.get('network') || 'ALL');
          AP.setQuery({ search: String(fd.get('search') || '').trim() || null, status: st === 'ALL' ? null : st, network: net === 'ALL' ? null : net });
        });
        ff.querySelector('[name="status"]').addEventListener('change', () => { if (ff.requestSubmit) ff.requestSubmit(); else ff.dispatchEvent(new Event('submit', { cancelable: true })); });
        ff.querySelector('[name="network"]').addEventListener('change', () => { if (ff.requestSubmit) ff.requestSubmit(); else ff.dispatchEvent(new Event('submit', { cancelable: true })); });
        main.querySelectorAll('[data-clear-dep-filters]').forEach((b) => b.addEventListener('click', () => AP.setQuery({ search: null, status: null, network: null })));
        const reload = () => AP.admin.reload();
        const findDep = (id) => deposits.find((d) => d.id === id);
        main.querySelectorAll('[data-dep-approve]').forEach((b) => b.addEventListener('click', async () => {
          const d = findDep(Number(b.getAttribute('data-dep-approve'))); if (!d) return;
          b.disabled = true;
          const ok = await approveDeposit(d);
          if (ok) await reload(); else b.disabled = false;
        }));
        main.querySelectorAll('[data-dep-reject]').forEach((b) => b.addEventListener('click', async () => {
          const d = findDep(Number(b.getAttribute('data-dep-reject'))); if (!d) return;
          b.disabled = true;
          const ok = await rejectDeposit(d);
          if (ok) await reload(); else b.disabled = false;
        }));
        main.querySelectorAll('[data-add-wallet]').forEach((b) => b.addEventListener('click', () => openWalletModal(null, reload)));
        main.querySelectorAll('[data-dep-contact]').forEach((b) => b.addEventListener('click', async () => {
          b.disabled = true;
          try {
            const res = await AP.api('/admin/users/' + b.getAttribute('data-dep-contact') + '/chat-thread', { method: 'POST', body: {} });
            AP.navigate('/admin/support?thread=' + encodeURIComponent(res.key));
          } catch (e) { AP.toast(e.message || 'Could not open the chat thread.', 'error'); b.disabled = false; }
        }));
        main.querySelectorAll('[data-wallet-edit]').forEach((b) => b.addEventListener('click', () => {
          const w = wallets.find((x) => x.id === Number(b.getAttribute('data-wallet-edit')));
          if (w) openWalletModal(w, reload);
        }));
        main.querySelectorAll('[data-wallet-delete]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-wallet-delete'), network = b.getAttribute('data-network');
          const ok = await AP.confirm({ title: 'Delete wallet ' + network + '?', messageHtml: 'Customers will no longer see <span class="mono font-semibold">' + esc(network) + '</span> in the deposit wizard. Wallets with pending deposits cannot be deleted.', confirmText: 'Delete wallet', cancelText: 'Keep wallet', danger: true });
          if (!ok) return;
          try { const res = await AP.api('/admin/wallets/' + id, { method: 'DELETE' }); AP.toast(res.message || 'Wallet deleted.'); await AP.admin.reload(); }
          catch (e) { AP.toast(e.message || 'Could not delete wallet.', 'error'); }
        }));
      }
    };
  }

  AP.admin.openWalletModal = openWalletModal;
  AP.addRoute('/admin/deposits', depositsView);
})();

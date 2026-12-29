/* AccsPoint admin keys modal + categories manager. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  function textPrompt(opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
      const inputId = 'tp-' + Math.random().toString(36).slice(2, 8);
      AP.modal({
        title: esc(opts.title || 'Enter a value'),
        size: 'max-w-md',
        body: '<form data-tp-form novalidate><label class="label" for="' + inputId + '">' + esc(opts.label || 'Name') + '</label><input id="' + inputId + '" name="value" class="input" maxlength="' + (opts.maxlength || 80) + '" value="' + esc(opts.value || '') + '" placeholder="' + esc(opts.placeholder || '') + '">' + (opts.hint ? '<p class="field-hint">' + esc(opts.hint) + '</p>' : '') + '<p class="field-error hidden" data-tp-error></p><div class="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" class="btn btn-secondary" data-tp-cancel>Cancel</button><button type="submit" class="btn btn-primary">' + esc(opts.confirmText || 'Save') + '</button></div></form>',
        onClose: () => finish(null),
        onMount({ body, close }) {
          const form = body.querySelector('[data-tp-form]');
          const input = form.querySelector('input');
          const err = form.querySelector('[data-tp-error]');
          form.querySelector('[data-tp-cancel]').addEventListener('click', () => close());
          form.addEventListener('submit', (e) => {
            e.preventDefault();
            const v = input.value.trim();
            if (opts.required !== false && v.length < (opts.minLength || 2)) { err.textContent = opts.minMessage || 'Enter at least 2 characters.'; err.classList.remove('hidden'); input.focus(); return; }
            finish(v); close();
          });
          setTimeout(() => { try { input.focus(); input.select(); } catch (_) {} }, 40);
        }
      });
    });
  }
  AP.admin.textPrompt = textPrompt;

  // ======================= MANAGE KEYS MODAL =======================
  AP.admin.openKeysModal = function (productId, opts) {
    opts = opts || {};
    const state = { productId: productId, product: null, keys: [], counts: { ALL: 0, UNSOLD: 0, HOLD: 0, SOLD: 0 }, pagination: null, status: 'ALL', search: '', page: 1, selected: new Set(), loading: true, error: '', busy: false, dirty: false, listSeq: 0 };
    const STATUSES = [['ALL', 'All keys'], ['UNSOLD', 'Unsold'], ['HOLD', 'On hold'], ['SOLD', 'Sold']];

    const body =
      '<div data-keys-root>' +
        '<div class="flex items-center justify-center py-12"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>' +
      '</div>';

    const entry = AP.modal({
      title: 'Manage Keys',
      subtitle: 'Add, export and control key inventory. Sold keys stay linked to their order forever.',
      size: 'max-w-4xl',
      body: body,
      beforeClose: async function () {
        if (state.busy) return false;
        const ta = document.querySelector('[data-add-keys]');
        if (ta && ta.value.trim()) {
          return await AP.confirm({ title: 'Discard unsaved keys?', message: 'The key text you typed has not been added yet. Closing now will discard it.', confirmText: 'Discard keys', cancelText: 'Keep editing', danger: true });
        }
        return true;
      },
      onClose() {
        if (state.dirty && typeof opts.onChanged === 'function') { const cb = opts.onChanged; setTimeout(() => { try { cb(); } catch (e) { console.error(e); } }, 30); }
      },
      onMount({ body: b }) {
        const root = b.querySelector('[data-keys-root]');

        function statusBadge(s) { return s === 'UNSOLD' ? '<span class="badge badge-success">UNSOLD</span>' : s === 'HOLD' ? '<span class="badge badge-warn">HOLD</span>' : '<span class="badge badge-info">SOLD</span>'; }
        function selectedIds() { return Array.from(state.selected); }

        function template() {
          const p = state.product || {};
          const c = state.counts || {};
          const exportUrl = '/api/admin/products/' + state.productId + '/keys/export?status=' + encodeURIComponent(state.status);
          const tabs = STATUSES.map((t) => {
            const on = state.status === t[0];
            return '<button type="button" class="inline-flex h-8 items-center gap-1.5 rounded-[4px] border px-2.5 text-[11.5px] font-semibold transition-colors ' + (on ? 'border-transparent bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-700 dark:bg-[#18181b] dark:text-zinc-300 dark:hover:text-white') + '" data-k-status="' + t[0] + '"' + (on ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' + t[1] + '<span class="mono text-[10px] opacity-70">' + (c[t[0]] || 0) + '</span></button>';
          }).join('');
          return (
            '<div class="flex flex-wrap items-center gap-3 rounded-[6px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900/60">' +
              AP.admin.thumb(p, 'h-9 w-9 rounded-[6px]') +
              '<div class="min-w-0 flex-1"><p class="truncate text-[13px] font-semibold">' + esc(p.name || '') + '</p><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + (c.UNSOLD || 0) + '</span> unsold &middot; <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + (c.HOLD || 0) + '</span> on hold &middot; <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + (c.SOLD || 0) + '</span> sold</p></div>' +
              '<a href="' + esc(exportUrl) + '" download class="btn btn-secondary btn-sm"><i data-lucide="download"></i>Export ' + (state.status === 'ALL' ? 'all' : state.status.toLowerCase()) + ' CSV</a>' +
            '</div>' +
            '<div class="mt-3 rounded-[6px] border border-zinc-200 p-3 dark:border-zinc-700">' +
              '<div class="flex flex-wrap items-center justify-between gap-2"><label class="label mb-0" for="mk-add">Bulk add keys <span class="font-normal normal-case text-zinc-400">(one per line — duplicates are skipped)</span></label><span class="badge badge-info" data-add-count>0 new</span></div>' +
              '<textarea id="mk-add" data-add-keys class="input mono mt-1.5 text-[11.5px]" rows="2" placeholder="XXXXX-XXXXX-XXXXX-XXXXX&#10;YYYYY-YYYYY-YYYYY-YYYYY" spellcheck="false" autocomplete="off"></textarea>' +
              '<div class="mt-2 flex flex-wrap items-center gap-2">' +
                '<button type="button" class="btn btn-primary btn-sm" data-add-submit disabled><i data-lucide="plus"></i>Add keys</button>' +
                '<button type="button" class="btn btn-secondary btn-sm" data-add-upload><i data-lucide="upload"></i>Upload TXT / CSV</button>' +
                '<input type="file" accept=".txt,.csv,text/plain,text/csv" class="sr-only" data-add-file tabindex="-1">' +
                '<span class="text-[11px] text-zinc-500 dark:text-zinc-400">The first ' + ((c.UNSOLD || 0) + 1) + ' unsold key(s) are delivered in checkout order.</span>' +
              '</div>' +
            '</div>' +
            '<div class="mt-3 flex flex-wrap items-center gap-1.5">' + tabs + '</div>' +
            '<div class="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">' +
              '<form class="flex flex-1 gap-2" data-k-search role="search"><label class="sr-only" for="mk-search">Search keys or order code</label><div class="relative flex-1 sm:max-w-xs"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="mk-search" data-k-search-input class="input pl-8" placeholder="Search key value or order code…" value="' + esc(state.search) + '" autocomplete="off"></div><button type="submit" class="btn btn-secondary">Search</button>' + (state.search ? '<button type="button" class="btn btn-ghost" data-k-search-clear>Clear</button>' : '') + '</form>' +
              '<div class="hidden items-center gap-1.5 rounded-[5px] border border-zinc-200 bg-zinc-50 px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900" data-k-bulk>' +
                '<span class="text-[11px] font-semibold"><span class="mono" data-k-selcount>0</span> selected</span>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-k-bulk-action="hold">Hold</button>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-k-bulk-action="unsold">Mark UNSOLD</button>' +
                '<button type="button" class="btn btn-accent btn-xs" data-k-bulk-action="delete">Delete</button>' +
                '<button type="button" class="btn btn-ghost btn-xs" data-k-bulk-clear>Clear</button>' +
              '</div>' +
            '</div>' +
            (state.error ? '<div class="alert alert-danger mt-3" role="alert"><i data-lucide="alert-circle" class="mt-px h-4 w-4 shrink-0"></i><span>' + esc(state.error) + '</span></div>' : '') +
            '<div class="mt-3 overflow-hidden rounded-[6px] border border-zinc-200 dark:border-zinc-700" data-k-list>' + listHtml() + '</div>' +
            '<div class="mt-3 flex flex-wrap items-center justify-between gap-2" data-k-pager>' + pagerHtml() + '</div>'
          );
        }

        function listHtml() {
          if (state.loading) return '<div class="flex items-center justify-center py-10"><span class="spinner text-[#c81e1e]"></span></div>';
          if (!state.keys.length) {
            return '<div class="px-4 py-10 text-center"><div class="icon-tile mx-auto h-10 w-10"><i data-lucide="key-round" class="h-4 w-4 text-zinc-400"></i></div><p class="mt-2.5 text-xs font-semibold">' + (state.search ? 'No keys match your search' : state.status === 'ALL' ? 'No keys added yet' : 'No ' + state.status.toLowerCase() + ' keys') + '</p><p class="mx-auto mt-1 max-w-xs text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + (state.search ? 'Try a different key fragment or order code.' : 'Paste keys above or upload a TXT/CSV file to add stock.') + '</p></div>';
          }
          return '<div class="max-h-[300px] divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">' + state.keys.map((k) => {
            const checked = state.selected.has(k.id);
            return '<div class="flex flex-wrap items-start gap-2.5 px-3 py-2.5 sm:flex-nowrap sm:items-center">' +
              '<input type="checkbox" class="mt-1 h-4 w-4 shrink-0 accent-[#c81e1e] sm:mt-0" data-k-check="' + k.id + '"' + (checked ? ' checked' : '') + ' aria-label="Select key #' + k.id + '">' +
              '<div class="min-w-0 flex-1 basis-[200px]"><code class="mono block break-all text-[11.5px] leading-relaxed text-zinc-800 dark:text-zinc-100">' + esc(k.value) + '</code>' +
                '<p class="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">' + statusBadge(k.status) + '<span class="mono">#' + k.id + '</span><span>&middot; added ' + esc(AP.fmtDate(k.created_at)) + '</span>' + (k.order_code ? '<span>&middot; order <button type="button" class="mono font-semibold text-[#c81e1e] hover:underline dark:text-rose-300" data-k-order="' + esc(k.order_code) + '">' + esc(k.order_code) + '</button>' : '') + '</p>' +
              '</div>' +
              '<div class="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">' +
                '<button type="button" class="btn btn-secondary btn-xs" data-k-copy="' + k.id + '" aria-label="Copy key #' + k.id + '"><i data-lucide="copy" class="h-3 w-3"></i>Copy</button>' +
                (k.status !== 'SOLD' ? '<button type="button" class="btn btn-secondary btn-xs" data-k-toggle="' + k.id + '" data-k-to="' + (k.status === 'HOLD' ? 'unsold' : 'hold') + '"><i data-lucide="' + (k.status === 'HOLD' ? 'rotate-ccw' : 'pause') + '" class="h-3 w-3"></i>' + (k.status === 'HOLD' ? 'Unsold' : 'Hold') + '</button>' : '') +
                (k.order_code ? '<button type="button" class="btn btn-ghost btn-xs" data-k-order="' + esc(k.order_code) + '"><i data-lucide="external-link" class="h-3 w-3"></i>View Order</button>' : '') +
              '</div>' +
            '</div>';
          }).join('') + '</div>';
        }
        function pagerHtml() {
          const pg = state.pagination;
          if (!pg) return '';
          const total = pg.total, pages = pg.pages || 1, page = pg.page || 1;
          return '<p class="text-[11.5px] text-zinc-500 dark:text-zinc-400"><span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + total + '</span> key' + (total === 1 ? '' : 's') + ' &middot; page ' + page + ' of ' + pages + '</p>' +
            '<div class="flex items-center gap-1"><button type="button" class="btn btn-secondary btn-xs" data-k-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '><i data-lucide="chevron-left" class="h-3 w-3"></i>Prev</button><button type="button" class="btn btn-secondary btn-xs" data-k-page="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + '>Next<i data-lucide="chevron-right" class="h-3 w-3"></i></button></div>';
        }

        function paint() {
          const ta = root.querySelector('[data-add-keys]');
          const taVal = ta ? ta.value : '';
          const hadFocus = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-add-keys') !== null;
          root.innerHTML = template();
          const newTa = root.querySelector('[data-add-keys]');
          if (newTa) { newTa.value = taVal; updateAddState(); if (hadFocus) { try { newTa.focus(); newTa.selectionStart = newTa.selectionEnd = newTa.value.length; } catch (_) {} } }
          AP.icons();
          bind();
        }
        function paintList() {
          const list = root.querySelector('[data-k-list]'); const pager = root.querySelector('[data-k-pager]');
          if (list) list.innerHTML = listHtml();
          if (pager) pager.innerHTML = pagerHtml();
          const bulk = root.querySelector('[data-k-bulk]');
          if (bulk) { const n = state.selected.size; bulk.classList.toggle('hidden', n === 0); bulk.classList.toggle('flex', n > 0); const c = bulk.querySelector('[data-k-selcount]'); if (c) c.textContent = String(n); }
          // refresh tab counts
          root.querySelectorAll('[data-k-status]').forEach((b) => { const key = b.getAttribute('data-k-status'); const span = b.querySelector('span'); if (span) span.textContent = String(state.counts[key] || 0); });
          AP.icons();
          bindList();
        }
        function uniqueCount(text) { return new Set(String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)).size; }
        function updateAddState() {
          const ta = root.querySelector('[data-add-keys]');
          const btn = root.querySelector('[data-add-submit]');
          const cnt = root.querySelector('[data-add-count]');
          const n = ta ? uniqueCount(ta.value) : 0;
          if (cnt) { cnt.textContent = n + ' new'; cnt.className = 'badge ' + (n ? 'badge-success' : 'badge-info'); }
          if (btn) btn.disabled = n === 0 || state.busy;
        }
        async function loadList(resetPage) {
          const seq = ++state.listSeq;
          state.loading = true; state.error = '';
          if (resetPage) state.page = 1;
          const list = root.querySelector('[data-k-list]'); if (list) list.innerHTML = '<div class="flex items-center justify-center py-10"><span class="spinner text-[#c81e1e]"></span></div>';
          try {
            const qs = new URLSearchParams({ status: state.status, page: String(state.page), limit: '20' });
            if (state.search) qs.set('search', state.search);
            const r = await AP.api('/admin/products/' + state.productId + '/keys?' + qs.toString());
            if (seq !== state.listSeq) return;
            state.product = r.product; state.keys = r.keys || []; state.counts = r.counts || state.counts; state.pagination = r.pagination;
            if (state.pagination && state.pagination.page > state.pagination.pages) { state.page = state.pagination.pages; return loadList(); }
            // drop selections no longer visible
            const visible = new Set(state.keys.map((k) => k.id));
            state.selected.forEach((id) => { if (!visible.has(id)) state.selected.delete(id); });
          } catch (e) { if (seq !== state.listSeq) return; state.error = e.message || 'Could not load keys.'; state.keys = []; }
          state.loading = false;
          paintList();
        }
        async function addKeys(text) {
          if (state.busy) return;
          const newCount = uniqueCount(text);
          if (!newCount) { AP.toast('Paste at least one key (one per line).', 'error'); return; }
          state.busy = true; state.error = '';
          const btns = root.querySelectorAll('[data-add-submit], [data-add-upload]'); btns.forEach((b) => { b.disabled = true; });
          const submitBtn = root.querySelector('[data-add-submit]'); const old = submitBtn ? submitBtn.innerHTML : '';
          if (submitBtn) submitBtn.innerHTML = '<span class="spinner"></span>Adding…';
          try {
            const r = await AP.api('/admin/products/' + state.productId + '/keys', { method: 'POST', body: { text: text } });
            state.dirty = true; state.busy = false;
            state.counts = r.counts || state.counts;
            const ta = root.querySelector('[data-add-keys]'); if (ta) ta.value = '';
            if (state.status !== 'ALL' && state.status !== 'UNSOLD') state.status = 'ALL';
            AP.toast(r.message || ('Added ' + (r.added || 0) + ' key(s).'));
            state.loading = true; paint();
            await loadList(true);
          } catch (e) {
            state.busy = false; state.error = e.message || 'Could not add keys.'; paint();
          }
        }
        function paintTabsOnly() {
          const tabsWrap = root.querySelector('[data-k-status]');
          if (!tabsWrap) return;
          const parent = tabsWrap.parentElement;
          const c = state.counts || {};
          parent.querySelectorAll('[data-k-status]').forEach((b) => { const key = b.getAttribute('data-k-status'); const span = b.querySelector('span'); if (span) span.textContent = String(c[key] || 0); });
        }
        async function toggleSelect(id, on) { if (on) state.selected.add(id); else state.selected.delete(id); const bulk = root.querySelector('[data-k-bulk]'); if (bulk) { const n = state.selected.size; bulk.classList.toggle('hidden', n === 0); bulk.classList.toggle('flex', n > 0); const c = bulk.querySelector('[data-k-selcount]'); if (c) c.textContent = String(n); } }

        function bindList() {
          root.querySelectorAll('[data-k-check]').forEach((cb) => cb.addEventListener('change', () => toggleSelect(Number(cb.getAttribute('data-k-check')), cb.checked)));
          root.querySelectorAll('[data-k-copy]').forEach((b) => b.addEventListener('click', () => { const k = state.keys.find((x) => x.id === Number(b.getAttribute('data-k-copy'))); if (k) AP.copy(k.value, 'Key copied'); }));
          root.querySelectorAll('[data-k-order]').forEach((b) => b.addEventListener('click', () => { state.dirty = false; entry.close(); AP.navigate('/admin/orders?search=' + encodeURIComponent(b.getAttribute('data-k-order'))); }));
          root.querySelectorAll('[data-k-toggle]').forEach((b) => b.addEventListener('click', async () => {
            const id = Number(b.getAttribute('data-k-toggle')), to = b.getAttribute('data-k-to');
            b.disabled = true;
            try { const r = await AP.api('/admin/keys/bulk', { method: 'POST', body: { ids: [id], action: to } }); state.dirty = true; AP.toast(r.message || 'Key updated.'); await loadList(); }
            catch (e) { AP.toast(e.message, 'error'); b.disabled = false; }
          }));
          root.querySelectorAll('[data-k-page]').forEach((b) => b.addEventListener('click', () => { const pg = Number(b.getAttribute('data-k-page')); if (!Number.isFinite(pg) || pg < 1) return; state.page = pg; state.selected.clear(); loadList(); }));
        }

        function bind() {
          const ta = root.querySelector('[data-add-keys]');
          const file = root.querySelector('[data-add-file]');
          if (ta) ta.addEventListener('input', updateAddState);
          const addBtn = root.querySelector('[data-add-submit]');
          if (addBtn) addBtn.addEventListener('click', () => addKeys(ta ? ta.value : ''));
          const upBtn = root.querySelector('[data-add-upload]');
          if (upBtn) upBtn.addEventListener('click', () => file && file.click());
          if (file) file.addEventListener('change', async () => {
            const f = file.files && file.files[0]; if (!f) return;
            upBtn.disabled = true; const old = upBtn.innerHTML; upBtn.innerHTML = '<span class="spinner"></span>Reading';
            try {
              const r = await AP.admin.uploadFile(f, 'keys');
              const existing = ta ? ta.value.trim() : '';
              const set = new Set((existing ? existing.split(/\r?\n/) : []).map((s) => s.trim()).filter(Boolean));
              (r.keys || []).forEach((k) => set.add(k));
              if (ta) ta.value = Array.from(set).join('\n');
              updateAddState();
              AP.toast('Loaded ' + (r.count || 0) + ' key(s) from ' + f.name + (r.skipped ? ' — ' + r.skipped + ' skipped' : '') + '.');
            } catch (e) { state.error = e.message || 'Upload failed.'; paint(); }
            upBtn.disabled = false; upBtn.innerHTML = old; AP.icons(); file.value = '';
          });
          root.querySelectorAll('[data-k-status]').forEach((b) => b.addEventListener('click', () => {
            const next = b.getAttribute('data-k-status'); if (next === state.status) return;
            state.status = next; state.selected.clear(); paint(); loadList(true);
          }));
          const sf = root.querySelector('[data-k-search]');
          if (sf) sf.addEventListener('submit', (e) => { e.preventDefault(); state.search = root.querySelector('[data-k-search-input]').value.trim(); state.selected.clear(); paint(); loadList(true); });
          const sc = root.querySelector('[data-k-search-clear]');
          if (sc) sc.addEventListener('click', () => { state.search = ''; state.selected.clear(); paint(); loadList(true); });
          root.querySelectorAll('[data-k-bulk-action]').forEach((b) => b.addEventListener('click', async () => {
            const ids = selectedIds(); if (!ids.length) return;
            const action = b.getAttribute('data-k-bulk-action');
            if (action === 'delete') { const ok = await AP.confirm({ title: 'Delete selected keys?', message: 'Unsold and on-hold keys will be permanently deleted. Sold keys are always skipped.', confirmText: 'Delete keys', danger: true }); if (!ok) return; }
            b.disabled = true;
            try { const r = await AP.api('/admin/keys/bulk', { method: 'POST', body: { ids: ids, action: action } }); state.dirty = true; state.selected.clear(); AP.toast(r.message || 'Keys updated.'); await loadList(); root.querySelectorAll('[data-k-bulk-action]').forEach((x) => { x.disabled = false; }); }
            catch (e) { AP.toast(e.message, 'error'); b.disabled = false; }
          }));
          const bc = root.querySelector('[data-k-bulk-clear]');
          if (bc) bc.addEventListener('click', () => { state.selected.clear(); paintList(); });
          bindList();
        }

        // initial load + product info
        (async function init() {
          try {
            const r = await AP.api('/admin/products/' + state.productId + '/keys?status=ALL&page=1&limit=20');
            state.product = r.product; state.keys = r.keys || []; state.counts = r.counts; state.pagination = r.pagination; state.loading = false;
            paint();
          } catch (e) { state.loading = false; state.error = e.message || 'Could not load keys.'; paint(); }
        })();
      }
    });
    return entry;
  };

  // ======================= CATEGORIES VIEW =======================
  async function categoriesView() {
    const r = await AP.api('/admin/categories');
    const cats = r.categories || [];
    const totalSubs = cats.reduce((n, c) => n + c.subcategories.length, 0);
    const totalProducts = cats.reduce((n, c) => n + c.product_count, 0);

    const cards = cats.length
      ? cats.map((c) => {
          const subs = c.subcategories.length
            ? '<ul class="mt-2 divide-y divide-zinc-100 rounded-[5px] border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-700">' + c.subcategories.map((s) => '<li class="flex flex-wrap items-center gap-2 px-2.5 py-2"><span class="min-w-0 flex-1 truncate text-xs font-medium">' + esc(s.name) + '</span><span class="mono text-[10.5px] text-zinc-500 dark:text-zinc-400">' + s.product_count + ' product' + (s.product_count === 1 ? '' : 's') + '</span><div class="flex shrink-0 items-center gap-1"><button type="button" class="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800" data-sub-rename="' + s.id + '" data-name="' + esc(s.name) + '" title="Rename subcategory" aria-label="Rename subcategory ' + esc(s.name) + '"><i data-lucide="pencil" class="h-3.5 w-3.5"></i></button><button type="button" class="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-rose-200 bg-rose-50 text-[#c81e1e] hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300" data-sub-delete="' + s.id + '" data-name="' + esc(s.name) + '" title="Delete subcategory" aria-label="Delete subcategory ' + esc(s.name) + '"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button></div></li>').join('') + '</ul>'
            : '<p class="mt-2 rounded-[5px] border border-dashed border-zinc-200 px-3 py-3 text-center text-[11px] text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">No subcategories yet. Add one below or use bulk add.</p>';
          return '<section class="card p-4">' +
            '<div class="flex items-start gap-3">' +
              '<span class="icon-tile"><i data-lucide="folder" class="h-4 w-4 text-[#c81e1e]"></i></span>' +
              '<div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-1.5"><h2 class="truncate text-sm font-semibold">' + esc(c.name) + '</h2><span class="badge badge-info">' + c.product_count + ' product' + (c.product_count === 1 ? '' : 's') + '</span><span class="badge">' + c.subcategories.length + ' sub</span></div><p class="mono mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">/category/' + esc(c.slug) + '</p></div>' +
              '<div class="flex shrink-0 items-center gap-1"><button type="button" class="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800" data-cat-rename="' + c.id + '" data-name="' + esc(c.name) + '" title="Rename category" aria-label="Rename category ' + esc(c.name) + '"><i data-lucide="pencil" class="h-3.5 w-3.5"></i></button><button type="button" class="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-rose-200 bg-rose-50 text-[#c81e1e] hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300" data-cat-delete="' + c.id + '" data-name="' + esc(c.name) + '" title="Delete category" aria-label="Delete category ' + esc(c.name) + '"><i data-lucide="trash-2" class="h-3.5 w-3.5"></i></button></div>' +
            '</div>' +
            '<div class="mt-3"><p class="label">Subcategories</p>' + subs +
              '<form class="mt-2 flex gap-1.5" data-add-sub="' + c.id + '" novalidate><label class="sr-only" for="sub-' + c.id + '">New subcategory in ' + esc(c.name) + '</label><input id="sub-' + c.id + '" name="name" class="input" maxlength="80" placeholder="New subcategory name…" autocomplete="off"><button type="submit" class="btn btn-secondary shrink-0"><i data-lucide="plus"></i>Add</button></form>' +
            '</div>' +
          '</section>';
        }).join('')
      : '<div class="card xl:col-span-2">' + AP.admin.empty('No categories yet', 'Add your first category above or use bulk add with lines like "Software > Operating Systems".', 'folder-tree') + '</div>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Categories', '<span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + cats.length + '</span> categories &middot; <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + totalSubs + '</span> subcategories &middot; <span class="mono font-semibold text-zinc-700 dark:text-zinc-200">' + totalProducts + '</span> products. Categories power the storefront filter chips and product URLs.', '<a href="/admin/products" data-link class="btn btn-secondary"><i data-lucide="package"></i>Products</a>') +
        '<div class="grid grid-cols-1 gap-4 xl:grid-cols-12">' +
          '<section class="card p-4 xl:col-span-5">' +
            '<h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="plus" class="h-4 w-4 text-[#c81e1e]"></i>Add category</h2>' +
            '<form class="mt-3 flex flex-col gap-2 sm:flex-row" data-add-cat novalidate><div class="flex-1"><label class="sr-only" for="new-cat">Category name</label><input id="new-cat" name="name" class="input" maxlength="80" placeholder="e.g. Streaming Accounts" autocomplete="off"></div><button type="submit" class="btn btn-primary shrink-0"><i data-lucide="plus"></i>Add category</button></form>' +
            '<p class="field-hint">Renaming a category updates its slug and every product URL under it.</p>' +
          '</section>' +
          '<section class="card p-4 xl:col-span-7">' +
            '<h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="list-plus" class="h-4 w-4 text-[#c81e1e]"></i>Bulk add <span class="badge">Category &gt; Subcategory</span></h2>' +
            '<form class="mt-3" data-bulk-cats novalidate><label class="sr-only" for="bulk-cats">Bulk category lines</label><textarea id="bulk-cats" name="text" class="input mono text-[11.5px]" rows="4" placeholder="Software &gt; Operating Systems&#10;Software &gt; Design Tools&#10;Security &gt; VPN &amp; Privacy&#10;Streaming" spellcheck="false"></textarea>' +
            '<div class="mt-2 flex flex-wrap items-center justify-between gap-2"><p class="text-[11px] text-zinc-500 dark:text-zinc-400">One per line. A line without <span class="mono">&gt;</span> creates only a category. Existing ones are skipped.</p><button type="submit" class="btn btn-primary shrink-0"><i data-lucide="list-plus"></i>Add bulk lines</button></div></form>' +
          '</section>' +
        '</div>' +
        '<div class="grid grid-cols-1 gap-4 xl:grid-cols-2" data-cat-grid>' + cards + '</div>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'categories', title: 'Categories', docTitle: 'Categories — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const addCat = main.querySelector('[data-add-cat]');
        addCat.addEventListener('submit', async (e) => {
          e.preventDefault();
          const inp = addCat.querySelector('input'); const name = inp.value.trim();
          if (name.length < 2) { AP.toast('Category name must be at least 2 characters.', 'error'); inp.focus(); return; }
          const btn = addCat.querySelector('button[type="submit"]'); btn.disabled = true;
          try { const r = await AP.api('/admin/categories', { method: 'POST', body: { name: name } }); AP.toast(r.message || 'Category added.'); await AP.admin.reload(); }
          catch (err) { AP.toast(err.message, 'error'); btn.disabled = false; }
        });
        const bulk = main.querySelector('[data-bulk-cats]');
        bulk.addEventListener('submit', async (e) => {
          e.preventDefault();
          const ta = bulk.querySelector('textarea'); const text = ta.value.trim();
          if (!text) { AP.toast('Enter at least one line like "Category > Subcategory".', 'error'); ta.focus(); return; }
          const btn = bulk.querySelector('button[type="submit"]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Adding';
          try { const r = await AP.api('/admin/categories/bulk', { method: 'POST', body: { text: text } }); AP.toast(r.message || 'Bulk categories added.'); await AP.admin.reload(); }
          catch (err) { AP.toast(err.message, 'error'); btn.disabled = false; btn.innerHTML = '<i data-lucide="list-plus"></i>Add bulk lines'; AP.icons(); }
        });
        main.querySelectorAll('[data-add-sub]').forEach((form) => form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const catId = form.getAttribute('data-add-sub'); const inp = form.querySelector('input'); const name = inp.value.trim();
          if (name.length < 2) { AP.toast('Subcategory name must be at least 2 characters.', 'error'); inp.focus(); return; }
          const btn = form.querySelector('button[type="submit"]'); btn.disabled = true;
          try { const r = await AP.api('/admin/categories/' + catId + '/subcategories', { method: 'POST', body: { name: name } }); AP.toast(r.message || 'Subcategory added.'); await AP.admin.reload(); }
          catch (err) { AP.toast(err.message, 'error'); btn.disabled = false; }
        }));
        main.querySelectorAll('[data-cat-rename]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-cat-rename');
          const v = await textPrompt({ title: 'Rename category', label: 'Category name', value: b.getAttribute('data-name'), confirmText: 'Rename' });
          if (v === null || v === b.getAttribute('data-name')) return;
          try { const r = await AP.api('/admin/categories/' + id, { method: 'PUT', body: { name: v } }); AP.toast(r.message || 'Category renamed.'); await AP.admin.reload(); }
          catch (err) { AP.toast(err.message, 'error'); }
        }));
        main.querySelectorAll('[data-cat-delete]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-cat-delete'), name = b.getAttribute('data-name');
          const ok = await AP.confirm({ title: 'Delete category "' + name + '"?', message: 'This also deletes its subcategories. Categories that still have products cannot be deleted.', confirmText: 'Delete category', danger: true });
          if (!ok) return;
          try { const r = await AP.api('/admin/categories/' + id, { method: 'DELETE' }); AP.toast(r.message || 'Category deleted.'); await AP.admin.reload(); }
          catch (err) { AP.toast(err.message, 'error'); }
        }));
        main.querySelectorAll('[data-sub-rename]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-sub-rename');
          const v = await textPrompt({ title: 'Rename subcategory', label: 'Subcategory name', value: b.getAttribute('data-name'), confirmText: 'Rename' });
          if (v === null || v === b.getAttribute('data-name')) return;
          try { const r = await AP.api('/admin/subcategories/' + id, { method: 'PUT', body: { name: v } }); AP.toast(r.message || 'Subcategory renamed.'); await AP.admin.reload(); }
          catch (err) { AP.toast(err.message, 'error'); }
        }));
        main.querySelectorAll('[data-sub-delete]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-sub-delete'), name = b.getAttribute('data-name');
          const ok = await AP.confirm({ title: 'Delete subcategory "' + name + '"?', message: 'Products assigned to this subcategory must be moved first.', confirmText: 'Delete subcategory', danger: true });
          if (!ok) return;
          try { const r = await AP.api('/admin/subcategories/' + id, { method: 'DELETE' }); AP.toast(r.message || 'Subcategory deleted.'); await AP.admin.reload(); }
          catch (err) { AP.toast(err.message, 'error'); }
        }));
      }
    };
  }

  AP.addRoute('/admin/categories', categoriesView);
})();

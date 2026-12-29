/* AccsPoint admin pages: Pages Manager for static storefront pages (normal text or HTML/CSS/JS). */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  const MODE_TEXT = 'inline-flex h-7 items-center rounded-[4px] px-2.5 text-[11.5px] font-semibold transition-colors ';
  const TAB_ON = 'border-rose-200/70 bg-rose-50 font-semibold text-[#c81e1e] dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300';
  const TAB_OFF = 'border-transparent text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100';

  function previewDoc(p) {
    const title = esc(p.title || 'Page');
    const banner = p.image_url
      ? '<img src="' + esc(p.image_url) + '" alt="" style="width:100%;max-height:170px;object-fit:cover;border-radius:6px;margin-bottom:14px;border:1px solid #e4e4e7">'
      : '';
    const body = p.is_html
      ? String(p.content || '')
      : '<div style="white-space:pre-line;line-height:1.7;color:#3f3f46;font-size:13.5px">' + esc(p.content || '') + '</div>';
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank">' +
      '<style>body{margin:0;padding:16px;font-family:Inter,system-ui,sans-serif;background:#fff;color:#18181b;font-size:13.5px;line-height:1.7}' +
      'h1{font-size:19px;font-weight:700;margin:0 0 12px;letter-spacing:-0.01em}h2{font-size:15px;font-weight:700;margin:14px 0 6px}h3{font-size:13.5px;font-weight:700;margin:12px 0 4px}' +
      'p{margin:0 0 10px}img{max-width:100%;height:auto}*{max-width:100%}a{color:#c81e1e}.crumb{font-size:10.5px;color:#a1a1aa;margin-bottom:12px;font-family:"JetBrains Mono",monospace}</style>' +
      '</head><body><div class="crumb">Store / ' + title + '</div>' + banner + '<h1>' + title + '</h1>' + body + '</body></html>';
  }

  function pagesView(ctx) {
    return {
      layout: 'admin', adminSection: 'pages', title: 'Pages', docTitle: 'Pages — AccsPoint Admin',
      html:
        '<div class="space-y-4" data-pages-manager>' +
          '<div id="pg-loading" class="card p-8 text-center"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>' +
        '</div>',
      mount(main) {
        const root = main.querySelector('[data-pages-manager]');
        const state = { list: [], systemSlugs: [], active: '', draft: null, dirty: false, preview: true, pending: null, saving: false, initial: '' };

        function current() { return state.draft || {}; }
        function findBySlug(slug) { return state.list.find((p) => p.slug === slug) || null; }
        function snapshot(p) { return [p.title, p.content, p.is_html ? 1 : 0, p.image_url || '', p.status].join('\u0001'); }
        function isDirty() { return !!state.draft && snapshot(state.draft) !== state.initial; }

        function paintPreview() {
          const frame = root.querySelector('[data-pg-preview]');
          if (!frame) return;
          frame.srcdoc = previewDoc(current());
          const pill = root.querySelector('[data-pg-preview-mode]');
          if (pill) pill.textContent = current().is_html ? 'sandboxed html' : 'normal text';
        }
        function paintDirty() {
          state.dirty = isDirty();
          const bar = root.querySelector('[data-pg-unsaved]');
          const msg = root.querySelector('[data-pg-unsaved-msg]');
          if (bar) bar.classList.toggle('hidden', !state.dirty);
          if (msg) msg.textContent = state.pending
            ? 'Unsaved changes on this page. Switch pages and lose them?'
            : 'Unsaved changes on this page.';
          const saveBtns = root.querySelectorAll('[data-pg-save]');
          saveBtns.forEach((b) => { b.classList.toggle('ring-2', state.dirty); });
        }
        function collect() {
          const d = state.draft;
          d.title = root.querySelector('[data-pg-title]').value;
          d.content = root.querySelector('[data-pg-content]').value;
          d.image_url = root.querySelector('[data-pg-image]').value.trim();
          d.status = root.querySelector('[data-pg-status]').value;
          const head = root.querySelector('[data-pg-editor-title]');
          if (head) head.textContent = d.title || 'Untitled page';
        }
        function paintTabs() {
          const host = root.querySelector('[data-pg-tabs]');
          if (!host) return;
          host.innerHTML = state.list.map((p) => {
            const on = p.slug === state.active;
            return '<button type="button" data-pg-tab="' + esc(p.slug) + '" class="inline-flex h-8 items-center gap-1.5 rounded-[4px] border px-2.5 text-[11.5px] font-semibold transition-colors ' + (on ? TAB_ON : TAB_OFF) + '"' + (on ? ' aria-current="page"' : '') + '>' +
              '<i data-lucide="' + (p.is_system ? 'file-text' : 'layout-template') + '" class="h-3.5 w-3.5"></i>' + esc(p.title || p.slug) +
              (p.status === 'DRAFT' ? '<span class="ml-0.5 rounded-[3px] bg-amber-100 px-1 text-[9.5px] font-bold uppercase text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">Draft</span>' : '') +
              '</button>';
          }).join('');
        }
        function paintMode() {
          const d = current();
          const html = !!d.is_html;
          const btnText = root.querySelector('[data-pg-mode="text"]');
          const btnHtml = root.querySelector('[data-pg-mode="html"]');
          const badge = root.querySelector('[data-pg-mode-badge]');
          const label = root.querySelector('[data-pg-content-label]');
          const help = root.querySelector('[data-pg-help]');
          const ta = root.querySelector('[data-pg-content]');
          if (!btnText || !ta) return;
          btnText.className = MODE_TEXT + (html ? 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white' : 'bg-[#c81e1e] text-white');
          btnHtml.className = MODE_TEXT + (html ? 'bg-[#c81e1e] text-white' : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white');
          if (badge) {
            badge.textContent = html ? 'HTML / CSS / JS' : 'Normal Text';
            badge.className = html
              ? 'badge badge-warn'
              : 'badge';
          }
          if (label) label.textContent = html ? 'Page content (raw HTML / CSS / JS)' : 'Page content (normal text)';
          if (help) help.textContent = html
            ? 'Raw markup. It renders inside a sandboxed iframe on the storefront, so <style> and <script> work but cannot reach this page.'
            : 'Plain text. Blank lines make paragraphs and single line breaks are kept.';
          ta.className = 'input !h-auto py-2.5 leading-relaxed ' + (html ? 'mono text-[12px]' : 'text-[12.5px]');
          const check = root.querySelector('[data-pg-html-check]');
          if (check) check.checked = html;
        }
        function syncForm() {
          const d = current();
          root.querySelector('[data-pg-editor-title]').textContent = d.title || 'Untitled page';
          const path = 'accspoint.com' + (d.is_system ? '/' + d.slug : '/page/' + d.slug);
          root.querySelector('[data-pg-editor-path]').textContent = path;
          root.querySelector('[data-pg-editor-path]').setAttribute('href', d.is_system ? '/' + d.slug : '/page/' + d.slug);
          root.querySelector('[data-pg-title]').value = d.title || '';
          root.querySelector('[data-pg-slug]').value = '/' + d.slug;
          root.querySelector('[data-pg-image]').value = d.image_url || '';
          root.querySelector('[data-pg-status]').value = d.status || 'PUBLISHED';
          root.querySelector('[data-pg-content]').value = d.content || '';
          root.querySelector('[data-pg-updated]').textContent = d.updated_at ? 'Last updated ' + AP.fmtDate(d.updated_at, { time: true }) : 'Not saved yet';
          paintMode();
          paintPreview();
          paintChars();
          paintDirty();
          AP.icons();
        }
        function paintChars() {
          const ta = root.querySelector('[data-pg-content]');
          const el = root.querySelector('[data-pg-chars]');
          if (ta && el) el.textContent = (ta.value || '').length + ' chars';
        }
        function openPage(slug, options) {
          const p = findBySlug(slug);
          if (!p) return;
          state.active = slug;
          state.draft = JSON.parse(JSON.stringify(p));
          state.initial = snapshot(state.draft);
          state.dirty = false;
          state.pending = null;
          paintTabs();
          syncForm();
          if (!options || options.scroll !== false) {
            const card = root.querySelector('[data-pg-editor-card]');
            if (card && window.scrollY > 220) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
        function requestSwitch(slug) {
          if (slug === state.active) return;
          if (isDirty()) { state.pending = 'page:' + slug; paintDirty(); return; }
          openPage(slug);
        }
        function showError(msg) {
          const el = root.querySelector('[data-pg-error]');
          if (!el) return;
          if (!msg) { el.classList.add('hidden'); el.textContent = ''; return; }
          el.textContent = msg;
          el.classList.remove('hidden');
          el.scrollIntoView({ block: 'nearest' });
        }

        async function load(keepSlug) {
          const r = await AP.api('/admin/pages');
          state.list = r.pages || [];
          state.systemSlugs = r.system_slugs || [];
          let slug = keepSlug && findBySlug(keepSlug) ? keepSlug : (state.active && findBySlug(state.active) ? state.active : '');
          if (!slug) slug = state.list.length ? state.list[0].slug : '';
          if (!state.list.length) {
            root.innerHTML = '<div class="card">' + AP.admin.empty('No pages yet', 'Create your first page to fill the storefront.', 'layout-template') + '</div>';
            return;
          }
          paintShell();
          openPage(slug, { scroll: false });
        }

        function paintShell() {
          root.innerHTML =
            AP.admin.head('Pages Manager', 'Edit the About, Contact, Terms and Privacy pages, or add a custom page. Save a page as a draft to keep it off the storefront.',
              '<button type="button" class="btn btn-secondary" data-pg-new><i data-lucide="plus"></i>Add custom page</button>' +
              '<a href="/about" target="_blank" rel="noopener" class="btn btn-secondary"><i data-lucide="external-link"></i>Open storefront</a>') +
            '<div class="hidden flex-col gap-2 rounded-[4px] border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200" data-pg-unsaved role="status">' +
              '<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">' +
                '<span class="flex items-center gap-2"><i data-lucide="alert-triangle" class="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"></i><span data-pg-unsaved-msg>Unsaved changes on this page.</span></span>' +
                '<div class="flex items-center gap-1.5"><button type="button" class="btn btn-secondary btn-xs" data-pg-discard>Discard</button><button type="button" class="btn btn-accent btn-xs" data-pg-save>Save now</button></div>' +
              '</div>' +
            '</div>' +
            '<div class="card flex flex-wrap items-center gap-1.5 p-2" data-pg-tabs role="tablist" aria-label="Storefront pages"></div>' +
            '<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">' +
              '<section class="card overflow-hidden lg:col-span-7" data-pg-editor-card>' +
                '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">' +
                  '<div class="min-w-0"><h2 class="truncate text-[13.5px] font-semibold" data-pg-editor-title>Page</h2><a href="/" target="_blank" rel="noopener" class="mono text-[11px] text-zinc-400 hover:text-[#c81e1e] dark:text-zinc-500" data-pg-editor-path>/</a></div>' +
                  '<div class="flex items-center gap-2"><span class="badge" data-pg-mode-badge>Normal Text</span>' +
                    '<select class="input !h-8 !w-[104px] text-[11.5px]" data-pg-status aria-label="Page status"><option value="PUBLISHED">Published</option><option value="DRAFT">Draft</option></select>' +
                  '</div>' +
                '</div>' +
                '<div class="space-y-4 p-4">' +
                  '<div class="grid grid-cols-1 gap-3 sm:grid-cols-12">' +
                    '<div class="sm:col-span-7"><label class="label" for="pg-title">Page title / heading</label><input id="pg-title" class="input" data-pg-title maxlength="120"></div>' +
                    '<div class="sm:col-span-5"><label class="label" for="pg-slug">URL slug</label><input id="pg-slug" class="input mono bg-zinc-50 text-zinc-500 dark:bg-zinc-950" data-pg-slug readonly></div>' +
                  '</div>' +
                  '<div class="grid grid-cols-1 gap-3 sm:grid-cols-12">' +
                    '<div class="sm:col-span-8"><label class="label" for="pg-image">Banner image URL (optional)</label><input id="pg-image" type="url" class="input mono text-[12px]" data-pg-image placeholder="https://… or /uploads/…"></div>' +
                    '<div class="flex items-end sm:col-span-4"><button type="button" class="btn btn-secondary w-full" data-pg-upload><i data-lucide="upload"></i>Upload image</button><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" data-pg-file></div>' +
                  '</div>' +
                  '<div class="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-950">' +
                    '<div class="flex flex-wrap items-center gap-2"><span class="text-[11.5px] font-semibold text-zinc-700 dark:text-zinc-200">Editor mode</span>' +
                      '<div class="inline-flex overflow-hidden rounded-[4px] border border-zinc-300 p-0.5 dark:border-zinc-700"><button type="button" data-pg-mode="text">Normal Text</button><button type="button" data-pg-mode="html">HTML / CSS / JS</button></div>' +
                    '</div>' +
                    '<label class="flex items-center gap-1.5 text-[11.5px] text-zinc-600 dark:text-zinc-300"><input type="checkbox" data-pg-html-check>HTML / CSS / JS mode</label>' +
                  '</div>' +
                  '<div><div class="mb-1 flex items-center justify-between gap-2"><label class="label !mb-0" for="pg-content" data-pg-content-label>Page content</label><span class="mono text-[10.5px] text-zinc-400" data-pg-chars>0 chars</span></div>' +
                    '<textarea id="pg-content" rows="12" class="input !h-auto py-2.5 leading-relaxed" data-pg-content maxlength="50000"></textarea>' +
                    '<p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400" data-pg-help></p></div>' +
                  '<div class="hidden rounded-[4px] border border-rose-200 bg-rose-50 p-2.5 text-[12px] font-medium text-[#c81e1e] dark:border-red-900 dark:bg-red-950/30 dark:text-rose-300" data-pg-error role="alert"></div>' +
                  '<div class="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">' +
                    '<span class="text-[11px] text-zinc-500 dark:text-zinc-400" data-pg-updated></span>' +
                    '<div class="flex flex-wrap items-center gap-2">' +
                      '<button type="button" class="btn btn-secondary btn-sm" data-pg-reset><i data-lucide="rotate-ccw"></i>Reset to default</button>' +
                      '<button type="button" class="btn btn-secondary btn-sm" data-pg-toggle-preview><i data-lucide="eye"></i><span data-pg-preview-label>Live preview</span></button>' +
                      '<button type="button" class="btn btn-accent btn-sm" data-pg-save><i data-lucide="save"></i>Save changes</button>' +
                    '</div>' +
                  '</div>' +
                '</div>' +
              '</section>' +
              '<aside class="lg:col-span-5" data-pg-preview-col>' +
                '<div class="card overflow-hidden">' +
                  '<div class="flex items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">' +
                    '<div class="flex items-center gap-2"><span class="h-2 w-2 rounded-full bg-emerald-500"></span><h3 class="text-[12.5px] font-semibold">Storefront preview</h3></div>' +
                    '<span class="mono rounded-[3px] border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300" data-pg-preview-mode>sandboxed</span>' +
                  '</div>' +
                  '<div class="p-3"><iframe sandbox="allow-scripts" class="preview-frame block h-[460px] w-full rounded-[4px] border border-zinc-200 bg-white dark:border-zinc-700" title="Page preview" data-pg-preview></iframe></div>' +
                '</div>' +
              '</aside>' +
            '</div>';
          paintTabs();
          AP.icons();
          bind();
        }

        function setMode(html) {
          state.draft.is_html = !!html;
          paintMode();
          paintPreview();
          paintDirty();
        }

        async function save(options) {
          if (state.saving) return;
          collect();
          const d = state.draft;
          if (!d.title || d.title.trim().length < 2) { showError('Page title must be at least 2 characters.'); return; }
          showError('');
          state.saving = true;
          const btn = root.querySelector('[data-pg-save]');
          const old = btn ? btn.innerHTML : '';
          if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Saving'; }
          try {
            const res = await AP.api('/admin/pages/' + encodeURIComponent(d.slug), { method: 'PUT', body: { title: d.title.trim(), content: d.content, is_html: !!d.is_html, image_url: d.image_url || '', status: d.status } });
            const saved = res.page;
            const i = state.list.findIndex((p) => p.slug === saved.slug);
            if (i !== -1) state.list[i] = saved;
            state.draft = JSON.parse(JSON.stringify(saved));
            state.initial = snapshot(state.draft);
            state.pending = null;
            syncForm();
            paintTabs();
            AP.toast(res.message || 'Page saved.');
            if (!options || options.quiet !== true) showError('');
            if (typeof AP.refreshAdminSummary === 'function') AP.refreshAdminSummary();
          } catch (err) {
            showError(err.message || 'Could not save the page.');
          }
          state.saving = false;
          if (btn) { btn.disabled = false; btn.innerHTML = old; AP.icons(); }
        }

        async function doSwitch(target) {
          state.pending = null;
          paintDirty();
          if (target.indexOf('page:') === 0) { openPage(target.slice(5)); return; }
          AP.navigate(target.slice(5));
        }

        function newPageModal() {
          const body = '<form class="space-y-3" data-pg-new-form novalidate>' +
            '<div><label class="label" for="pg-new-title">Page title</label><input id="pg-new-title" name="title" class="input" placeholder="Refund Policy" maxlength="120" autofocus></div>' +
            '<div><label class="label" for="pg-new-slug">URL slug</label><input id="pg-new-slug" name="slug" class="input mono" placeholder="refund-policy" maxlength="60"><p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">Public URL: /page/&lt;slug&gt;. Lowercase letters, numbers and dashes.</p></div>' +
            '<div class="hidden rounded-[4px] border border-rose-200 bg-rose-50 p-2.5 text-[12px] font-medium text-[#c81e1e] dark:border-red-900 dark:bg-red-950/30 dark:text-rose-300" data-form-error role="alert"></div>' +
            '</form>';
          AP.modal({
            title: 'Add custom page',
            size: 'max-w-md',
            body,
            footer: '<button type="button" class="btn btn-secondary" data-pg-new-cancel>Cancel</button><button type="button" class="btn btn-primary" data-pg-new-create><i data-lucide="plus"></i>Create page</button>',
            onMount: ({ body: bodyEl, footer, close }) => {
              const form = bodyEl.querySelector('[data-pg-new-form]');
              const titleEl = form.querySelector('[name="title"]');
              const slugEl = form.querySelector('[name="slug"]');
              let slugTouched = false;
              titleEl.value = '';
              slugEl.addEventListener('input', () => { slugTouched = !!slugEl.value.trim(); });
              titleEl.addEventListener('input', () => {
                if (slugTouched) return;
                slugEl.value = titleEl.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
              });
              footer.querySelector('[data-pg-new-cancel]').addEventListener('click', () => close());
              const create = async () => {
                AP.admin.formError(form, '');
                const btn = footer.querySelector('[data-pg-new-create]');
                const old = btn.innerHTML;
                btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Creating';
                try {
                  const res = await AP.api('/admin/pages', { method: 'POST', body: { title: titleEl.value.trim(), slug: slugEl.value.trim() } });
                  close();
                  state.list.push(res.page);
                  paintShell();
                  openPage(res.page.slug, { scroll: false });
                  AP.toast(res.message || 'Page created.');
                } catch (err) {
                  AP.admin.formError(form, err.message || 'Could not create the page.');
                  btn.disabled = false; btn.innerHTML = old; AP.icons();
                }
              };
              footer.querySelector('[data-pg-new-create]').addEventListener('click', create);
              form.addEventListener('submit', (e) => { e.preventDefault(); create(); });
            }
          });
        }

        let bound = false;
        function bind() {
          if (bound) return;
          bound = true;
          const root2 = root;
          // Tabs are re-rendered on every switch, so listen on the container.
          root2.addEventListener('click', (e) => {
            const tab = e.target.closest && e.target.closest('[data-pg-tab]');
            if (tab) { requestSwitch(tab.getAttribute('data-pg-tab')); return; }
            const nb = e.target.closest && e.target.closest('[data-pg-new]');
            if (nb) newPageModal();
          });
          root2.querySelector('[data-pg-new]').addEventListener('click', newPageModal);
          root2.querySelector('[data-pg-title]').addEventListener('input', () => { collect(); paintTabs(); paintDirty(); });
          root2.querySelector('[data-pg-content]').addEventListener('input', () => { collect(); paintChars(); paintDirty(); previewSoon(); });
          root2.querySelector('[data-pg-image]').addEventListener('input', () => { collect(); paintDirty(); previewSoon(); });
          root2.querySelector('[data-pg-status]').addEventListener('change', () => { collect(); paintDirty(); });
          root2.querySelectorAll('[data-pg-mode]').forEach((b) => b.addEventListener('click', () => {
            const html = b.getAttribute('data-pg-mode') === 'html';
            if (html === !!current().is_html) return;
            setMode(html);
          }));
          root2.querySelector('[data-pg-html-check]').addEventListener('change', (e) => setMode(e.target.checked));
          root2.querySelectorAll('[data-pg-save]').forEach((b) => b.addEventListener('click', () => save()));
          root2.querySelector('[data-pg-discard]').addEventListener('click', () => {
            const target = state.pending;
            state.pending = null;
            state.draft = JSON.parse(JSON.stringify(findBySlug(state.active)));
            state.initial = snapshot(state.draft);
            syncForm();
            if (target) doSwitch(target);
          });
          root2.querySelector('[data-pg-toggle-preview]').addEventListener('click', () => {
            state.preview = !state.preview;
            const col = root2.querySelector('[data-pg-preview-col]');
            const card = root2.querySelector('[data-pg-editor-card]');
            col.classList.toggle('hidden', !state.preview);
            card.classList.toggle('lg:col-span-12', !state.preview);
            card.classList.toggle('lg:col-span-7', state.preview);
            root2.querySelector('[data-pg-preview-label]').textContent = state.preview ? 'Live preview' : 'Show preview';
            if (state.preview) paintPreview();
          });
          root2.querySelector('[data-pg-reset]').addEventListener('click', async () => {
            const d = current();
            const isSystem = state.systemSlugs.includes(d.slug);
            if (!isSystem) { AP.toast('Custom pages have no default content. Clear the text and save instead.', 'info'); return; }
            const ok = await AP.confirm({ title: 'Reset to default?', message: 'This replaces the stored content of /' + d.slug + ' with the built-in default. It is saved immediately.', confirmText: 'Reset page', danger: true });
            if (!ok) return;
            try {
              const res = await AP.api('/admin/pages/' + encodeURIComponent(d.slug) + '/reset', { method: 'POST', body: {} });
              const i = state.list.findIndex((p) => p.slug === res.page.slug);
              if (i !== -1) state.list[i] = res.page;
              state.draft = JSON.parse(JSON.stringify(res.page));
              state.initial = snapshot(state.draft);
              syncForm(); paintTabs();
              AP.toast(res.message || 'Default content restored.');
            } catch (err) { showError(err.message || 'Could not reset the page.'); }
          });
          root2.querySelector('[data-pg-upload]').addEventListener('click', () => root2.querySelector('[data-pg-file]').click());
          root2.querySelector('[data-pg-file]').addEventListener('change', async (e) => {
            const f = e.target.files && e.target.files[0];
            if (!f) return;
            const btn = root2.querySelector('[data-pg-upload]');
            const old = btn.innerHTML;
            btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Uploading';
            try {
              const res = await AP.admin.uploadFile(f, 'image');
              root2.querySelector('[data-pg-image]').value = res.url;
              collect(); paintDirty(); paintPreview();
              AP.toast('Image uploaded. Save changes to apply it.');
            } catch (err) { showError(err.message || 'Upload failed.'); }
            btn.disabled = false; btn.innerHTML = old; AP.icons();
            e.target.value = '';
          });

          // Warn before leaving a page with unsaved edits.
          const linkGuard = (e) => {
            if (!isDirty()) return;
            const a = e.target.closest && e.target.closest('a[data-link]');
            if (!a) return;
            const href = a.getAttribute('href');
            if (!href || !href.startsWith('/') || href === location.pathname) return;
            e.preventDefault();
            e.stopPropagation();
            state.pending = 'link:' + href;
            paintDirty();
            root2.querySelector('[data-pg-unsaved]').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          };
          document.addEventListener('click', linkGuard, true);
          const beforeUnload = (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } };
          window.addEventListener('beforeunload', beforeUnload);
          AP.onCleanup(() => {
            document.removeEventListener('click', linkGuard, true);
            window.removeEventListener('beforeunload', beforeUnload);
            clearTimeout(previewTimer);
          });
        }

        let previewTimer = null;
        function previewSoon() {
          clearTimeout(previewTimer);
          previewTimer = setTimeout(paintPreview, 350);
        }

        load(ctx.params && ctx.params.slug).catch((err) => {
          root.innerHTML = '<div class="card p-6">' + AP.admin.empty('Could not load pages', err.message || 'Please try again.', 'triangle-alert') + '</div>';
        });
      }
    };
  }

  AP.addRoute('/admin/pages', pagesView);
  AP.addRoute('/admin/pages/:slug', pagesView);
})();

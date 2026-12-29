/* AccsPoint admin content: blog CMS + notices & community popup. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  function slugify(s) {
    return String(s || '').toLowerCase().trim().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  // ======================= BLOG EDITOR =======================
  function blogEditor(post) {
    const isEdit = !!(post && post.id);
    const p = post || {};
    const state = { bodyIsCode: !!p.body_is_code, cover: p.cover_image || '', saving: false, initial: '', slugTouched: isEdit, previewTimer: null, dirty: false };
    if (!isEdit) p.show_date = true;

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        '<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">' +
          '<div class="min-w-0"><nav class="flex items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400" aria-label="Breadcrumb"><a href="/admin/blog" data-link class="hover:text-[#c81e1e]">Blog CMS</a><i data-lucide="chevron-right" class="h-3 w-3"></i><span class="text-zinc-800 dark:text-zinc-200">' + (isEdit ? 'Edit post' : 'New post') + '</span></nav><h1 class="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">' + (isEdit ? 'Edit post' : 'New blog post') + '</h1><p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">' + (isEdit ? 'Last updated ' + esc(AP.fmtDate(p.updated_at, { time: true })) + '.' : 'Write a guide, announcement or buying tip for the AccsPoint blog.') + '</p></div>' +
          '<div class="flex shrink-0 items-center gap-2"><span class="badge ' + (p.published ? 'badge-success' : '') + '" data-blog-status>' + (p.published ? 'Published' : 'Draft') + '</span><a href="/admin/blog" data-link class="btn btn-secondary"><i data-lucide="arrow-left"></i>Back to posts</a></div>' +
        '</div>' +
        '<form data-blog-form novalidate>' +
          '<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">' +
            '<div class="min-w-0 space-y-4 lg:col-span-8">' +
              '<section class="card space-y-3 p-4 sm:p-5">' +
                '<div><label class="label" for="bf-title">Title *</label><input id="bf-title" name="title" class="input" maxlength="200" placeholder="e.g. How to verify USDT networks before depositing" value="' + esc(p.title || '') + '" required></div>' +
                '<div><label class="label" for="bf-slug">Slug</label><div class="flex items-center gap-2"><input id="bf-slug" name="slug" class="input mono flex-1" maxlength="100" placeholder="auto-generated-from-title" value="' + esc(p.slug || '') + '"></div><p class="field-hint">Public URL: <span class="mono font-semibold text-zinc-700 dark:text-zinc-200" data-slug-preview>accspoint.com/c/…</span></p></div>' +
                '<div><label class="label" for="bf-excerpt">Excerpt <span class="font-normal normal-case text-zinc-400">(shown on the blog index)</span></label><textarea id="bf-excerpt" name="excerpt" class="input" rows="2" maxlength="500" placeholder="One or two sentences summarising the post.">' + esc(p.excerpt || '') + '</textarea></div>' +
              '</section>' +
              '<section class="card p-4 sm:p-5">' +
                '<div class="flex flex-wrap items-center justify-between gap-2"><label class="label mb-0" for="bf-body">Content *</label><div class="inline-flex rounded-[5px] border border-zinc-200 p-0.5 dark:border-zinc-700" role="group" aria-label="Editor mode"><button type="button" class="inline-flex h-7 items-center gap-1 rounded-[3px] px-2.5 text-[11px] font-semibold" data-blog-mode="write"><i data-lucide="align-left" class="h-3 w-3"></i>Write</button><button type="button" class="inline-flex h-7 items-center gap-1 rounded-[3px] px-2.5 text-[11px] font-semibold" data-blog-mode="code"><i data-lucide="code-2" class="h-3 w-3"></i>HTML / CSS / JS</button></div></div>' +
                '<textarea id="bf-body" name="body" class="input mono mt-2 text-[11.5px] leading-relaxed" rows="16" placeholder="Write your post…" spellcheck="false">' + esc(p.body || '') + '</textarea>' +
                '<p class="field-hint" data-body-hint></p>' +
                '<div class="mt-2 hidden" data-body-preview-wrap><p class="label">Live sandboxed preview</p><div data-body-preview class="mt-1"></div></div>' +
              '</section>' +
            '</div>' +
            '<div class="space-y-4 lg:col-span-4">' +
              '<section class="card space-y-3 p-4">' +
                '<div class="flex items-center justify-between gap-2"><h2 class="text-sm font-semibold">Publishing</h2><span class="badge" data-dirty-badge>No changes</span></div>' +
                '<p class="text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400" data-publish-hint></p>' +
                '<div class="flex flex-col gap-2">' +
                  '<button type="button" class="btn btn-primary w-full" data-blog-save="publish"><i data-lucide="' + (p.published ? 'save' : 'send') + '"></i>' + (p.published ? 'Update published post' : 'Publish post') + '</button>' +
                  '<button type="button" class="btn btn-secondary w-full" data-blog-save="draft"><i data-lucide="' + (p.published ? 'eye-off' : 'file-text') + '"></i>' + (p.published ? 'Unpublish (save as draft)' : 'Save draft') + '</button>' +
                '</div>' +
              '</section>' +
              '<section class="card space-y-3 p-4">' +
                '<div><label class="label" for="bf-author">Author</label><input id="bf-author" name="author" class="input" maxlength="80" value="' + esc(p.author || 'AccsPoint Team') + '"></div>' +
                '<label class="inline-flex cursor-pointer items-center gap-2 text-xs font-medium"><input type="checkbox" name="showDate" class="h-4 w-4 accent-[#c81e1e]"' + (p.show_date === false ? '' : ' checked') + '>Show publish date on the post</label>' +
                '<div class="border-t border-zinc-200 pt-3 dark:border-zinc-800"><p class="label">Cover image</p>' +
                  '<div class="mt-1.5 overflow-hidden rounded-[6px] border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900" data-cover-preview></div>' +
                  '<div class="mt-2 flex flex-wrap gap-2"><button type="button" class="btn btn-secondary btn-sm" data-cover-upload><i data-lucide="upload"></i>Upload image</button><button type="button" class="btn btn-ghost btn-sm" data-cover-remove><i data-lucide="x"></i>Remove</button><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only" data-cover-file tabindex="-1"></div>' +
                  '<input name="coverImage" class="input mono mt-2 text-[11px]" placeholder="Image URL or /uploads/… (optional)" value="' + esc(p.cover_image || '') + '" aria-label="Cover image URL">' +
                  '<p class="field-hint">PNG, JPG, WEBP or GIF up to 2 MB. Shown on the blog index and post header.</p>' +
                '</div>' +
              '</section>' +
              '<section class="card p-4 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400"><p class="flex items-start gap-2"><i data-lucide="shield-check" class="mt-px h-4 w-4 shrink-0 text-[#c81e1e]"></i><span><strong class="text-zinc-700 dark:text-zinc-200">HTML / CSS / JS mode</strong> renders inside a sandboxed iframe (scripts allowed, no access to cookies or your admin session). Plain Write mode is escaped and paragraphs are split on blank lines.</span></p></section>' +
            '</div>' +
          '</div>' +
          '<div data-form-error class="alert alert-danger mt-4 hidden" role="alert"></div>' +
        '</form>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'blog', title: isEdit ? 'Edit post' : 'New post', docTitle: (isEdit ? 'Edit post' : 'New post') + ' — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const form = main.querySelector('[data-blog-form]');
        const errBox = form.querySelector('[data-form-error]');
        const titleEl = form.querySelector('[name="title"]'), slugEl = form.querySelector('[name="slug"]'), authorEl = form.querySelector('[name="author"]'), excerptEl = form.querySelector('[name="excerpt"]');
        const bodyEl = form.querySelector('[name="body"]'), showDateEl = form.querySelector('[name="showDate"]'), coverEl = form.querySelector('[name="coverImage"]'), coverFile = form.querySelector('[data-cover-file]');
        const coverPrev = form.querySelector('[data-cover-preview]'), bodyHint = form.querySelector('[data-body-hint]'), bodyPrevWrap = form.querySelector('[data-body-preview-wrap]'), bodyPrev = form.querySelector('[data-body-preview]');
        const dirtyBadge = form.querySelector('[data-dirty-badge]'), publishHint = form.querySelector('[data-publish-hint]');
        const saveBtns = Array.from(form.querySelectorAll('[data-blog-save]'));
        const publishedNow = !!p.published;

        function snap() {
          return [titleEl.value, slugEl.value, authorEl.value, excerptEl.value, bodyEl.value, showDateEl.checked ? '1' : '0', state.bodyIsCode ? '1' : '0', state.cover].join('\u0001');
        }
        function isDirty() { return snap() !== state.initial; }
        function paintDirty() {
          const d = isDirty();
          state.dirty = d;
          dirtyBadge.textContent = d ? 'Unsaved changes' : 'No changes';
          dirtyBadge.className = 'badge ' + (d ? 'badge-warn' : '');
        }
        function paintSlug() {
          const sp = form.querySelector('[data-slug-preview]');
          const s = slugify(slugEl.value.trim() || titleEl.value.trim()) || 'your-post-slug';
          sp.textContent = 'accspoint.com/c/' + s;
        }
        function paintCover() {
          state.cover = state.cover || '';
          if (state.cover && /^(https?:\/\/|\/uploads\/)/i.test(state.cover)) {
            coverPrev.innerHTML = '<img src="' + esc(state.cover) + '" alt="" class="block h-28 w-full object-cover">';
          } else {
            coverPrev.innerHTML = '<div class="flex h-20 items-center justify-center text-[11px] text-zinc-400"><span class="inline-flex items-center gap-1.5"><i data-lucide="image" class="h-4 w-4"></i>No cover image — emoji fallback on cards</span></div>';
            AP.iconsIn(coverPrev);
          }
        }
        function paintMode() {
          form.querySelectorAll('[data-blog-mode]').forEach((b) => {
            const on = (b.getAttribute('data-blog-mode') === 'code') === state.bodyIsCode;
            b.className = 'inline-flex h-7 items-center gap-1 rounded-[3px] px-2.5 text-[11px] font-semibold ' + (on ? 'bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800');
          });
          if (state.bodyIsCode) {
            bodyHint.innerHTML = 'Rendered inside a sandboxed iframe on the blog post page. Inline scripts run, but cannot access your site, cookies or session.';
            bodyPrevWrap.classList.remove('hidden');
            paintPreview();
          } else {
            bodyHint.textContent = 'Plain text. Blank lines create new paragraphs. Switch to HTML / CSS / JS for rich layouts.';
            bodyPrevWrap.classList.add('hidden'); bodyPrev.innerHTML = '';
          }
        }
        function paintPreview() {
          if (!state.bodyIsCode) return;
          bodyPrev.innerHTML = AP.codeIframe(bodyEl.value || '<p style="color:#71717a">Nothing to preview yet…</p>', 'Blog post preview', { id: 'blog-preview', height: 280 });
        }
        function paintPublishHint() {
          publishHint.innerHTML = publishedNow
            ? 'This post is <strong class="text-emerald-700 dark:text-emerald-400">live</strong> on the blog. "Update published post" saves and keeps it visible; "Unpublish" hides it and saves as draft.'
            : 'This post is a <strong class="text-zinc-700 dark:text-zinc-200">draft</strong> — only you can see it. Publishing makes it visible on <span class="mono">/blog</span> immediately.';
        }
        titleEl.addEventListener('input', () => {
          if (!state.slugTouched && !isEdit) slugEl.value = slugify(titleEl.value);
          paintSlug(); paintDirty();
        });
        slugEl.addEventListener('input', () => { state.slugTouched = true; paintSlug(); paintDirty(); });
        slugEl.addEventListener('blur', () => { if (!slugEl.value.trim()) slugEl.value = slugify(titleEl.value); paintSlug(); paintDirty(); });
        authorEl.addEventListener('input', paintDirty);
        excerptEl.addEventListener('input', paintDirty);
        bodyEl.addEventListener('input', () => {
          paintDirty();
          if (state.bodyIsCode) { clearTimeout(state.previewTimer); state.previewTimer = setTimeout(paintPreview, 500); }
        });
        showDateEl.addEventListener('change', paintDirty);
        coverEl.addEventListener('input', () => { state.cover = coverEl.value.trim(); paintCover(); paintDirty(); });
        form.querySelector('[data-cover-remove]').addEventListener('click', () => { coverEl.value = ''; state.cover = ''; paintCover(); paintDirty(); });
        form.querySelector('[data-cover-upload]').addEventListener('click', () => coverFile.click());
        coverFile.addEventListener('change', async () => {
          const f = coverFile.files && coverFile.files[0]; if (!f) return;
          const btn = form.querySelector('[data-cover-upload]'); const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Uploading';
          try {
            const r = await AP.admin.uploadFile(f, 'image');
            coverEl.value = r.url; state.cover = r.url; paintCover(); paintDirty();
            AP.toast('Cover image uploaded.');
          } catch (e) { AP.admin.formError(form, e.message || 'Upload failed.'); }
          btn.disabled = false; btn.innerHTML = old; AP.icons(); coverFile.value = '';
        });
        form.querySelectorAll('[data-blog-mode]').forEach((b) => b.addEventListener('click', () => {
          const next = b.getAttribute('data-blog-mode') === 'code';
          if (next === state.bodyIsCode) return;
          state.bodyIsCode = next; paintMode(); paintDirty();
        }));

        async function save(pub) {
          if (state.saving) return;
          errBox.classList.add('hidden');
          const title = titleEl.value.trim();
          if (title.length < 3) { AP.admin.formError(form, 'Title must be at least 3 characters.'); titleEl.focus(); return; }
          const body = bodyEl.value;
          if (!body.trim()) { AP.admin.formError(form, 'Write some content for the post body.'); bodyEl.focus(); return; }
          const cover = state.cover.trim();
          if (cover && !/^(https?:\/\/|\/uploads\/)/i.test(cover)) { AP.admin.formError(form, 'Cover image must be an uploaded file or a valid http(s) URL.'); coverEl.focus(); return; }
          const payload = {
            title: title, slug: slugEl.value.trim() || slugify(title), author: authorEl.value.trim() || 'AccsPoint Team',
            excerpt: excerptEl.value.trim(), body: body, bodyIsCode: state.bodyIsCode, showDate: showDateEl.checked,
            published: !!pub, coverImage: cover
          };
          state.saving = true;
          const old = saveBtns.map((b) => b.innerHTML);
          saveBtns.forEach((b) => { b.disabled = true; });
          const active = saveBtns.find((b) => b.getAttribute('data-blog-save') === (pub ? 'publish' : 'draft'));
          if (active) active.innerHTML = '<span class="spinner"></span>Saving…';
          try {
            const r = isEdit ? await AP.api('/admin/blog/' + p.id, { method: 'PUT', body: payload }) : await AP.api('/admin/blog', { method: 'POST', body: payload });
            state.saving = false;
            AP.toast(r.message || (pub ? 'Post published.' : 'Draft saved.'));
            state.initial = snap(); // mark clean so cleanup does not prompt
            AP.navigate('/admin/blog');
          } catch (err) {
            state.saving = false;
            saveBtns.forEach((b, i) => { b.disabled = false; b.innerHTML = old[i]; });
            AP.icons();
            AP.admin.formError(form, err.message || 'Could not save the post.');
          }
        }
        saveBtns.forEach((b) => b.addEventListener('click', () => save(b.getAttribute('data-blog-save') === 'publish')));

        // Initial paint
        paintSlug(); paintCover(); paintMode(); paintPublishHint();
        state.initial = snap(); paintDirty();

        // Unsaved-changes guards
        function onBeforeUnload(e) { if (isDirty() && !state.saving) { e.preventDefault(); e.returnValue = ''; } }
        window.addEventListener('beforeunload', onBeforeUnload);
        AP.onCleanup(() => { window.removeEventListener('beforeunload', onBeforeUnload); if (state.previewTimer) clearTimeout(state.previewTimer); });
        form.addEventListener('input', paintDirty);
        // Intercept in-app link clicks (capture on main so it runs before the global delegated handler).
        main.addEventListener('click', async (e) => {
          const a = e.target.closest && e.target.closest('a[data-link]');
          if (!a || !isDirty() || state.saving) return;
          e.preventDefault(); e.stopPropagation();
          const ok = await AP.confirm({ title: 'Discard unsaved changes?', message: 'This post has changes that have not been saved yet. Leaving now will discard them.', confirmText: 'Discard changes', cancelText: 'Keep editing', danger: true });
          if (!ok) return;
          state.initial = snap();
          AP.navigate(a.getAttribute('href'));
        }, true);
      }
    };
  }

  // ======================= BLOG LIST =======================
  async function blogView(ctx) {
    const q = ctx.query || {};
    if (q.new === '1') return blogEditor(null);
    if (q.edit) {
      const id = parseInt(q.edit, 10);
      if (id) {
        try { const r = await AP.api('/admin/blog/' + id); return blogEditor(r.post); }
        catch (e) { AP.toast(e.message || 'Post not found.', 'error'); }
      }
    }
    const params = new URLSearchParams();
    ['search', 'status', 'page'].forEach((k) => { if (q[k]) params.set(k, q[k]); });
    const r = await AP.api('/admin/blog?' + params.toString());
    const posts = r.posts || [], stats = r.stats || {}, pg = r.pagination;
    const selStatus = ['published', 'draft'].includes(q.status) ? q.status : 'ALL';
    const hasFilters = !!(q.search || selStatus !== 'ALL');

    const rows = posts.length ? posts.map((p) => {
      const cover = p.cover_image
        ? '<span class="inline-flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900"><img src="' + esc(p.cover_image) + '" alt="" class="h-full w-full object-cover"></span>'
        : '<span class="inline-flex h-10 w-14 shrink-0 items-center justify-center rounded-[6px] border border-zinc-200 bg-zinc-50 text-zinc-400 dark:border-zinc-700 dark:bg-zinc-900"><i data-lucide="newspaper" class="h-4 w-4"></i></span>';
      return '<tr>' +
        '<td data-label="Post"><div class="flex items-start gap-2.5">' + cover + '<div class="min-w-0"><p class="break-anywhere text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100">' + esc(p.title) + '</p><p class="mono mt-0.5 break-all text-[10.5px] text-zinc-500 dark:text-zinc-400">accspoint.com/c/' + esc(p.slug) + '</p></div></div></td>' +
        '<td data-label="Author"><span class="text-[12px]">' + esc(p.author || 'AccsPoint Team') + '</span>' + (p.body_is_code ? '<p class="mt-0.5"><span class="badge badge-info">HTML/CSS/JS</span></p>' : '') + '</td>' +
        '<td data-label="Status">' + (p.published ? '<span class="badge badge-success">Published</span>' : '<span class="badge">Draft</span>') + (p.show_date === false ? '<p class="mt-1 text-[10px] text-zinc-400">Date hidden</p>' : '') + '</td>' +
        '<td data-label="Date"><span class="mono text-[11px]">' + esc(AP.fmtDate(p.published ? p.published_at : p.updated_at)) + '</span><p class="text-[10px] text-zinc-400">' + (p.published ? 'published' : 'last edited') + '</p></td>' +
        '<td data-label="" class="stack-cell"><div class="flex flex-wrap items-center gap-1.5 sm:justify-end">' +
          (p.published ? '<a href="/blog/' + encodeURIComponent(p.slug) + '" target="_blank" rel="noopener" class="btn btn-secondary btn-sm" title="Open public post"><i data-lucide="external-link"></i>View</a>' : '') +
          '<a href="/admin/blog?edit=' + p.id + '" data-link class="btn btn-secondary btn-sm"><i data-lucide="pencil"></i>Edit</a>' +
          '<button type="button" class="btn btn-primary btn-sm" data-blog-toggle="' + p.id + '" data-published="' + (p.published ? '1' : '0') + '"><i data-lucide="' + (p.published ? 'eye-off' : 'eye') + '"></i>' + (p.published ? 'Hide' : 'Show') + '</button>' +
          '<button type="button" class="btn btn-accent btn-sm" data-blog-delete="' + p.id + '" data-title="' + esc(p.title) + '"><i data-lucide="trash-2"></i>Delete</button>' +
        '</div></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="5" data-label="" class="stack-cell">' + AP.admin.empty(hasFilters ? 'No posts match these filters' : 'No blog posts yet', hasFilters ? 'Try a different search or status filter.' : 'Write your first guide or announcement for the AccsPoint blog.', 'newspaper') + (hasFilters ? '' : '<div class="pb-6 text-center"><a href="/admin/blog?new=1" data-link class="btn btn-primary"><i data-lucide="plus"></i>New post</a></div>') + '</td></tr>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Blog CMS', 'Publish guides, buying tips and announcements. Drafts stay hidden until you publish them; rich HTML / CSS / JS posts render in a sandboxed iframe.', '<a href="/admin/blog?new=1" data-link class="btn btn-primary"><i data-lucide="plus"></i>New post</a>') +
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">' +
          AP.admin.stat('Total posts', String(stats.total || 0), 'Published + drafts', 'newspaper', { tone: 'text-[#c81e1e]' }) +
          AP.admin.stat('Published', String(stats.published || 0), 'Visible on /blog', 'eye', { tone: 'text-emerald-600 dark:text-emerald-400' }) +
          AP.admin.stat('Drafts', String(stats.drafts || 0), 'Only visible in the admin panel', 'file-pen', { tone: 'text-amber-600 dark:text-amber-400' }) +
        '</div>' +
        '<form class="card p-3 sm:p-4" data-blog-filters novalidate>' +
          '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">' +
            '<div class="sm:col-span-6"><label class="label" for="bl-search">Search</label><div class="relative"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="bl-search" name="search" class="input pl-8" placeholder="Title, slug or author…" value="' + esc(q.search || '') + '"></div></div>' +
            '<div class="sm:col-span-2"><label class="label" for="bl-status">Status</label><select id="bl-status" name="status" class="input"><option value="ALL"' + (selStatus === 'ALL' ? ' selected' : '') + '>All posts</option><option value="published"' + (selStatus === 'published' ? ' selected' : '') + '>Published</option><option value="draft"' + (selStatus === 'draft' ? ' selected' : '') + '>Drafts</option></select></div>' +
            '<div class="flex items-end gap-2 sm:col-span-4"><button type="submit" class="btn btn-primary"><i data-lucide="filter"></i>Apply</button>' + (hasFilters ? '<button type="button" class="btn btn-secondary" data-clear-blog-filters><i data-lucide="rotate-ccw"></i>Clear</button>' : '') + '</div>' +
          '</div>' +
        '</form>' +
        '<section class="card overflow-hidden">' +
          '<div class="overflow-x-auto"><table class="rtable"><thead><tr><th>Post</th><th>Author</th><th>Status</th><th>Date</th><th class="text-right">Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          (pg && pg.total > 0 ? '<div class="border-t border-zinc-200 px-3 py-3 dark:border-zinc-800 sm:px-4">' + AP.pager(pg) + '</div>' : '') +
        '</section>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'blog', title: 'Blog CMS', docTitle: 'Blog CMS — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const ff = main.querySelector('[data-blog-filters]');
        const apply = () => {
          const fd = new FormData(ff);
          const st = String(fd.get('status') || 'ALL');
          AP.setQuery({ search: String(fd.get('search') || '').trim() || null, status: st === 'ALL' ? null : st });
        };
        ff.addEventListener('submit', (e) => { e.preventDefault(); apply(); });
        ff.querySelector('[name="status"]').addEventListener('change', apply);
        main.querySelectorAll('[data-clear-blog-filters]').forEach((b) => b.addEventListener('click', () => AP.setQuery({ search: null, status: null })));
        main.querySelectorAll('[data-blog-toggle]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-blog-toggle'), pub = b.getAttribute('data-published') === '1';
          b.disabled = true;
          try {
            const res = await AP.api('/admin/blog/' + id + '/publish', { method: 'PATCH', body: { published: !pub } });
            AP.toast(res.message || (pub ? 'Post hidden from the blog.' : 'Post published.'));
            await AP.admin.reload();
          } catch (e) { AP.toast(e.message || 'Could not update post.', 'error'); b.disabled = false; }
        }));
        main.querySelectorAll('[data-blog-delete]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-blog-delete'), title = b.getAttribute('data-title');
          const ok = await AP.confirm({ title: 'Delete "' + title + '"?', message: 'This permanently removes the blog post. If it is published, the public URL will stop working. This cannot be undone.', confirmText: 'Delete post', cancelText: 'Keep post', danger: true });
          if (!ok) return;
          try {
            const res = await AP.api('/admin/blog/' + id, { method: 'DELETE' });
            AP.toast(res.message || 'Post deleted.');
            await AP.admin.reload();
          } catch (e) { AP.toast(e.message || 'Could not delete post.', 'error'); }
        }));
      }
    };
  }

  // ======================= NOTICES & POPUP =======================
  async function noticesView() {
    const r = await AP.api('/admin/notices');
    const tb = r.notices.top_bar || {}, cp = r.notices.community_popup || {};

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Notices & Popup', 'Control the storefront announcement bar and the community popup. Changes go live for visitors in real time after saving.', '<a href="/" target="_blank" rel="noopener" class="btn btn-secondary"><i data-lucide="external-link"></i>Open storefront</a>') +
        '<div class="grid grid-cols-1 gap-4 xl:grid-cols-2">' +
          // ----- Top bar
          '<section class="card overflow-hidden">' +
            '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="megaphone" class="h-4 w-4 text-[#c81e1e]"></i>Top bar notice</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Shown directly under the header navigation on storefront pages.</p></div></div>' +
            '<form data-topbar-form class="space-y-3 p-4" novalidate>' +
              '<label class="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold"><input type="checkbox" name="enabled" class="h-4 w-4 accent-[#c81e1e]"' + (tb.enabled ? ' checked' : '') + '>Show this notice on the storefront</label>' +
              '<div><p class="label">Live preview</p><div class="mt-1.5" data-topbar-preview></div></div>' +
              '<div><label class="label" for="tb-text">Text message</label><input id="tb-text" name="text" class="input" maxlength="500" placeholder="e.g. Spring sale — 20% off all software keys with code SPRING20" value="' + esc(tb.text || '') + '"><p class="field-hint">Used when no image is set. Hidden while a banner image is present.</p></div>' +
              '<div><label class="label" for="tb-image">Banner image <span class="font-normal normal-case text-zinc-400">(optional — replaces the text bar)</span></label>' +
                '<div class="flex gap-2"><input id="tb-image" name="image_url" class="input mono text-[11px] flex-1" placeholder="/uploads/… or https://… (full-width image, h-10 sm:h-16 md:h-20)" value="' + esc(tb.image_url || '') + '"><button type="button" class="btn btn-secondary btn-sm shrink-0" data-upload-btn="tb"><i data-lucide="upload"></i>Upload</button><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only" data-file="tb" tabindex="-1"></div>' +
                '<p class="field-hint">PNG, JPG, WEBP or GIF up to 2 MB. Recommended wide banner (e.g. 1600×160).</p></div>' +
              '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
                '<div><label class="label" for="tb-link">Link URL</label><input id="tb-link" name="link_url" class="input mono text-[11px]" maxlength="500" placeholder="https://… or /deals" value="' + esc(tb.link_url || '') + '"></div>' +
                '<div><label class="label" for="tb-bg">Background color <span class="font-normal normal-case text-zinc-400">(text mode)</span></label><div class="flex items-center gap-2"><input type="color" class="h-[34px] w-10 shrink-0 cursor-pointer rounded-[4px] border border-zinc-300 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900" value="' + esc(/^#[0-9a-fA-F]{6}$/.test(tb.bg_color || '') ? tb.bg_color : '#c81e1e') + '" data-tb-color-picker aria-label="Pick background color"><input id="tb-bg" name="bg_color" class="input mono flex-1" maxlength="7" placeholder="#c81e1e" value="' + esc(tb.bg_color || '#c81e1e') + '"></div></div>' +
              '</div>' +
              '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
              '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between"><p class="text-[11px] text-zinc-500 dark:text-zinc-400">' + (tb.updated_at ? 'Last saved ' + esc(AP.fmtDate(tb.updated_at, { time: true })) : 'Not saved yet.') + '</p><button type="submit" class="btn btn-primary" data-save><i data-lucide="save"></i>Save top bar</button></div>' +
            '</form>' +
          '</section>' +
          // ----- Community popup
          '<section class="card overflow-hidden">' +
            '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><div><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="message-square-heart" class="h-4 w-4 text-[#c81e1e]"></i>Community popup</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Modal shown once per session to storefront visitors (after a short delay).</p></div></div>' +
            '<form data-popup-form class="space-y-3 p-4" novalidate>' +
              '<label class="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold"><input type="checkbox" name="enabled" class="h-4 w-4 accent-[#c81e1e]"' + (cp.enabled ? ' checked' : '') + '>Enable the community popup</label>' +
              '<div><p class="label">Live preview</p><div class="mt-1.5" data-popup-preview></div></div>' +
              '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
                '<div class="sm:col-span-2"><label class="label" for="cp-title">Title *</label><input id="cp-title" name="title" class="input" maxlength="200" placeholder="e.g. Join the AccsPoint community" value="' + esc(cp.title || '') + '"></div>' +
                '<div class="sm:col-span-2"><label class="label" for="cp-message">Message</label><textarea id="cp-message" name="message" class="input" rows="3" maxlength="1000" placeholder="Tell visitors about your community, support channel or offer…">' + esc(cp.message || '') + '</textarea></div>' +
                '<div><label class="label" for="cp-btn">Button text</label><input id="cp-btn" name="button_text" class="input" maxlength="80" placeholder="e.g. Join Telegram" value="' + esc(cp.button_text || '') + '"></div>' +
                '<div><label class="label" for="cp-link">Button link</label><input id="cp-link" name="link_url" class="input mono text-[11px]" maxlength="500" placeholder="https://t.me/… or /deals" value="' + esc(cp.link_url || '') + '"></div>' +
                '<div class="sm:col-span-2"><label class="label" for="cp-image">Popup image <span class="font-normal normal-case text-zinc-400">(optional)</span></label>' +
                  '<div class="flex gap-2"><input id="cp-image" name="image_url" class="input mono text-[11px] flex-1" placeholder="/uploads/… or https://…" value="' + esc(cp.image_url || '') + '"><button type="button" class="btn btn-secondary btn-sm shrink-0" data-upload-btn="cp"><i data-lucide="upload"></i>Upload</button><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only" data-file="cp" tabindex="-1"></div>' +
                  '<p class="field-hint">Shown at the top of the popup card. PNG, JPG, WEBP or GIF up to 2 MB.</p></div>' +
              '</div>' +
              '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
              '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between"><p class="text-[11px] text-zinc-500 dark:text-zinc-400">' + (cp.updated_at ? 'Last saved ' + esc(AP.fmtDate(cp.updated_at, { time: true })) : 'Not saved yet.') + '</p><button type="submit" class="btn btn-primary" data-save><i data-lucide="save"></i>Save popup</button></div>' +
            '</form>' +
          '</section>' +
        '</div>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'notices', title: 'Notices & Popup', docTitle: 'Notices & Popup — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const tbForm = main.querySelector('[data-topbar-form]'), cpForm = main.querySelector('[data-popup-form]');
        const tbPrev = tbForm.querySelector('[data-topbar-preview]'), cpPrev = cpForm.querySelector('[data-popup-preview]');
        const tbEnabled = tbForm.querySelector('[name="enabled"]'), tbText = tbForm.querySelector('[name="text"]'), tbImg = tbForm.querySelector('[name="image_url"]'), tbLink = tbForm.querySelector('[name="link_url"]'), tbBg = tbForm.querySelector('[name="bg_color"]'), tbPicker = tbForm.querySelector('[data-tb-color-picker]');
        const cpEnabled = cpForm.querySelector('[name="enabled"]'), cpTitle = cpForm.querySelector('[name="title"]'), cpMsg = cpForm.querySelector('[name="message"]'), cpBtn = cpForm.querySelector('[name="button_text"]'), cpLink = cpForm.querySelector('[name="link_url"]'), cpImg = cpForm.querySelector('[name="image_url"]');

        function paintTb() {
          const enabled = tbEnabled.checked;
          const text = tbText.value.trim();
          const img = tbImg.value.trim();
          const link = tbLink.value.trim();
          const bg = /^#[0-9a-fA-F]{6}$/.test(tbBg.value.trim()) ? tbBg.value.trim() : '#c81e1e';
          let inner;
          if (img) inner = '<img src="' + esc(img) + '" alt="" class="block h-10 w-full object-cover sm:h-16 md:h-20">';
          else inner = '<div class="flex min-h-[38px] items-center justify-center px-10 py-2 text-center text-[11.5px] font-medium leading-snug text-white sm:text-xs" style="background-color:' + esc(bg) + '"><span>' + esc(text || 'Your announcement text will appear here…') + '</span></div>';
          tbPrev.innerHTML =
            '<div class="relative w-full overflow-hidden rounded-[5px] border border-zinc-200 dark:border-zinc-700">' + inner +
              '<span class="pointer-events-none absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[4px] bg-black/25 text-white"><i data-lucide="x" class="h-3.5 w-3.5"></i></span>' +
              (enabled ? '' : '<span class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 rounded-[3px] bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white">Preview · disabled</span>') +
            '</div>' +
            '<p class="mt-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">' + (img ? 'Image mode — <span class="mono">h-10 sm:h-16 md:h-20 object-cover</span>.' : 'Text mode — background <span class="mono">' + esc(bg) + '</span>.') + (link ? ' Links to <span class="mono break-all">' + esc(link) + '</span>.' : ' No link.') + '</p>';
          AP.iconsIn(tbPrev);
        }
        function paintCp() {
          const enabled = cpEnabled.checked;
          const img = cpImg.value.trim(), title = cpTitle.value.trim() || 'Community popup title', msg = cpMsg.value.trim() || 'Your popup message will appear here…', btn = cpBtn.value.trim(), link = cpLink.value.trim();
          cpPrev.innerHTML =
            '<div class="rounded-[6px] border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-900/60">' +
              '<div class="mx-auto max-w-sm rounded-[6px] border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-700 dark:bg-[#18181b]">' +
                (img ? '<img src="' + esc(img) + '" alt="" class="mb-3 h-28 w-full rounded-[5px] border border-zinc-200 object-cover dark:border-zinc-700">' : '<div class="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-[6px] bg-rose-50 text-[#c81e1e] dark:bg-rose-950/40 dark:text-rose-300"><i data-lucide="users" class="h-4 w-4"></i></div>') +
                '<h3 class="break-anywhere pr-6 text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">' + esc(title) + '</h3>' +
                '<p class="mt-1.5 whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-zinc-600 dark:text-zinc-300">' + esc(msg) + '</p>' +
                '<div class="mt-3 flex flex-col gap-1.5">' + (btn ? '<span class="btn btn-primary w-full">' + esc(btn) + '</span>' : '<span class="text-[10.5px] text-zinc-400">No button — visitors can only close the popup.</span>') + '<span class="btn btn-ghost w-full">Maybe later</span></div>' +
              '</div>' +
            '</div>' +
            '<p class="mt-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">' + (enabled ? 'Enabled — appears once per session on storefront pages.' + (link ? ' Button links to <span class="mono break-all">' + esc(link) + '</span>.' : '') : 'Preview · popup is disabled.') + '</p>';
          AP.iconsIn(cpPrev);
        }

        tbPicker.addEventListener('input', () => { tbBg.value = tbPicker.value; paintTb(); });
        tbBg.addEventListener('input', () => { if (/^#[0-9a-fA-F]{6}$/.test(tbBg.value.trim())) tbPicker.value = tbBg.value.trim(); paintTb(); });
        [tbEnabled, tbText, tbImg, tbLink].forEach((el) => el.addEventListener('input', paintTb));
        tbEnabled.addEventListener('change', paintTb);
        [cpEnabled, cpTitle, cpMsg, cpBtn, cpLink, cpImg].forEach((el) => el.addEventListener('input', paintCp));
        cpEnabled.addEventListener('change', paintCp);

        async function handleUpload(form, key) {
          const fileInput = form.querySelector('[data-file="' + key + '"]'), btn = form.querySelector('[data-upload-btn="' + key + '"]');
          fileInput.addEventListener('click', () => {});
          btn.addEventListener('click', () => fileInput.click());
          fileInput.addEventListener('change', async () => {
            const f = fileInput.files && fileInput.files[0]; if (!f) return;
            const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
            try {
              const res = await AP.admin.uploadFile(f, 'image');
              const target = key === 'tb' ? tbImg : cpImg;
              target.value = res.url;
              if (key === 'tb') paintTb(); else paintCp();
              AP.toast('Image uploaded.');
            } catch (e) { AP.admin.formError(form, e.message || 'Upload failed.'); }
            btn.disabled = false; btn.innerHTML = old; AP.icons(); fileInput.value = '';
          });
        }
        handleUpload(tbForm, 'tb'); handleUpload(cpForm, 'cp');

        async function saveNotice(form, key, payload, btn) {
          if (btn.disabled) return;
          const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Saving';
          try {
            const res = await AP.api('/admin/notices/' + key, { method: 'PUT', body: payload });
            AP.toast(res.message || 'Notice saved.');
            if (AP.loadConfig) await AP.loadConfig(false);
            await AP.admin.reload();
          } catch (e) {
            btn.disabled = false; btn.innerHTML = old; AP.icons();
            AP.admin.formError(form, e.message || 'Could not save the notice.');
          }
        }
        tbForm.addEventListener('submit', (e) => {
          e.preventDefault();
          AP.admin.formError(tbForm, '');
          const bgRaw = tbBg.value.trim();
          const payload = { enabled: tbEnabled.checked, text: tbText.value.trim(), image_url: tbImg.value.trim(), link_url: tbLink.value.trim(), bg_color: bgRaw || '#c81e1e' };
          if (payload.enabled && !payload.text && !payload.image_url) { AP.admin.formError(tbForm, 'Add text or a banner image before enabling the top bar.'); tbText.focus(); return; }
          saveNotice(tbForm, 'top_bar', payload, tbForm.querySelector('[data-save]'));
        });
        cpForm.addEventListener('submit', (e) => {
          e.preventDefault();
          AP.admin.formError(cpForm, '');
          const payload = { enabled: cpEnabled.checked, title: cpTitle.value.trim(), message: cpMsg.value.trim(), button_text: cpBtn.value.trim(), link_url: cpLink.value.trim(), image_url: cpImg.value.trim() };
          if (payload.enabled && !payload.title) { AP.admin.formError(cpForm, 'Popup title is required before enabling the popup.'); cpTitle.focus(); return; }
          saveNotice(cpForm, 'community_popup', payload, cpForm.querySelector('[data-save]'));
        });

        paintTb(); paintCp();
      }
    };
  }

  AP.addRoute('/admin/blog', blogView);
  AP.addRoute('/admin/notices', noticesView);
})();

/* AccsPoint admin catalog: Products & Keys list + Add/Edit product modal. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  function slugify(s) {
    return String(s || '').toLowerCase().trim().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  function catOptions(cats, selectedId, includeNew) {
    let h = '<option value="">No category</option>';
    (cats || []).forEach((c) => { h += '<option value="' + c.id + '"' + (Number(selectedId) === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; });
    if (includeNew !== false) h += '<option value="__new__">+ New category…</option>';
    return h;
  }
  function subOptions(cats, catId, selectedId, includeNew) {
    const cat = (cats || []).find((c) => c.id === Number(catId));
    const subs = cat ? cat.subcategories : [];
    let h = '<option value="">No subcategory</option>';
    subs.forEach((s) => { h += '<option value="' + s.id + '"' + (Number(selectedId) === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>'; });
    if (includeNew !== false) h += '<option value="__new__">+ New subcategory…</option>';
    return h;
  }

  // ======================= PRODUCT MODAL =======================
  AP.admin.openProductModal = function (product, categories, onDone, options) {
    const isEdit = !!(product && product.id);
    const specialOnly = !!(options && options.specialOnly) && !isEdit;
    const p = product || {};
    const state = { descIsCode: !!p.desc_is_code, imageUrl: p.image_url || '', slugTouched: isEdit, saving: false, initial: '', initialKeys: '' };
    const d = new Date().toISOString().slice(0, 10);

    const body =
      '<form data-product-form class="space-y-4" novalidate>' +
        // ----- Basics
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
          '<div class="sm:col-span-2"><label class="label" for="pf-name">Product name *</label><input id="pf-name" name="name" class="input" maxlength="160" required placeholder="e.g. Windows 11 Pro Retail Key" value="' + esc(p.name || '') + '"></div>' +
          '<div><label class="label" for="pf-category">Category *</label><select id="pf-category" name="categoryId" class="input">' + catOptions(categories, p.category_id, true) + '</select></div>' +
          '<div><label class="label" for="pf-subcategory">Subcategory <span class="font-normal normal-case text-zinc-400">(optional)</span></label><select id="pf-subcategory" name="subcategoryId" class="input">' + subOptions(categories, p.category_id, p.subcategory_id, true) + '</select></div>' +
          '<div class="hidden sm:col-span-2" data-new-cat-wrap><label class="label" for="pf-new-cat">New category name *</label><input id="pf-new-cat" name="newCategoryName" class="input" maxlength="80" placeholder="e.g. Streaming Accounts"><p class="field-hint">Created automatically when you save.</p></div>' +
          '<div class="hidden sm:col-span-2" data-new-sub-wrap><label class="label" for="pf-new-sub">New subcategory name *</label><input id="pf-new-sub" name="newSubcategoryName" class="input" maxlength="80" placeholder="e.g. VPN &amp; Security"></div>' +
          '<div class="sm:col-span-2"><label class="label" for="pf-slug">URL slug</label><div class="flex items-center gap-2"><span class="hidden text-[11px] text-zinc-400 sm:inline">/</span><input id="pf-slug" name="slug" class="input mono" maxlength="90" placeholder="auto-generated-from-name" value="' + esc(p.slug || '') + '"></div><p class="field-hint">Product URL: <span class="mono" data-slug-preview>/category/…/slug</span> — changing the slug changes the public URL.</p></div>' +
        '</div>' +
        // ----- Cover & emoji
        '<div class="border-t border-zinc-200 pt-4 dark:border-zinc-800">' +
          '<p class="label">Cover image &amp; emoji fallback</p>' +
          '<div class="mt-1.5 flex flex-col gap-3 sm:flex-row sm:items-start">' +
            '<span class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-zinc-200 bg-zinc-50 text-2xl dark:border-zinc-700 dark:bg-zinc-900" data-img-preview></span>' +
            '<div class="min-w-0 flex-1 space-y-2">' +
              '<div class="flex flex-wrap gap-2"><button type="button" class="btn btn-secondary btn-sm" data-img-upload><i data-lucide="upload"></i>Upload image</button><button type="button" class="btn btn-ghost btn-sm" data-img-remove>Remove image</button><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only" data-img-file tabindex="-1"></div>' +
              '<input name="imageUrl" class="input mono text-[11px]" placeholder="Image URL or /uploads/… (optional)" value="' + esc(state.imageUrl) + '" aria-label="Image URL">' +
              '<p class="field-hint">PNG, JPG, WEBP or GIF up to 2 MB. Uploaded to your server — never stored as base64.</p>' +
            '</div>' +
            '<div class="w-full sm:w-24"><label class="label" for="pf-emoji">Emoji</label><input id="pf-emoji" name="emoji" class="input text-center text-lg" maxlength="8" value="' + esc(p.emoji || '📦') + '"><p class="field-hint">Shown if no image.</p></div>' +
          '</div>' +
        '</div>' +
        // ----- Pricing
        '<div class="border-t border-zinc-200 pt-4 dark:border-zinc-800">' +
          (specialOnly
            ? '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
                '<div><label class="label" for="pf-price">Original / reference price (USD) *</label><div class="relative"><span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">$</span><input id="pf-price" name="price" class="input mono pl-6" inputmode="decimal" placeholder="0.00" value="' + (p.price_cents != null ? AP.dollars(p.price_cents) : '') + '"></div><p class="field-hint">Shown struck through next to the Special Deals price.</p></div>' +
                '<div><label class="label" for="pf-deal-price">Special Deals selling price (USD) *</label><div class="relative"><span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">$</span><input id="pf-deal-price" name="dealPrice" class="input mono pl-6" inputmode="decimal" placeholder="0.00"></div><p class="field-hint">Must be greater than $0 and no more than the original price.</p></div>' +
              '</div>' +
              '<div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">' +
                '<div><label class="label" for="pf-deal-badge">Discount badge <span class="font-normal normal-case text-zinc-400">(optional)</span></label><input id="pf-deal-badge" name="discountBadge" class="input" maxlength="40" placeholder="Auto calculated"><p class="field-hint">Leave blank to auto-calculate the percentage off. Enter custom text to override it.</p></div>' +
                '<div><label class="label">Storefront price preview</label><div class="rounded-[5px] border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"><div class="flex flex-wrap items-baseline gap-1.5"><span class="mono text-sm font-bold" data-price-final>—</span><span class="mono text-[11px] text-zinc-400 line-through" data-price-orig></span><span class="badge badge-accent hidden" data-price-badge></span></div><p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400" data-price-save>Enter original and Special Deals prices to preview.</p></div></div>' +
              '</div>'
            : '<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">' +
                '<div><label class="label" for="pf-price">Price (USD) *</label><div class="relative"><span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">$</span><input id="pf-price" name="price" class="input mono pl-6" inputmode="decimal" placeholder="0.00" value="' + (p.price_cents != null ? AP.dollars(p.price_cents) : '') + '"></div></div>' +
                '<div><label class="label" for="pf-discount">Discount %</label><input id="pf-discount" name="discountPercent" type="number" min="0" max="90" step="1" class="input mono" value="' + (p.discount_percent != null ? p.discount_percent : 0) + '"></div>' +
                '<div><label class="label">Live price preview</label><div class="rounded-[5px] border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"><div class="flex flex-wrap items-baseline gap-1.5"><span class="mono text-sm font-bold" data-price-final>—</span><span class="mono text-[11px] text-zinc-400 line-through" data-price-orig></span><span class="badge badge-accent hidden" data-price-badge></span></div><p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400" data-price-save>Enter a price to preview.</p></div></div>' +
              '</div>') +
          '<div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">' +
            '<div><label class="label" for="pf-format">Format</label><input id="pf-format" name="format" class="input" list="pf-format-list" maxlength="40" value="' + esc(p.format || 'KEY') + '"><datalist id="pf-format-list"><option value="KEY"><option value="ACCOUNT"><option value="SUBSCRIPTION"><option value="INVITE"><option value="LICENSE"></datalist></div>' +
            '<div><label class="label" for="pf-warranty">Warranty</label><input id="pf-warranty" name="warranty" class="input" list="pf-warranty-list" maxlength="40" value="' + esc(p.warranty || '30 Days') + '"><datalist id="pf-warranty-list"><option value="7 Days"><option value="30 Days"><option value="90 Days"><option value="180 Days"><option value="1 Year"><option value="Lifetime"></datalist></div>' +
            '<div><label class="label" for="pf-region">Region</label><input id="pf-region" name="region" class="input" maxlength="40" value="' + esc(p.region || 'Global') + '"></div>' +
            '<div><label class="label" for="pf-delivery">Delivery</label><input id="pf-delivery" name="delivery" class="input" maxlength="40" value="' + esc(p.delivery || 'Instant') + '"></div>' +
          '</div>' +
        '</div>' +
        // ----- Descriptions
        '<div class="border-t border-zinc-200 pt-4 dark:border-zinc-800">' +
          '<div class="mb-3"><label class="label" for="pf-short">Short description</label><textarea id="pf-short" name="shortDesc" class="input" rows="2" maxlength="600" placeholder="One or two sentences shown on product cards and search results.">' + esc(p.short_desc || '') + '</textarea></div>' +
          '<div class="flex flex-wrap items-center justify-between gap-2"><label class="label mb-0" for="pf-full">Full description</label><div class="inline-flex rounded-[5px] border border-zinc-200 p-0.5 dark:border-zinc-700" role="group" aria-label="Description editor mode"><button type="button" class="inline-flex h-7 items-center gap-1 rounded-[3px] px-2.5 text-[11px] font-semibold" data-desc-mode="text"><i data-lucide="align-left" class="h-3 w-3"></i>Text</button><button type="button" class="inline-flex h-7 items-center gap-1 rounded-[3px] px-2.5 text-[11px] font-semibold" data-desc-mode="code"><i data-lucide="code-2" class="h-3 w-3"></i>HTML / CSS / JS</button></div></div>' +
          '<textarea id="pf-full" name="fullDesc" class="input mono mt-1.5 text-[11.5px]" rows="7" placeholder="Detailed product description…" spellcheck="false">' + esc(p.full_desc || '') + '</textarea>' +
          '<p class="field-hint" data-desc-hint></p>' +
          '<div class="mt-2 hidden" data-desc-preview-wrap><p class="label">Live sandboxed preview</p><div data-desc-preview class="mt-1"></div></div>' +
        '</div>' +
        // ----- Flags / Special Deals settings
        '<div class="border-t border-zinc-200 pt-4 dark:border-zinc-800">' +
          (specialOnly
            ? '<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">' +
                '<div><label class="label" for="pf-status">Visibility</label><select id="pf-status" name="status" class="input"><option value="active" selected>Active — visible on Special Deals page</option><option value="inactive">Inactive — hidden from storefront</option></select></div>' +
                '<div><label class="label" for="pf-sort-order">Display order</label><input id="pf-sort-order" name="sortOrder" type="number" step="1" min="-100000" max="100000" class="input mono" value="0"><p class="field-hint">Lower numbers appear first. Featured deals are shown before standard deals.</p></div>' +
                '<div class="flex flex-wrap items-center gap-x-4 gap-y-2 sm:pt-5">' +
                  '<label class="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium"><input type="checkbox" name="isInstant" class="h-4 w-4 accent-[#c81e1e]" checked>Instant delivery</label>' +
                  '<label class="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium"><input type="checkbox" name="isFeatured" class="h-4 w-4 accent-[#c81e1e]">Featured — show at the top of Special Deals</label>' +
                '</div>' +
              '</div>'
            : '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
                '<div><label class="label" for="pf-status">Status</label><select id="pf-status" name="status" class="input"><option value="active"' + (p.is_active === false ? '' : ' selected') + '>Active — visible in storefront</option><option value="draft"' + (p.is_active === false ? ' selected' : '') + '>Draft — hidden from storefront</option></select></div>' +
                '<div class="flex flex-wrap items-center gap-x-4 gap-y-2 sm:pt-5">' +
                  '<label class="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium"><input type="checkbox" name="isInstant" class="h-4 w-4 accent-[#c81e1e]"' + (p.is_instant === false ? '' : ' checked') + '>Instant delivery</label>' +
                  '<label class="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium"><input type="checkbox" name="isPinned" class="h-4 w-4 accent-[#c81e1e]"' + (p.is_pinned ? ' checked' : '') + '>Pin as TOP</label>' +
                  '<label class="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium"><input type="checkbox" name="isFeatured" class="h-4 w-4 accent-[#c81e1e]"' + (p.is_featured ? ' checked' : '') + '>Featured</label>' +
                '</div>' +
              '</div>') +
        '</div>' +
        // ----- Warranty override
        '<div class="border-t border-zinc-200 pt-4 dark:border-zinc-800">' +
          '<div class="flex flex-wrap items-center justify-between gap-2"><div><p class="label mb-0">Warranty &amp; purchase instructions override</p><p class="mt-0.5 max-w-2xl text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">The Warranty field above sets this product\'s warranty duration and overrides the global warranty rule. Enable custom content to replace the global Warranty Settings copy for this product; empty fields fall back to the global value.</p></div></div>' +
          '<label class="mt-2 flex cursor-pointer items-start gap-2.5 rounded-[5px] border border-zinc-200 p-3 dark:border-zinc-700"><input type="checkbox" id="pf-wc-enabled" name="warrantyCustomEnabled" class="mt-0.5 h-4 w-4 accent-[#c81e1e]"' + (p.warranty_custom_enabled ? ' checked' : '') + '><span><span class="block text-xs font-semibold">Use custom warranty content for this product</span><span class="mt-0.5 block text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">Off: global Warranty Settings are used. On: filled fields below override the global text; empty fields still fall back to global.</span></span></label>' +
          '<div class="mt-3 space-y-3" data-wc-fields>' +
            '<div><label class="label" for="pf-wc-heading">Custom heading</label><input id="pf-wc-heading" name="warrantyHeading" class="input" maxlength="160" placeholder="Falls back to global heading" value="' + esc(p.warranty_heading || '') + '"></div>' +
            '<div><label class="label" for="pf-wc-message">Custom warranty message</label><textarea id="pf-wc-message" name="warrantyMessage" class="input" rows="3" maxlength="2000" placeholder="Falls back to global warranty message">' + esc(p.warranty_message || '') + '</textarea></div>' +
            '<div><label class="label" for="pf-wc-instr">Warranty instructions</label><textarea id="pf-wc-instr" name="warrantyInstructions" class="input" rows="2" maxlength="2000" placeholder="Optional product-specific steps shown in the warranty block">' + esc(p.warranty_instructions || '') + '</textarea></div>' +
            '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
              '<div><label class="label" for="pf-wc-key">Key security instructions</label><textarea id="pf-wc-key" name="warrantyKeySecurity" class="input" rows="2" maxlength="1000" placeholder="Falls back to global key security instructions">' + esc(p.warranty_key_security || '') + '</textarea></div>' +
              '<div><label class="label" for="pf-wc-repl">Replacement instructions</label><textarea id="pf-wc-repl" name="warrantyReplacement" class="input" rows="2" maxlength="1000" placeholder="Falls back to global replacement instructions">' + esc(p.warranty_replacement || '') + '</textarea></div>' +
            '</div>' +
            '<p class="field-hint">Placeholders: <span class="mono">{product_name}</span>, <span class="mono">{warranty_duration}</span>, <span class="mono">{warranty_expiry}</span>, <span class="mono">{purchase_date}</span>, <span class="mono">{customer_name}</span>, <span class="mono">{support_email}</span>. Expiry is always calculated from each order\'s actual purchase date.</p>' +
          '</div>' +
        '</div>' +
        // ----- Initial keys
        (isEdit ? '' :
          '<div class="border-t border-zinc-200 pt-4 dark:border-zinc-800">' +
            '<div class="flex flex-wrap items-center justify-between gap-2"><label class="label mb-0" for="pf-keys">Initial keys <span class="font-normal normal-case text-zinc-400">(optional — one per line)</span></label><span class="badge badge-info" data-keys-count>0 keys ready</span></div>' +
            '<textarea id="pf-keys" name="initialKeys" class="input mono mt-1.5 text-[11.5px]" rows="4" placeholder="XXXXX-XXXXX-XXXXX-XXXXX&#10;YYYYY-YYYYY-YYYYY-YYYYY" spellcheck="false"></textarea>' +
            '<div class="mt-2 flex flex-wrap items-center gap-2"><button type="button" class="btn btn-secondary btn-sm" data-keys-upload><i data-lucide="upload"></i>Upload TXT / CSV</button><input type="file" accept=".txt,.csv,text/plain,text/csv" class="sr-only" data-keys-file tabindex="-1"><span class="text-[11px] text-zinc-500 dark:text-zinc-400">Duplicates are skipped. Keys stay hidden until purchased.</span></div>' +
          '</div>') +
        '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
        '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between">' +
          '<p class="text-[11px] text-zinc-500 dark:text-zinc-400">' + (specialOnly ? 'Creates a Special Deals-only product with its own keys and warranty. It will not appear in the normal Marketplace.' : (isEdit ? 'Changes go live immediately when the product is active.' : 'You can add more keys anytime from Manage Keys.')) + '</p>' +
          '<div class="flex flex-col-reverse gap-2 sm:flex-row"><button type="button" class="btn btn-secondary" data-modal-close>Cancel</button><button type="submit" class="btn btn-primary" data-save><i data-lucide="save"></i>' + (specialOnly ? 'Create Special Product' : (isEdit ? 'Save changes' : 'Create product')) + '</button></div>' +
        '</div>' +
      '</form>';

    function snapshot(form) {
      const v = (n) => { const el = form.querySelector('[name="' + n + '"]'); return el ? (el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value) : ''; };
      return ['name', 'slug', 'categoryId', 'subcategoryId', 'newCategoryName', 'newSubcategoryName', 'imageUrl', 'emoji', 'price', 'discountPercent', 'dealPrice', 'discountBadge', 'sortOrder', 'format', 'warranty', 'region', 'delivery', 'shortDesc', 'fullDesc', 'status', 'isInstant', 'isPinned', 'isFeatured', 'warrantyCustomEnabled', 'warrantyHeading', 'warrantyMessage', 'warrantyInstructions', 'warrantyKeySecurity', 'warrantyReplacement', 'initialKeys'].map(v).join('\u0001') + '|' + state.descIsCode + '|' + state.imageUrl;
    }

    AP.modal({
      title: specialOnly ? 'Create New Special Product' : (isEdit ? 'Edit product' : 'Add product'),
      subtitle: specialOnly
        ? 'Create a brand-new product for the Special Deals page only. It will not be added to the normal Marketplace.'
        : (isEdit ? 'Editing <span class="mono font-semibold">' + esc(p.slug) + '</span>' : 'Create a new listing. You can add keys now or later from Manage Keys.'),
      size: 'max-w-3xl',
      body: body,
      beforeClose: async function () {
        if (state.saving) return false;
        const form = document.querySelector('[data-product-form]');
        if (!form) return true;
        if (snapshot(form) === state.initial) return true;
        return await AP.confirm({ title: 'Discard unsaved changes?', message: 'You have unsaved changes to this product. Closing now will lose them.', confirmText: 'Discard changes', cancelText: 'Keep editing', danger: true });
      },
      onMount({ body: b, close }) {
        const form = b.querySelector('[data-product-form]');
        const errBox = form.querySelector('[data-form-error]');
        const nameEl = form.querySelector('[name="name"]'), slugEl = form.querySelector('[name="slug"]');
        const catEl = form.querySelector('[name="categoryId"]'), subEl = form.querySelector('[name="subcategoryId"]');
        const newCatWrap = form.querySelector('[data-new-cat-wrap]'), newSubWrap = form.querySelector('[data-new-sub-wrap]');
        const newCatEl = form.querySelector('[name="newCategoryName"]'), newSubEl = form.querySelector('[name="newSubcategoryName"]');
        const imgUrlEl = form.querySelector('[name="imageUrl"]'), emojiEl = form.querySelector('[name="emoji"]'), imgPrev = form.querySelector('[data-img-preview]');
        const imgFile = form.querySelector('[data-img-file]'), keysEl = form.querySelector('[name="initialKeys"]');
        const keysCount = form.querySelector('[data-keys-count]'), keysFile = form.querySelector('[data-keys-file]');
        const priceEl = form.querySelector('[name="price"]'), discEl = form.querySelector('[name="discountPercent"]');
        const dealPriceEl = form.querySelector('[name="dealPrice"]'), dealBadgeEl = form.querySelector('[name="discountBadge"]');
        const fullEl = form.querySelector('[name="fullDesc"]'), descHint = form.querySelector('[data-desc-hint]'), descPrevWrap = form.querySelector('[data-desc-preview-wrap]'), descPrev = form.querySelector('[data-desc-preview]');
        const wcChk = form.querySelector('[name="warrantyCustomEnabled"]'), wcFields = form.querySelector('[data-wc-fields]');
        function paintWc() { if (!wcChk || !wcFields) return; wcFields.classList.toggle('opacity-55', !wcChk.checked); }
        if (wcChk) wcChk.addEventListener('change', paintWc);

        function paintImage() {
          state.imageUrl = imgUrlEl.value.trim();
          if (state.imageUrl && (/^(https?:\/\/|\/uploads\/)/i.test(state.imageUrl))) {
            imgPrev.innerHTML = '<img src="' + esc(state.imageUrl) + '" alt="" class="h-full w-full object-cover">';
          } else {
            imgPrev.innerHTML = '<span aria-hidden="true">' + esc(emojiEl.value.trim() || '📦') + '</span>';
          }
          paintSlugPreview();
        }
        function paintSlugPreview() {
          const sp = form.querySelector('[data-slug-preview]');
          if (!sp) return;
          const cat = (categories || []).find((c) => c.id === Number(catEl.value));
          const cslug = cat ? cat.slug : (catEl.value === '__new__' ? slugify(newCatEl.value) || 'category' : 'category');
          let sslug = '';
          if (subEl.value === '__new__') sslug = slugify(newSubEl.value);
          else if (subEl.value) { const s = cat && cat.subcategories.find((x) => x.id === Number(subEl.value)); sslug = s ? s.slug : ''; }
          const slug = slugEl.value.trim() || slugify(nameEl.value) || 'product-slug';
          sp.innerHTML = '/<wbr>' + esc(cslug) + (sslug ? '/<wbr>' + esc(sslug) : '') + '/<wbr>' + esc(slug);
        }
        function paintSubs() {
          const prev = subEl.value;
          const keep = (categories || []).some((c) => c.id === Number(catEl.value) && c.subcategories.some((s) => s.id === Number(prev)));
          subEl.innerHTML = subOptions(categories, catEl.value, keep ? prev : (isEdit && p.subcategory_id ? p.subcategory_id : null), true);
          if (isEdit && Number(catEl.value) !== Number(p.category_id)) subEl.value = '';
          newSubWrap.classList.toggle('hidden', subEl.value !== '__new__');
        }
        function paintPrice() {
          const raw = priceEl.value.trim().replace(/[$,\s]/g, '');
          const finalEl = form.querySelector('[data-price-final]'), origEl = form.querySelector('[data-price-orig]'), badge = form.querySelector('[data-price-badge]'), saveEl = form.querySelector('[data-price-save]');
          if (specialOnly) {
            const dealRaw = dealPriceEl ? dealPriceEl.value.trim().replace(/[$,\s]/g, '') : '';
            const badgeRaw = dealBadgeEl ? dealBadgeEl.value.trim() : '';
            if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
              finalEl.textContent = '—'; origEl.textContent = ''; badge.classList.add('hidden'); saveEl.textContent = 'Enter a valid original price (e.g. 19.99).';
              return;
            }
            const origCents = Math.round(Number(raw) * 100);
            origEl.textContent = AP.money(origCents); origEl.classList.remove('hidden');
            if (!/^\d+(\.\d{1,2})?$/.test(dealRaw) || Number(dealRaw) <= 0) {
              finalEl.textContent = '—'; badge.classList.add('hidden'); saveEl.textContent = 'Enter a valid Special Deals selling price.';
              return;
            }
            const dealCents = Math.round(Number(dealRaw) * 100);
            finalEl.textContent = AP.money(dealCents);
            const pct = origCents > 0 && dealCents < origCents ? Math.max(1, Math.round(((origCents - dealCents) * 100) / origCents)) : 0;
            badge.textContent = badgeRaw || (pct > 0 ? pct + '% OFF' : 'SPECIAL DEAL'); badge.classList.remove('hidden');
            saveEl.textContent = dealCents > origCents
              ? 'Special Deals price cannot exceed the original price.'
              : (pct > 0 ? 'Customers save ' + AP.money(origCents - dealCents) + ' per unit.' : 'No discount applied.');
            return;
          }
          const disc = Math.max(0, Math.min(90, parseInt(discEl.value, 10) || 0));
          if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
            finalEl.textContent = '—'; origEl.textContent = ''; badge.classList.add('hidden'); saveEl.textContent = 'Enter a valid price (e.g. 12.99).';
            return;
          }
          const cents = Math.round(Number(raw) * 100);
          const finalCents = Math.round(cents * (100 - disc) / 100);
          finalEl.textContent = AP.money(finalCents);
          origEl.textContent = disc > 0 ? AP.money(cents) : '';
          origEl.classList.toggle('hidden', disc <= 0);
          badge.textContent = disc + '% OFF'; badge.classList.toggle('hidden', disc <= 0);
          saveEl.textContent = disc > 0 ? 'Customers save ' + AP.money(cents - finalCents) + ' per unit.' : 'No discount applied.';
        }
        function paintKeysCount() {
          if (!keysEl || !keysCount) return;
          const set = new Set(keysEl.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
          keysCount.textContent = set.size + ' key' + (set.size === 1 ? '' : 's') + ' ready';
          keysCount.className = 'badge ' + (set.size > 0 ? 'badge-success' : 'badge');
        }
        let descTimer = null;
        function paintDescMode() {
          form.querySelectorAll('[data-desc-mode]').forEach((b) => {
            const on = (b.getAttribute('data-desc-mode') === 'code') === state.descIsCode;
            b.className = 'inline-flex h-7 items-center gap-1 rounded-[3px] px-2.5 text-[11px] font-semibold ' + (on ? 'bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800');
          });
          if (state.descIsCode) {
            fullEl.classList.add('mono'); descHint.innerHTML = 'Rendered inside a sandboxed iframe on the product page. Inline scripts run, but cannot access your site, cookies or session.';
            descPrevWrap.classList.remove('hidden');
            descPrev.innerHTML = AP.codeIframe(fullEl.value || '<p style="color:#71717a">Nothing to preview yet…</p>', 'Description preview', { id: 'pm-desc-preview', height: 160 });
          } else {
            descHint.textContent = 'Plain text. Blank lines create new paragraphs.';
            descPrevWrap.classList.add('hidden'); descPrev.innerHTML = '';
          }
        }
        form.querySelectorAll('[data-desc-mode]').forEach((b) => b.addEventListener('click', () => {
          state.descIsCode = b.getAttribute('data-desc-mode') === 'code'; paintDescMode();
        }));
        fullEl.addEventListener('input', () => {
          if (!state.descIsCode) return;
          clearTimeout(descTimer);
          descTimer = setTimeout(() => { if (state.descIsCode) descPrev.innerHTML = AP.codeIframe(fullEl.value || '<p style="color:#71717a">Nothing to preview yet…</p>', 'Description preview', { id: 'pm-desc-preview', height: 160 }); }, 500);
        });
        nameEl.addEventListener('input', () => { if (!isEdit && !state.slugTouched) slugEl.value = slugify(nameEl.value); paintSlugPreview(); });
        slugEl.addEventListener('input', () => { state.slugTouched = true; paintSlugPreview(); });
        catEl.addEventListener('change', () => {
          const isNew = catEl.value === '__new__';
          newCatWrap.classList.toggle('hidden', !isNew);
          if (isNew) newCatEl.focus();
          paintSubs(); paintSlugPreview();
        });
        subEl.addEventListener('change', () => { newSubWrap.classList.toggle('hidden', subEl.value !== '__new__'); if (subEl.value === '__new__') newSubEl.focus(); paintSlugPreview(); });
        newCatEl.addEventListener('input', paintSlugPreview); newSubEl.addEventListener('input', paintSlugPreview);
        imgUrlEl.addEventListener('input', paintImage); emojiEl.addEventListener('input', paintImage);
        form.querySelector('[data-img-remove]').addEventListener('click', () => { imgUrlEl.value = ''; state.imageUrl = ''; paintImage(); });
        form.querySelector('[data-img-upload]').addEventListener('click', () => imgFile.click());
        imgFile.addEventListener('change', async () => {
          const f = imgFile.files && imgFile.files[0]; if (!f) return;
          const btn = form.querySelector('[data-img-upload]'); const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Uploading';
          try {
            const r = await AP.admin.uploadFile(f, 'image');
            imgUrlEl.value = r.url; imgUrlEl.dispatchEvent(new Event('input'));
            AP.toast('Image uploaded.');
          } catch (e) { errBox.className = 'alert alert-danger'; errBox.innerHTML = '<i data-lucide="alert-circle" class="mt-px h-4 w-4 shrink-0"></i><span>' + esc(e.message) + '</span>'; AP.icons(); }
          btn.disabled = false; btn.innerHTML = old; AP.icons(); imgFile.value = '';
        });
        priceEl.addEventListener('input', paintPrice);
        if (discEl) discEl.addEventListener('input', paintPrice);
        if (dealPriceEl) dealPriceEl.addEventListener('input', paintPrice);
        if (dealBadgeEl) dealBadgeEl.addEventListener('input', paintPrice);
        if (keysEl) {
          keysEl.addEventListener('input', paintKeysCount);
          form.querySelector('[data-keys-upload]').addEventListener('click', () => keysFile.click());
          keysFile.addEventListener('change', async () => {
            const f = keysFile.files && keysFile.files[0]; if (!f) return;
            const btn = form.querySelector('[data-keys-upload]'); const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Reading';
            try {
              const r = await AP.admin.uploadFile(f, 'keys');
              const existing = keysEl.value.trim();
              const merged = new Set((existing ? existing.split(/\r?\n/) : []).map((s) => s.trim()).filter(Boolean));
              (r.keys || []).forEach((k) => merged.add(k));
              keysEl.value = Array.from(merged).join('\n'); paintKeysCount();
              AP.toast('Loaded ' + (r.count || 0) + ' key(s)' + (r.skipped ? ' (' + r.skipped + ' duplicates skipped)' : '') + '.');
            } catch (e) { errBox.className = 'alert alert-danger'; errBox.innerHTML = '<i data-lucide="alert-circle" class="mt-px h-4 w-4 shrink-0"></i><span>' + esc(e.message) + '</span>'; AP.icons(); }
            btn.disabled = false; btn.innerHTML = old; AP.icons(); keysFile.value = '';
          });
        }
        // init
        paintSubs(); paintImage(); paintPrice(); paintKeysCount(); paintDescMode(); paintWc();
        state.initial = snapshot(form);

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (state.saving) return;
          errBox.classList.add('hidden');
          const val = (n) => { const el = form.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : ''; };
          const chk = (n) => { const el = form.querySelector('[name="' + n + '"]'); return !!(el && el.checked); };
          const name = val('name');
          if (name.length < 3) { AP.admin.formError(form, 'Product name must be at least 3 characters.'); nameEl.focus(); return; }
          if (!catEl.value) { AP.admin.formError(form, 'Choose a category or create a new one.'); catEl.focus(); return; }
          if (catEl.value === '__new__' && val('newCategoryName').length < 2) { AP.admin.formError(form, 'Enter a name for the new category.'); newCatEl.focus(); return; }
          if (subEl.value === '__new__' && val('newSubcategoryName').length < 2) { AP.admin.formError(form, 'Enter a name for the new subcategory.'); newSubEl.focus(); return; }
          const price = val('price');
          if (!/^\d+(\.\d{1,2})?$/.test(price.replace(/[$,\s]/g, '')) || Number(price.replace(/[$,\s]/g, '')) <= 0) { AP.admin.formError(form, specialOnly ? 'Enter a valid original price greater than 0 (max 2 decimals).' : 'Enter a valid price greater than 0 (max 2 decimals).'); priceEl.focus(); return; }
          if (specialOnly) {
            const dealPrice = val('dealPrice');
            if (!/^\d+(\.\d{1,2})?$/.test(dealPrice.replace(/[$,\s]/g, '')) || Number(dealPrice.replace(/[$,\s]/g, '')) <= 0) { AP.admin.formError(form, 'Enter a valid Special Deals selling price greater than 0 (max 2 decimals).'); if (dealPriceEl) dealPriceEl.focus(); return; }
            if (Math.round(Number(dealPrice.replace(/[$,\s]/g, '')) * 100) > Math.round(Number(price.replace(/[$,\s]/g, '')) * 100)) { AP.admin.formError(form, 'Special Deals selling price cannot exceed the original price.'); if (dealPriceEl) dealPriceEl.focus(); return; }
          }
          if (state.imageUrl && !/^(https?:\/\/|\/uploads\/)/i.test(state.imageUrl)) { AP.admin.formError(form, 'Image URL must start with http(s):// or be an uploaded /uploads/ file.'); imgUrlEl.focus(); return; }
          const isActiveStatus = val('status') === 'active';
          const payload = {
            name: name, slug: val('slug') || slugify(name), price: price, discountPercent: specialOnly ? 0 : (parseInt(val('discountPercent'), 10) || 0),
            emoji: val('emoji') || '📦', imageUrl: state.imageUrl, shortDesc: val('shortDesc'), fullDesc: fullEl.value,
            descIsCode: state.descIsCode, format: val('format') || 'KEY', warranty: val('warranty') || '30 Days',
            region: val('region') || 'Global', delivery: val('delivery') || 'Instant',
            isInstant: chk('isInstant'), isPinned: specialOnly ? false : chk('isPinned'), isFeatured: chk('isFeatured'), isActive: isActiveStatus,
            warrantyCustomEnabled: chk('warrantyCustomEnabled'),
            warrantyHeading: val('warrantyHeading'), warrantyMessage: val('warrantyMessage'), warrantyInstructions: val('warrantyInstructions'),
            warrantyKeySecurity: val('warrantyKeySecurity'), warrantyReplacement: val('warrantyReplacement')
          };
          if (specialOnly) {
            payload.mode = 'new';
            payload.dealPrice = val('dealPrice');
            payload.discountBadge = val('discountBadge');
            payload.sortOrder = val('sortOrder') === '' ? 0 : Number(val('sortOrder'));
            payload.active = isActiveStatus;
          }
          if (catEl.value === '__new__') payload.categoryName = val('newCategoryName'); else payload.categoryId = Number(catEl.value);
          if (subEl.value === '__new__') payload.subcategoryName = val('newSubcategoryName'); else if (subEl.value) payload.subcategoryId = Number(subEl.value);
          if (!isEdit && keysEl) payload.initialKeys = keysEl.value;
          const btn = form.querySelector('[data-save]'); const old = btn.innerHTML;
          state.saving = true; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Saving';
          try {
            const r = isEdit
              ? await AP.api('/admin/products/' + p.id, { method: 'PUT', body: payload })
              : specialOnly
                ? await AP.api('/admin/deals', { method: 'POST', body: payload })
                : await AP.api('/admin/products', { method: 'POST', body: payload });
            state.saving = false; state.initial = snapshot(form);
            AP.toast(r.message || (isEdit ? 'Product updated.' : 'Product created.' + (r.keys_added ? ' ' + r.keys_added + ' key(s) added.' : '')));
            close();
            if (typeof onDone === 'function') onDone(r.product || r.deal);
          } catch (err) {
            state.saving = false; btn.disabled = false; btn.innerHTML = old; AP.icons();
            AP.admin.formError(form, err.message || 'Could not save product.');
          }
        });
      }
    });
  };

  // ======================= PRODUCTS VIEW =======================
  async function productsView(ctx) {
    const q = ctx.query || {};
    const params = new URLSearchParams();
    ['search', 'category', 'subcategory', 'status', 'stock', 'sort', 'page'].forEach((k) => { if (q[k]) params.set(k, q[k]); });
    const [res, catsRes] = await Promise.all([AP.api('/admin/products?' + params.toString()), AP.api('/admin/categories')]);
    const products = res.products || [], stats = res.stats || {}, cats = catsRes.categories || [], pg = res.pagination;
    AP.state.categories = cats;
    const selCat = q.category || 'ALL', selSub = q.subcategory || 'ALL', selStatus = q.status || 'ALL', selStock = q.stock || 'ALL', selSort = q.sort || 'default';
    const activeCat = cats.find((c) => c.slug === selCat);
    const subOpts = '<option value="ALL">All subcategories</option>' + (activeCat ? activeCat.subcategories.map((s) => '<option value="' + esc(s.slug) + '"' + (selSub === s.slug ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') : '');
    const hasFilters = !!(q.search || (selCat !== 'ALL') || (selSub !== 'ALL') || selStatus !== 'ALL' || selStock !== 'ALL' || (selSort !== 'default'));

    const kpis =
      '<div class="grid grid-cols-2 gap-3 xl:grid-cols-4">' +
        AP.admin.stat('Products', String(stats.total_products || 0), '<span class="mono font-semibold">' + (stats.active_products || 0) + '</span> active &middot; <span class="mono font-semibold">' + (stats.inactive_products || 0) + '</span> draft', 'package', { tone: 'text-[#c81e1e]' }) +
        AP.admin.stat('Unsold keys', String(stats.unsold_keys || 0), 'Ready to sell &middot; <span class="mono font-semibold">' + (stats.hold_keys || 0) + '</span> on hold &middot; <span class="mono font-semibold">' + (stats.sold_keys || 0) + '</span> sold', 'key-round', { tone: 'text-emerald-600 dark:text-emerald-400' }) +
        AP.admin.stat('Stock alerts', String((stats.out_of_stock || 0) + (stats.low_stock || 0)), '<span class="mono font-semibold text-[#c81e1e]">' + (stats.out_of_stock || 0) + '</span> out of stock &middot; <span class="mono font-semibold text-amber-700 dark:text-amber-300">' + (stats.low_stock || 0) + '</span> low (≤ 2)', 'triangle-alert', { tone: 'text-amber-600 dark:text-amber-400' }) +
        AP.admin.stat('Inventory value', AP.money(stats.inventory_value_cents || 0), 'Unsold keys at current sale price', 'coins', { tone: 'text-zinc-500' }) +
      '</div>';

    function rowHtml(p, idx, totalOnPage) {
      const stockBadge = p.stock <= 0 ? '<span class="badge badge-danger">Out of stock</span>' : p.stock <= 2 ? '<span class="badge badge-warn">Low &middot; ' + p.stock + ' left</span>' : '<span class="badge badge-success">' + p.stock + ' in stock</span>';
      const reorderBtn = (dir, icon, label, dis) => '<button type="button" class="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-zinc-200 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-35 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100" data-reorder="' + dir + '" data-id="' + p.id + '" title="' + label + '" aria-label="' + label + ' — ' + esc(p.name) + '"' + (dis ? ' disabled' : '') + '><i data-lucide="' + icon + '" class="h-3.5 w-3.5"></i></button>';
      return '<div class="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-3 py-3 transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40 sm:px-4" data-product-row="' + p.id + '">' +
        '<input type="checkbox" class="h-4 w-4 shrink-0 accent-[#c81e1e]" data-row-check value="' + p.id + '" aria-label="Select ' + esc(p.name) + '">' +
        '<span class="mono w-7 shrink-0 text-center text-[10.5px] font-bold text-zinc-400" title="Sort rank">#' + (p.sort_order != null ? p.sort_order + 1 : idx + 1) + '</span>' +
        AP.admin.thumb(p, 'w-10 h-10 rounded-[6px] text-lg') +
        '<div class="min-w-0 flex-1 basis-[190px]">' +
          '<div class="flex flex-wrap items-center gap-1.5"><a href="' + esc(p.path) + '" target="_blank" rel="noopener" class="truncate text-[13px] font-semibold text-zinc-900 hover:text-[#c81e1e] dark:text-zinc-100 dark:hover:text-rose-300">' + esc(p.name) + '</a>' + (p.is_pinned ? '<span class="badge badge-dark">TOP</span>' : '') + (p.is_featured ? '<span class="badge badge-info">Featured</span>' : '') + '</div>' +
          '<p class="mt-0.5 truncate text-[10.5px] text-zinc-500 dark:text-zinc-400"><span class="mono">' + esc(p.slug) + '</span> &middot; ' + esc(p.category) + (p.subcategory ? ' &rsaquo; ' + esc(p.subcategory) : '') + (p.hold_count ? ' &middot; ' + p.hold_count + ' on hold' : '') + '</p>' +
          '<div class="mt-1 flex flex-wrap items-center gap-1.5 sm:hidden">' + stockBadge + '<span class="mono text-[11px] font-bold">' + esc(AP.money(p.final_cents)) + '</span>' + (p.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge">Draft</span>') + '</div>' +
        '</div>' +
        '<div class="hidden w-[104px] shrink-0 sm:block">' + stockBadge + '</div>' +
        '<div class="hidden w-[86px] shrink-0 text-right sm:block"><p class="mono text-xs font-bold text-zinc-900 dark:text-zinc-100">' + esc(AP.money(p.final_cents)) + '</p>' + (p.discount_percent > 0 ? '<p class="mono text-[10px] text-zinc-400 line-through">' + esc(AP.money(p.price_cents)) + '</p>' : '') + '</div>' +
        '<div class="hidden w-[64px] shrink-0 md:block">' + (p.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge">Draft</span>') + '</div>' +
        '<div class="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">' +
          '<div class="flex items-center gap-0.5" role="group" aria-label="Reorder ' + esc(p.name) + '">' + reorderBtn('top', 'chevrons-up', 'Move to top', idx === 0) + reorderBtn('up', 'arrow-up', 'Move up', idx === 0) + reorderBtn('down', 'arrow-down', 'Move down', idx === totalOnPage - 1) + reorderBtn('bottom', 'chevrons-down', 'Move to bottom', idx === totalOnPage - 1) + '</div>' +
          '<a href="' + esc(p.path) + '" target="_blank" rel="noopener" class="btn btn-secondary btn-sm" title="View product page" aria-label="View ' + esc(p.name) + ' in storefront"><i data-lucide="external-link"></i><span class="hidden lg:inline">View</span></a>' +
          '<button type="button" class="btn btn-primary btn-sm" data-keys="' + p.id + '" data-keys-name="' + esc(p.name) + '"><i data-lucide="key-round"></i>Keys</button>' +
          '<button type="button" class="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-[#c81e1e] transition-colors hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50" data-edit="' + p.id + '" aria-label="Edit ' + esc(p.name) + '"><i data-lucide="pencil" class="h-3.5 w-3.5"></i>Edit</button>' +
        '</div>' +
      '</div>';
    }

    const rowsHtml = products.length
      ? products.map((p, i) => rowHtml(p, i, products.length)).join('')
      : '<div class="px-4">' + AP.admin.empty(hasFilters ? 'No products match these filters' : 'No products yet', hasFilters ? 'Try a different search or clear the filters to see every listing.' : 'Create your first listing, then add keys to start selling.', 'package-search') + (hasFilters ? '<div class="pb-6 text-center"><button type="button" class="btn btn-secondary" data-clear-filters><i data-lucide="rotate-ccw"></i>Clear filters</button></div>' : '<div class="pb-6 text-center"><button type="button" class="btn btn-primary" data-add-product><i data-lucide="plus"></i>Add product</button></div>') + '</div>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Products & Keys', 'Manage listings, pricing, descriptions and key inventory. Order here controls the default storefront ranking.', '<a href="/admin/categories" data-link class="btn btn-secondary"><i data-lucide="folder-tree"></i>Categories</a><button type="button" class="btn btn-primary" data-add-product><i data-lucide="plus"></i>Add product</button>') +
        kpis +
        '<form class="card p-3 sm:p-4" data-product-filters novalidate>' +
          '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">' +
            '<div class="lg:col-span-4"><label class="label" for="fl-search">Search</label><div class="relative"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="fl-search" name="search" class="input pl-8" placeholder="Name, slug or category…" value="' + esc(q.search || '') + '"></div></div>' +
            '<div class="lg:col-span-2"><label class="label" for="fl-cat">Category</label><select id="fl-cat" name="category" class="input"><option value="ALL">All categories</option>' + cats.map((c) => '<option value="' + esc(c.slug) + '"' + (selCat === c.slug ? ' selected' : '') + '>' + esc(c.name) + ' (' + c.product_count + ')</option>').join('') + '</select></div>' +
            '<div class="lg:col-span-2"><label class="label" for="fl-sub">Subcategory</label><select id="fl-sub" name="subcategory" class="input">' + subOpts + '</select></div>' +
            '<div class="lg:col-span-2"><label class="label" for="fl-status">Status</label><select id="fl-status" name="status" class="input"><option value="ALL"' + (selStatus === 'ALL' ? ' selected' : '') + '>All statuses</option><option value="active"' + (selStatus === 'active' ? ' selected' : '') + '>Active</option><option value="inactive"' + (selStatus === 'inactive' ? ' selected' : '') + '>Draft</option></select></div>' +
            '<div class="lg:col-span-2"><label class="label" for="fl-stock">Stock</label><select id="fl-stock" name="stock" class="input"><option value="ALL"' + (selStock === 'ALL' ? ' selected' : '') + '>Any stock</option><option value="out"' + (selStock === 'out' ? ' selected' : '') + '>Out of stock</option><option value="low"' + (selStock === 'low' ? ' selected' : '') + '>Low (1–2 left)</option></select></div>' +
            '<div class="sm:col-span-2 lg:col-span-4"><label class="label" for="fl-sort">Sort</label><select id="fl-sort" name="sort" class="input">' + [['default', 'Default (storefront order)'], ['newest', 'Newest first'], ['stock_asc', 'Stock: low to high'], ['stock_desc', 'Stock: high to low'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['name', 'Name A–Z']].map((o) => '<option value="' + o[0] + '"' + (selSort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>' +
            '<div class="flex items-end gap-2 sm:col-span-2 lg:col-span-4"><button type="submit" class="btn btn-primary flex-1 sm:flex-none"><i data-lucide="filter"></i>Apply filters</button>' + (hasFilters ? '<button type="button" class="btn btn-secondary" data-clear-filters><i data-lucide="rotate-ccw"></i>Clear</button>' : '') + '</div>' +
          '</div>' +
        '</form>' +
        '<section class="card overflow-hidden">' +
          '<div class="hidden items-center gap-3 border-b border-zinc-200 bg-zinc-50/70 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 sm:flex sm:px-4" aria-hidden="true">' +
            '<input type="checkbox" class="h-4 w-4 accent-[#c81e1e]" data-check-all aria-label="Select all products on this page">' +
            '<span class="w-7 text-center">Rank</span><span class="w-10"></span><span class="min-w-0 flex-1">Product</span><span class="hidden w-[104px] shrink-0 sm:block">Stock</span><span class="hidden w-[86px] shrink-0 text-right sm:block">Price</span><span class="hidden w-[64px] shrink-0 md:block">Status</span><span class="ml-auto">Order &amp; actions</span>' +
          '</div>' +
          '<div class="hidden items-center justify-between gap-3 border-b border-zinc-200 bg-[#18181b] px-3 py-2 text-xs text-white dark:border-zinc-700 sm:px-4" data-bulk-bar>' +
            '<p class="font-semibold"><span class="mono" data-bulk-count>0</span> selected</p>' +
            '<div class="flex flex-wrap items-center gap-1.5"><button type="button" class="inline-flex h-7 items-center gap-1 rounded-[4px] border border-zinc-600 px-2 text-[11px] font-semibold hover:bg-zinc-800" data-bulk-action="activate"><i data-lucide="eye" class="h-3 w-3"></i>Activate</button><button type="button" class="inline-flex h-7 items-center gap-1 rounded-[4px] border border-zinc-600 px-2 text-[11px] font-semibold hover:bg-zinc-800" data-bulk-action="deactivate"><i data-lucide="eye-off" class="h-3 w-3"></i>Deactivate</button><button type="button" class="inline-flex h-7 items-center gap-1 rounded-[4px] px-2 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white" data-bulk-clear>Clear</button></div>' +
          '</div>' +
          '<div class="divide-y divide-zinc-100 dark:divide-zinc-800" data-product-rows>' + rowsHtml + '</div>' +
          (pg && pg.total > 0 ? '<div class="border-t border-zinc-200 px-3 py-3 dark:border-zinc-800 sm:px-4">' + AP.pager(pg) + '</div>' : '') +
        '</section>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'products', title: 'Products & Keys', docTitle: 'Products & Keys — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const filterForm = main.querySelector('[data-product-filters]');
        function applyFilters(patch) {
          const fd = new FormData(filterForm);
          const next = { search: null, category: null, subcategory: null, status: null, stock: null, sort: null };
          for (const [k, v] of fd.entries()) {
            const val = String(v).trim();
            if (!val) continue;
            if (k === 'category' || k === 'subcategory' || k === 'status' || k === 'stock') { if (val !== 'ALL') next[k] = val; }
            else if (k === 'sort') { if (val !== 'default') next[k] = val; }
            else next[k] = val;
          }
          return AP.setQuery(Object.assign(next, patch || {}));
        }
        filterForm.addEventListener('submit', (e) => { e.preventDefault(); applyFilters(); });
        filterForm.querySelector('[name="category"]').addEventListener('change', () => { filterForm.querySelector('[name="subcategory"]').value = 'ALL'; applyFilters(); });
        filterForm.querySelector('[name="status"]').addEventListener('change', () => applyFilters());
        filterForm.querySelector('[name="stock"]').addEventListener('change', () => applyFilters());
        filterForm.querySelector('[name="sort"]').addEventListener('change', () => applyFilters());
        main.querySelectorAll('[data-clear-filters]').forEach((b) => b.addEventListener('click', () => AP.setQuery({ search: null, category: null, subcategory: null, status: null, stock: null, sort: null })));

        // Add product
        function openAdd() {
          const cleanUrl = new URL(location.href); cleanUrl.searchParams.delete('new'); history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search);
          AP.admin.openProductModal(null, cats, () => AP.admin.reload());
        }
        main.querySelectorAll('[data-add-product]').forEach((b) => b.addEventListener('click', openAdd));

        // Selection + bulk bar
        const bulkBar = main.querySelector('[data-bulk-bar]');
        const checkAll = main.querySelector('[data-check-all]');
        const rowChecks = () => Array.from(main.querySelectorAll('[data-row-check]'));
        const selectedIds = () => rowChecks().filter((c) => c.checked).map((c) => Number(c.value));
        function paintBulk() {
          const ids = selectedIds();
          if (ids.length) { bulkBar.classList.remove('hidden'); bulkBar.classList.add('flex'); } else { bulkBar.classList.add('hidden'); bulkBar.classList.remove('flex'); }
          const cnt = bulkBar.querySelector('[data-bulk-count]'); if (cnt) cnt.textContent = String(ids.length);
          if (checkAll) { checkAll.checked = ids.length > 0 && ids.length === rowChecks().length; checkAll.indeterminate = ids.length > 0 && ids.length < rowChecks().length; }
        }
        if (checkAll) checkAll.addEventListener('change', () => { rowChecks().forEach((c) => { c.checked = checkAll.checked; }); paintBulk(); });
        main.querySelectorAll('[data-row-check]').forEach((c) => c.addEventListener('change', paintBulk));
        main.querySelectorAll('[data-bulk-clear]').forEach((b) => b.addEventListener('click', () => { rowChecks().forEach((c) => { c.checked = false; }); paintBulk(); }));
        main.querySelectorAll('[data-bulk-action]').forEach((b) => b.addEventListener('click', async () => {
          const ids = selectedIds(); if (!ids.length) return;
          const action = b.getAttribute('data-bulk-action');
          b.disabled = true;
          try {
            const r = await AP.api('/admin/products/bulk', { method: 'POST', body: { ids: ids, action: action } });
            AP.toast(r.message || 'Products updated.');
            await AP.admin.reload();
          } catch (e) { AP.toast(e.message, 'error'); b.disabled = false; }
        }));

        // Reorder
        main.querySelectorAll('[data-reorder]').forEach((b) => b.addEventListener('click', async () => {
          const id = Number(b.getAttribute('data-id')), dir = b.getAttribute('data-reorder');
          b.disabled = true;
          try {
            await AP.api('/admin/products/' + id + '/reorder', { method: 'POST', body: { direction: dir } });
            AP.toast('Order updated.');
            await AP.admin.reload();
          } catch (e) { AP.toast(e.message, 'error'); b.disabled = false; }
        }));

        // Manage keys
        main.querySelectorAll('[data-keys]').forEach((b) => b.addEventListener('click', () => {
          AP.admin.openKeysModal(Number(b.getAttribute('data-keys')), { reason: 'Manage Keys', onChanged: () => AP.admin.reload() });
        }));

        // Edit
        main.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
          const id = Number(b.getAttribute('data-edit'));
          const prod = products.find((p) => p.id === id);
          if (prod) AP.admin.openProductModal(prod, cats, () => AP.admin.reload());
        }));

        if (q.new === '1') setTimeout(openAdd, 60);
      }
    };
  }

  AP.addRoute('/admin/products', productsView);
})();

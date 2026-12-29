/* AccsPoint admin special deals: assign existing products to the storefront Special Deals section. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  function autoBadge(originalCents, dealCents) {
    const orig = Number(originalCents) || 0;
    const deal = Number(dealCents) || 0;
    if (orig <= 0 || deal <= 0 || deal >= orig) return 'SPECIAL DEAL';
    const pct = Math.max(1, Math.round(((orig - deal) * 100) / orig));
    return pct + '% OFF';
  }

  function productOptions(products, selectedId) {
    let h = '<option value="">Select an existing product…</option>';
    (products || []).forEach((p) => {
      h += '<option value="' + p.id + '"' + (Number(selectedId) === p.id ? ' selected' : '') + '>' +
        esc(p.name) + ' — ' + esc(p.category) + ' — ' + esc(AP.money(p.price_cents)) + ' — ' + p.stock + ' in stock</option>';
    });
    return h;
  }

  // ======================= DEAL MODAL =======================
  function openDealModal(deal, products, onDone) {
    const isEdit = !!(deal && deal.id);
    const d = deal || {};
    const available = products || [];
    const active = isEdit ? !!d.active : true;
    const initialProduct = isEdit ? null : null;
    const initialOrig = isEdit ? Number(d.original_price_cents) || 0 : 0;
    const state = { saving: false, initial: '', selectedProduct: initialProduct };

    const productBlock = isEdit
      ? '<div class="rounded-[6px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900/60"><div class="flex items-start gap-3">' +
          AP.admin.thumb({ image_url: d.image_url, emoji: d.product_emoji }, 'h-10 w-10 text-base') +
          '<div class="min-w-0 flex-1"><p class="text-xs font-semibold text-zinc-900 dark:text-zinc-100">' + esc(d.product_name) + '</p>' +
          '<p class="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="badge">' + esc(d.category) + '</span>' +
          '<span class="mono">Original ' + esc(AP.money(d.original_price_cents)) + '</span><span>' + d.stock + ' in stock</span><span>' + esc(d.warranty || '30 Days') + ' warranty</span></p>' +
          '<p class="mt-1.5 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + (d.is_special_only ? 'This Special Deals-only product is not listed in Marketplace. Editing this deal changes its Special Deals listing, price and visibility.' : 'The product stays in Marketplace. Editing this deal only changes the Special Deals listing and its promotional price.') + '</p></div></div></div>'
      : '<div><label class="label" for="df-product">Product *</label><select id="df-product" name="productId" class="input">' + productOptions(available, null) + '</select>' +
          '<p class="field-hint">Pick an existing product. It is linked, never duplicated, and its original price is read automatically. A product can only be assigned to one special deal at a time.</p>' +
          (available.length ? '' : '<div class="alert alert-warn mt-2" role="status"><i data-lucide="info" class="mt-px h-4 w-4 shrink-0"></i><span>Every product is already assigned to Special Deals. Edit an existing deal or delete one to free its product.</span></div>') +
          '<div data-product-info class="mt-2 hidden rounded-[5px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900"></div></div>';

    const origHint = isEdit
      ? 'Original price ' + esc(AP.money(d.original_price_cents)) + (d.marketplace_final_cents !== d.original_price_cents ? ' · Marketplace price ' + esc(AP.money(d.marketplace_final_cents)) : '') + '. Promotional price must be greater than $0 and no more than the original price.'
      : 'Select a product to see its original price. Promotional price must be greater than $0 and no more than the original price.';

    const body =
      '<form data-deal-form class="space-y-4" novalidate>' +
        productBlock +
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
          '<div class="sm:col-span-2"><label class="label" for="df-title">Deal title <span class="font-normal normal-case text-zinc-400">(optional)</span></label>' +
            '<input id="df-title" name="title" class="input" maxlength="160" placeholder="' + esc(isEdit ? d.product_name : 'Defaults to the product name') + '" value="' + esc(isEdit ? (d.title || '') : '') + '">' +
            '<p class="field-hint">Shown on the Special Deals page and checkout. Leave blank to use the original product name.</p></div>' +
          '<div class="sm:col-span-2"><label class="label" for="df-desc">Description override <span class="font-normal normal-case text-zinc-400">(optional)</span></label>' +
            '<textarea id="df-desc" name="description" class="input" rows="3" maxlength="600" placeholder="Leave blank to use the product short description">' + esc(isEdit ? (d.description || '') : '') + '</textarea></div>' +
          '<div><label class="label" for="df-price">Promotional price (USD) *</label>' +
            '<div class="relative"><span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">$</span>' +
            '<input id="df-price" name="dealPrice" class="input mono pl-6" inputmode="decimal" placeholder="0.00" value="' + (isEdit ? AP.dollars(d.deal_price_cents) : '') + '"></div>' +
            '<p class="field-hint" data-orig-hint>' + origHint + '</p></div>' +
          '<div><label class="label" for="df-badge">Discount badge <span class="font-normal normal-case text-zinc-400">(optional)</span></label>' +
            '<input id="df-badge" name="discountBadge" class="input" maxlength="40" placeholder="Auto calculated" value="' + esc(isEdit && d.badge_is_custom ? d.discount_badge : '') + '">' +
            '<p class="field-hint">Leave blank to auto-calculate the percentage off. Enter custom text to override it.</p></div>' +
          '<div class="sm:col-span-2 rounded-[5px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900">' +
            '<p class="stat-label">Storefront preview</p>' +
            '<div class="mt-1.5 flex flex-wrap items-baseline gap-2"><span class="mono text-base font-bold text-zinc-900 dark:text-zinc-100" data-deal-preview-price>—</span>' +
            '<span class="mono text-[11px] text-zinc-400 line-through" data-deal-preview-orig></span><span class="badge badge-accent" data-deal-preview-badge>—</span></div>' +
            '<p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400" data-deal-preview-note>Select a product and enter a promotional price to preview.</p></div>' +
          '<div><label class="label" for="df-status">Status</label><select id="df-status" name="status" class="input">' +
            '<option value="active"' + (active ? ' selected' : '') + '>Active — visible on Special Deals page</option>' +
            '<option value="inactive"' + (!active ? ' selected' : '') + '>Inactive — hidden from storefront</option></select></div>' +
          '<div><label class="label" for="df-order">Display order</label><input id="df-order" name="sortOrder" type="number" step="1" min="-100000" max="100000" class="input mono" value="' + (isEdit ? d.sort_order : 0) + '"><p class="field-hint">Lower numbers appear first. Featured deals are shown before standard deals.</p></div>' +
          '<div class="flex items-end sm:col-span-2"><label class="inline-flex h-9 cursor-pointer items-center gap-2 text-xs font-medium"><input type="checkbox" name="isFeatured" class="h-4 w-4 accent-[#c81e1e]"' + (isEdit && d.is_featured ? ' checked' : '') + '>Featured — show at the top of Special Deals</label></div>' +
        '</div>' +
        '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
        '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between">' +
          '<p class="text-[11px] text-zinc-500 dark:text-zinc-400">' + (isEdit ? 'Changes go live immediately when the deal is active.' : 'Adding a deal never changes the product\'s Marketplace price or inventory.') + '</p>' +
          '<div class="flex flex-col-reverse gap-2 sm:flex-row"><button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>' +
          '<button type="submit" class="btn btn-primary" data-save><i data-lucide="save"></i>' + (isEdit ? 'Save deal' : 'Add Special Deal Product') + '</button></div>' +
        '</div>' +
      '</form>';

    function snapshot(form) {
      const v = (n) => { const el = form.querySelector('[name="' + n + '"]'); return el ? (el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value) : ''; };
      return ['productId', 'title', 'description', 'dealPrice', 'discountBadge', 'status', 'sortOrder', 'isFeatured'].map(v).join('\u0001');
    }

    AP.modal({
      title: isEdit ? 'Edit Special Deal' : 'Select Existing Product',
      subtitle: isEdit
        ? 'Editing the Special Deals listing for <span class="mono font-semibold">' + esc(d.product_slug || d.product_name) + '</span>.'
        : 'Choose an existing Marketplace product and configure its promotional listing. The original product is never modified or duplicated.',
      size: 'max-w-2xl',
      body: body,
      beforeClose: async function () {
        if (state.saving) return false;
        const form = document.querySelector('[data-deal-form]');
        if (!form) return true;
        if (snapshot(form) === state.initial) return true;
        return await AP.confirm({ title: 'Discard unsaved changes?', message: 'You have unsaved changes to this special deal. Closing now will lose them.', confirmText: 'Discard changes', cancelText: 'Keep editing', danger: true });
      },
      onMount({ body: b, close }) {
        const form = b.querySelector('[data-deal-form]');
        const productSel = form.querySelector('[name="productId"]');
        const productInfo = form.querySelector('[data-product-info]');
        const titleEl = form.querySelector('[name="title"]');
        const priceEl = form.querySelector('[name="dealPrice"]');
        const badgeEl = form.querySelector('[name="discountBadge"]');
        const origHint = form.querySelector('[data-orig-hint]');
        const prevPrice = form.querySelector('[data-deal-preview-price]');
        const prevOrig = form.querySelector('[data-deal-preview-orig]');
        const prevBadge = form.querySelector('[data-deal-preview-badge]');
        const prevNote = form.querySelector('[data-deal-preview-note]');

        function currentOriginal() {
          if (isEdit) return initialOrig;
          return state.selectedProduct ? Number(state.selectedProduct.price_cents) || 0 : 0;
        }

        function paintProductInfo() {
          if (isEdit || !productInfo) return;
          const p = state.selectedProduct;
          if (!p) {
            productInfo.classList.add('hidden');
            productInfo.innerHTML = '';
            if (titleEl) titleEl.placeholder = 'Defaults to the product name';
            paintPreview();
            return;
          }
          productInfo.classList.remove('hidden');
          productInfo.innerHTML = '<div class="flex items-start gap-2.5">' + AP.admin.thumb({ image_url: p.image_url, emoji: p.emoji }, 'h-9 w-9 text-base') +
            '<div class="min-w-0"><p class="text-xs font-semibold text-zinc-900 dark:text-zinc-100">' + esc(p.name) + '</p>' +
            '<p class="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="badge">' + esc(p.category) + '</span>' +
            '<span class="mono">Original ' + esc(AP.money(p.price_cents)) + '</span>' +
            (p.final_cents !== p.price_cents ? '<span class="mono text-[10.5px]">Marketplace ' + esc(AP.money(p.final_cents)) + '</span>' : '') +
            '<span>' + p.stock + ' in stock</span></p></div></div>';
          if (titleEl) titleEl.placeholder = p.name;
          if (origHint) origHint.textContent = 'Original price ' + AP.money(p.price_cents) + (p.final_cents !== p.price_cents ? ' · Marketplace price ' + AP.money(p.final_cents) : '') + '. Promotional price must be greater than $0 and no more than the original price.';
          paintPreview();
        }

        function paintPreview() {
          if (!prevPrice) return;
          const orig = currentOriginal();
          const raw = priceEl ? priceEl.value.trim().replace(/[$,\s]/g, '') : '';
          if (!orig) {
            prevPrice.textContent = '—'; prevOrig.textContent = ''; prevBadge.textContent = '—'; prevNote.textContent = 'Select a product and enter a promotional price to preview.';
            if (badgeEl) badgeEl.placeholder = 'Auto calculated';
            return;
          }
          if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
            prevPrice.textContent = '—'; prevOrig.textContent = AP.money(orig); prevBadge.textContent = '—';
            prevNote.textContent = 'Enter a valid promotional price greater than $0 (max 2 decimals).';
            if (badgeEl) badgeEl.placeholder = 'Auto: ' + autoBadge(orig, 0);
            return;
          }
          const cents = Math.round(Number(raw) * 100);
          const manual = badgeEl ? badgeEl.value.trim() : '';
          if (cents > orig) {
            prevPrice.textContent = AP.money(cents); prevOrig.textContent = AP.money(orig); prevBadge.textContent = manual || autoBadge(orig, cents);
            prevNote.textContent = 'Promotional price cannot exceed the original price of ' + AP.money(orig) + '.';
            if (badgeEl) badgeEl.placeholder = 'Auto calculated';
            return;
          }
          const auto = autoBadge(orig, cents);
          prevPrice.textContent = AP.money(cents);
          prevOrig.textContent = AP.money(orig);
          prevBadge.textContent = manual || auto;
          prevNote.textContent = cents === orig ? 'Promotional price matches the original price — no additional savings.' : 'Customers save ' + AP.money(orig - cents) + ' per unit vs the original price of ' + AP.money(orig) + '.';
          if (badgeEl) badgeEl.placeholder = 'Auto: ' + auto;
        }

        if (productSel) {
          productSel.addEventListener('change', () => {
            const id = Number(productSel.value);
            state.selectedProduct = available.find((p) => p.id === id) || null;
            paintProductInfo();
          });
        }
        priceEl.addEventListener('input', paintPreview);
        badgeEl.addEventListener('input', paintPreview);

        paintProductInfo();
        paintPreview();
        state.initial = snapshot(form);

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (state.saving) return;
          AP.admin.formError(form, '');
          const val = (n) => { const el = form.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : ''; };
          const chk = (n) => { const el = form.querySelector('[name="' + n + '"]'); return !!(el && el.checked); };
          let productId = isEdit ? d.product_id : Number(productSel ? productSel.value : 0);
          let orig = isEdit ? initialOrig : (state.selectedProduct ? Number(state.selectedProduct.price_cents) || 0 : 0);
          if (!isEdit && (!productId || !state.selectedProduct)) { AP.admin.formError(form, 'Choose an existing product to add to Special Deals.'); if (productSel) productSel.focus(); return; }
          const priceClean = val('dealPrice').replace(/[$,\s]/g, '');
          if (!/^\d+(\.\d{1,2})?$/.test(priceClean) || Number(priceClean) <= 0) { AP.admin.formError(form, 'Enter a valid promotional price greater than 0 (max 2 decimals).'); priceEl.focus(); return; }
          const dealCents = Math.round(Number(priceClean) * 100);
          if (orig > 0 && dealCents > orig) { AP.admin.formError(form, 'Promotional price cannot exceed the original price of ' + AP.money(orig) + '.'); priceEl.focus(); return; }
          const sortRaw = val('sortOrder');
          const sortOrder = sortRaw === '' ? 0 : Number(sortRaw);
          if (!Number.isInteger(sortOrder) || sortOrder < -100000 || sortOrder > 100000) { AP.admin.formError(form, 'Display order must be a whole number between -100000 and 100000.'); form.querySelector('[name="sortOrder"]').focus(); return; }
          const payload = {
            title: val('title'),
            description: val('description'),
            dealPrice: priceClean,
            discountBadge: val('discountBadge'),
            isFeatured: chk('isFeatured'),
            sortOrder,
            active: val('status') === 'active'
          };
          if (!isEdit) payload.productId = productId;
          const btn = form.querySelector('[data-save]');
          const old = btn.innerHTML;
          state.saving = true; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Saving';
          try {
            const r = isEdit
              ? await AP.api('/admin/deals/' + d.id, { method: 'PUT', body: payload })
              : await AP.api('/admin/deals', { method: 'POST', body: payload });
            state.saving = false;
            state.initial = snapshot(form);
            AP.toast(r.message || (isEdit ? 'Special deal updated.' : 'Product added to Special Deals.'));
            close();
            if (typeof onDone === 'function') onDone(r.deal);
          } catch (err) {
            state.saving = false; btn.disabled = false; btn.innerHTML = old; AP.icons();
            AP.admin.formError(form, err.message || 'Could not save this special deal.');
          }
        });
      }
    });
  }

  // ======================= ADD MODE CHOOSER =======================
  function openAddChooser(available, categories, onDone) {
    const body =
      '<div class="space-y-3">' +
        '<p class="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Choose how you want to add a product to the Special Deals page.</p>' +
        '<button type="button" class="card flex w-full items-start gap-3 p-4 text-left transition-colors hover:border-[#c81e1e] dark:hover:border-rose-400" data-add-mode="existing">' +
          '<span class="icon-tile h-10 w-10 shrink-0"><i data-lucide="package-search" class="h-4 w-4 text-[#c81e1e]"></i></span>' +
          '<span class="min-w-0 flex-1"><span class="block text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">Option 1: Select Existing Product</span>' +
          '<span class="mt-1 block text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">Pick a product already in Marketplace, then configure its deal price, badge and visibility. The product is linked, never duplicated, and Marketplace pricing stays unchanged.</span>' +
          '<span class="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#c81e1e]">' + available.length + ' Marketplace product' + (available.length === 1 ? '' : 's') + ' available <i data-lucide="arrow-right" class="h-3 w-3"></i></span></span>' +
        '</button>' +
        '<button type="button" class="card flex w-full items-start gap-3 p-4 text-left transition-colors hover:border-[#c81e1e] dark:hover:border-rose-400" data-add-mode="new">' +
          '<span class="icon-tile h-10 w-10 shrink-0"><i data-lucide="plus-circle" class="h-4 w-4 text-[#c81e1e]"></i></span>' +
          '<span class="min-w-0 flex-1"><span class="block text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">Option 2: Create New Special Product</span>' +
          '<span class="mt-1 block text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">Create a brand-new product directly for Special Deals with its own keys, warranty, pricing and stock. It appears only on the Special Deals page — not in the normal Marketplace.</span>' +
          '<span class="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#c81e1e]">Reuses the Add Product form <i data-lucide="arrow-right" class="h-3 w-3"></i></span></span>' +
        '</button>' +
      '</div>';
    AP.modal({
      title: 'Add Special Deal Product',
      subtitle: 'Select an existing product or create a new Special Deals-only product.',
      size: 'max-w-xl',
      body,
      onMount({ body: b, close }) {
        b.querySelector('[data-add-mode="existing"]').addEventListener('click', () => {
          close();
          openDealModal(null, available, onDone);
        });
        b.querySelector('[data-add-mode="new"]').addEventListener('click', async () => {
          let cats = categories || [];
          if (!cats.length) {
            try { const cr = await AP.api('/admin/categories'); cats = cr.categories || []; }
            catch (e) { AP.toast(e.message || 'Could not load categories.', 'error'); return; }
          }
          close();
          AP.admin.openProductModal(null, cats, onDone, { specialOnly: true });
        });
      }
    });
  }

  // ======================= SPECIAL DEALS VIEW =======================
  async function dealsView() {
    const [res, catsRes] = await Promise.all([AP.api('/admin/deals'), AP.api('/admin/categories')]);
    const deals = res.deals || [];
    const available = res.available_products || [];
    const categories = catsRes.categories || [];

    const rows = deals.length ? deals.map((d) => {
      const title = d.effective_title || d.product_name;
      return '<tr data-deal-row="' + d.id + '">' +
        '<td data-label="Product"><div class="flex items-start gap-2.5">' +
          AP.admin.thumb({ image_url: d.image_url, emoji: d.product_emoji }, 'h-9 w-9 text-base') +
          '<div class="min-w-0"><p class="flex flex-wrap items-center gap-1.5"><span class="text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100">' + esc(title) + '</span>' +
          (d.is_special_only ? '<span class="badge badge-info">Special Deals only</span>' : '') +
          (d.is_featured ? '<span class="badge badge-dark">Featured</span>' : '') + '</p>' +
          (d.title && d.title !== d.product_name ? '<p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">Product: ' + esc(d.product_name) + '</p>' : '') +
          '<p class="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400"><span class="badge">' + esc(d.category) + '</span>' +
          '<span>' + d.stock + ' in stock</span><span>' + esc(d.warranty || '30 Days') + ' warranty</span><span>Order ' + d.sort_order + '</span></p></div></div></td>' +
        '<td data-label="Original Price"><span class="mono text-[12px]">' + esc(AP.money(d.original_price_cents)) + '</span>' +
          (d.is_special_only ? '<p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">Special Deals-only product</p>' : (d.marketplace_final_cents !== d.original_price_cents ? '<p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">Marketplace: <span class="mono">' + esc(AP.money(d.marketplace_final_cents)) + '</span></p>' : '')) +
          '</td>' +
        '<td data-label="Deal Price"><div class="flex flex-wrap items-center gap-1.5"><span class="mono text-[12.5px] font-bold text-zinc-900 dark:text-zinc-100">' + esc(AP.money(d.deal_price_cents)) + '</span>' +
          '<span class="badge badge-accent">' + esc(d.discount_badge) + '</span></div>' +
          (d.badge_is_custom ? '<p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">Custom badge</p>' : '') + '</td>' +
        '<td data-label="Status">' + (d.active ? '<span class="badge badge-success">Active</span>' : '<span class="badge">Inactive</span>') + '</td>' +
        '<td data-label="" class="stack-cell"><div class="flex flex-wrap items-center gap-1.5 sm:justify-end">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-edit-deal="' + d.id + '"><i data-lucide="pencil"></i>Edit</button>' +
          '<button type="button" class="btn btn-accent btn-sm" data-delete-deal="' + d.id + '" data-title="' + esc(title) + '" data-product="' + esc(d.product_name) + '" data-special-only="' + (d.is_special_only ? '1' : '0') + '"><i data-lucide="trash-2"></i>Delete</button>' +
        '</div></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="5" data-label="" class="stack-cell">' +
      AP.admin.empty('No special deals yet', 'Add an existing product or create a new Special Deals-only product with its own keys and promotional price.', 'flame') +
      '<div class="pb-6 text-center"><button type="button" class="btn btn-primary" data-add-deal><i data-lucide="plus"></i>Add Special Deal Product</button></div></td></tr>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Special Deals', 'Promotional listings shown on the storefront Special Deals page. Assign an existing product or create a brand-new Special Deals-only product. Deleting an assigned deal removes only the listing — the Marketplace product, keys, orders and warranty stay untouched.',
          '<a href="/deals" target="_blank" rel="noopener noreferrer" class="btn btn-secondary"><i data-lucide="external-link"></i>View Special Deals page</a>' +
          '<button type="button" class="btn btn-primary" data-add-deal><i data-lucide="plus"></i>Add Special Deal Product</button>') +
        '<section class="card overflow-hidden">' +
          '<div class="overflow-x-auto"><table class="rtable"><thead><tr><th>Product</th><th>Original Price</th><th>Deal Price</th><th>Status</th><th class="text-right">Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '</section>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'deals', title: 'Special Deals', docTitle: 'Special Deals - AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        main.querySelectorAll('[data-add-deal]').forEach((b) => b.addEventListener('click', () => openAddChooser(available, categories, () => AP.admin.reload())));
        main.querySelectorAll('[data-edit-deal]').forEach((b) => b.addEventListener('click', () => {
          const deal = deals.find((x) => x.id === Number(b.getAttribute('data-edit-deal')));
          if (deal) openDealModal(deal, available, () => AP.admin.reload());
        }));
        main.querySelectorAll('[data-delete-deal]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-delete-deal');
          const title = b.getAttribute('data-title') || 'this deal';
          const product = b.getAttribute('data-product') || 'The product';
          const specialOnly = b.getAttribute('data-special-only') === '1';
          const ok = await AP.confirm({
            title: specialOnly ? 'Delete Special Deals-only product?' : 'Remove ' + title + ' from Special Deals?',
            messageHtml: specialOnly
              ? 'This deletes the Special Deals-only product <span class="font-semibold">' + esc(product) + '</span> together with its unsold keys and warranty settings. If it has order history, it will be hidden from the storefront instead so past orders stay intact. This cannot be undone.'
              : 'This only removes the Special Deals listing for <span class="font-semibold">' + esc(product) + '</span>. The product stays in Marketplace with its original price, keys, orders and warranty unchanged. This cannot be undone.',
            confirmText: specialOnly ? 'Delete product' : 'Remove deal', cancelText: specialOnly ? 'Keep product' : 'Keep deal', danger: true
          });
          if (!ok) return;
          try {
            const r = await AP.api('/admin/deals/' + id, { method: 'DELETE' });
            AP.toast(r.message || 'Special deal removed.');
            await AP.admin.reload();
          } catch (e) { AP.toast(e.message || 'Could not remove this deal.', 'error'); }
        }));
      }
    };
  }

  AP.addRoute('/admin/deals', dealsView);
})();

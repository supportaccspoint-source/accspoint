/* AccsPoint storefront views: home, product, special deals, blog, static pages. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;

  // ---------- Shared storefront widgets ----------
  AP.productCard = function (p, opts) {
    opts = opts || {};
    const isDeal = !!(opts.deal || p.deal_id != null || p.deal_price_cents != null);
    const dealId = opts.dealId != null ? opts.dealId : (p.deal_id != null ? p.deal_id : (p.deal && p.deal.id));
    const slug = p.slug || '';
    const href = p.path || ('/' + slug);
    const buyHref = '/confirm-purchase/' + encodeURIComponent(slug) + (isDeal && dealId != null ? '?deal=' + encodeURIComponent(dealId) : '');
    const media = p.image_url
      ? '<img src="' + esc(p.image_url) + '" alt="" class="h-full w-full rounded-[6px] object-cover" loading="lazy">'
      : '<span class="text-[17px] leading-none" aria-hidden="true">' + esc(p.emoji || (isDeal ? '🏷️' : '📦')) + '</span>';
    let stockBadge;
    if (p.stock <= 0) stockBadge = '<span class="badge badge-danger">Out of stock</span>';
    else if (p.stock <= 2) stockBadge = '<span class="badge badge-warn">Only ' + p.stock + ' left</span>';
    else stockBadge = '<span class="badge badge-success">' + p.stock + ' in stock</span>';
    const finalCents = isDeal
      ? (p.deal_price_cents != null ? p.deal_price_cents : p.final_cents)
      : p.final_cents;
    const originalCents = isDeal
      ? (p.original_price_cents != null ? p.original_price_cents : p.price_cents)
      : p.price_cents;
    const off = isDeal ? finalCents < originalCents : p.discount_percent > 0;
    const badgeText = isDeal
      ? (p.discount_badge || (p.discount_percent > 0 ? p.discount_percent + '% OFF' : 'SPECIAL DEAL'))
      : (p.discount_percent > 0 ? p.discount_percent + '% OFF' : '');
    const showBadge = isDeal || off;
    const title = p.name || (p.deal && p.deal.title) || p.product_name || '';
    const desc = p.short_desc || (isDeal ? 'Special deal — limited-time promotional price on a verified digital product.' : 'Digital product delivered after wallet checkout.');
    const buyLabel = opts.buyLabel || (isDeal ? 'Buy Now' : 'Buy');
    return '<article class="card flex flex-col p-4 transition-colors hover:border-zinc-300 dark:hover:border-zinc-600"' + (isDeal ? ' data-deal-card="' + esc(dealId != null ? dealId : '') + '"' : '') + '>' +
      '<div class="flex items-start gap-3">' +
        '<a href="' + esc(href) + '" data-link class="inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900" aria-label="' + esc(title) + '">' + media + '</a>' +
        '<div class="min-w-0 flex-1">' +
          '<div class="flex flex-wrap items-center gap-1"><span class="badge">' + esc(p.category || '') + '</span>' +
            (p.subcategory ? '<span class="badge border-transparent bg-transparent px-0 text-zinc-400 dark:text-zinc-500">' + esc(p.subcategory) + '</span>' : '') +
            (isDeal ? '<span class="badge badge-dark">SPECIAL DEAL</span>' : '') +
            (p.is_pinned ? '<span class="badge badge-dark">TOP</span>' : '') +
          '</div>' +
          '<h3 class="mt-1.5"><a href="' + esc(href) + '" data-link class="line-clamp-2 text-[13.5px] font-semibold leading-snug text-zinc-900 hover:text-[#c81e1e] dark:text-zinc-100 dark:hover:text-rose-300">' + esc(title) + '</a></h3>' +
        '</div>' +
      '</div>' +
      '<p class="mt-2.5 line-clamp-2 flex-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(desc) + '</p>' +
      '<div class="mt-3 flex flex-wrap items-center gap-1.5">' + stockBadge + '<span class="badge">' + esc(p.format || 'KEY') + '</span><span class="badge">' + esc(p.warranty || '30 Days') + '</span></div>' +
      '<div class="mt-3.5 flex flex-wrap items-end justify-between gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">' +
        '<div class="min-w-0">' +
          '<div class="flex flex-wrap items-baseline gap-1.5"><span class="mono text-[15px] font-bold text-zinc-900 dark:text-zinc-100">' + esc(AP.money(finalCents)) + '</span>' +
          (off ? '<span class="mono text-[11px] text-zinc-400 line-through">' + esc(AP.money(originalCents)) + '</span>' : '') +
          (showBadge && badgeText ? '<span class="badge badge-accent">' + esc(badgeText) + '</span>' : '') + '</div>' +
          '<p class="mt-0.5 text-[10.5px] text-zinc-400">' + esc(p.region || 'Global') + ' &middot; ' + esc(p.delivery || 'Instant') + ' delivery</p>' +
        '</div>' +
        '<div class="flex shrink-0 items-center gap-1.5">' +
          '<a href="' + esc(href) + '" data-link class="btn btn-secondary btn-sm">Details</a>' +
          (p.stock > 0 ? '<a href="' + esc(buyHref) + '" data-link class="btn btn-primary btn-sm">' + esc(buyLabel) + '</a>' : '<button type="button" class="btn btn-primary btn-sm" disabled>' + esc(buyLabel) + '</button>') +
        '</div>' +
      '</div>' +
    '</article>';
  };

  AP.dealCard = function (p) {
    return AP.productCard(p, { deal: true, buyLabel: 'Buy Now' });
  };

  AP.pager = function (pagination) {
    if (!pagination || pagination.pages <= 1) {
      if (!pagination) return '';
      return '<p class="text-[11.5px] text-zinc-500 dark:text-zinc-400">' + pagination.total + ' result' + (pagination.total === 1 ? '' : 's') + '</p>';
    }
    const pages = pagination.pages, cur = pagination.page;
    const nums = [];
    const start = Math.max(1, Math.min(cur - 2, pages - 4)), end = Math.min(pages, Math.max(cur + 2, 5));
    for (let i = start; i <= end; i++) nums.push(i);
    return '<nav class="flex flex-wrap items-center justify-between gap-2" aria-label="Pagination">' +
      '<p class="text-[11.5px] text-zinc-500 dark:text-zinc-400">Page ' + cur + ' of ' + pages + ' &middot; ' + pagination.total + ' results</p>' +
      '<div class="flex items-center gap-1">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-goto-page="' + (cur - 1) + '"' + (cur <= 1 ? ' disabled' : '') + ' aria-label="Previous page">Prev</button>' +
        nums.map((n) => '<button type="button" class="btn btn-sm ' + (n === cur ? 'btn-primary' : 'btn-secondary') + '" data-goto-page="' + n + '"' + (n === cur ? ' aria-current="page"' : '') + '>' + n + '</button>').join('') +
        '<button type="button" class="btn btn-secondary btn-sm" data-goto-page="' + (cur + 1) + '"' + (cur >= pages ? ' disabled' : '') + ' aria-label="Next page">Next</button>' +
      '</div></nav>';
  };

  // ---------- Home / Marketplace ----------
  async function homeView(ctx) {
    const q = ctx.query;
    const params = new URLSearchParams();
    const search = q.search || '', category = q.category || 'all', subcategory = q.subcategory || 'all', sort = q.sort || 'default';
    if (search) params.set('search', search);
    if (category !== 'all') params.set('category', category);
    if (subcategory !== 'all') params.set('subcategory', subcategory);
    if (sort !== 'default') params.set('sort', sort);
    if (q.page) params.set('page', q.page);
    if (q.featured === '1') params.set('featured', '1');
    if (q.on_sale === '1') params.set('on_sale', '1');
    let productsRes, catsRes;
    try {
      [productsRes, catsRes] = await Promise.all([AP.api('/public/products?' + params.toString()), AP.api('/public/categories')]);
      AP.state.categories = catsRes.categories;
    } catch (e) { throw e; }
    const cats = catsRes.categories || [];
    const activeCat = cats.find((c) => c.slug === category);
    const subs = activeCat ? activeCat.subcategories : [];
    const totalStock = (productsRes.products || []).reduce((n, p) => n + (p.stock || 0), 0);
    const listingTotal = productsRes.pagination ? productsRes.pagination.total : 0;
    const siteContent = (AP.state.config && AP.state.config.content) || {};
    const heroC = siteContent.hero || {};
    const heroStats = (Array.isArray(heroC.stats) ? heroC.stats : []).filter((c) => c && c.enabled !== false && c.label);
    const heroStatsHtml = heroStats.map((card) => {
      const isAuto = card.mode === 'auto' || !!card.dynamic;
      const val = card.dynamic === 'listings' ? listingTotal : card.dynamic === 'keys' ? totalStock : (card.value || '');
      const valueCls = (isAuto || /^[\d,.]+$/.test(String(val))) ? 'mono text-sm font-bold' : 'text-sm font-bold';
      return '<div class="card flex items-center gap-2.5 px-3 py-2.5"><span class="icon-tile-sm"><i data-lucide="' + esc(card.icon || 'shield-check') + '" class="h-4 w-4 text-[#c81e1e]"></i></span><div><p class="stat-label">' + esc(card.label) + '</p><p class="' + valueCls + '">' + esc(String(val)) + '</p></div></div>';
    }).join('');
    const heroEyebrowHtml = (heroC.eyebrow_enabled !== false && heroC.eyebrow)
      ? '<p class="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#c81e1e]"><i data-lucide="zap" class="h-3.5 w-3.5"></i>' + esc(String(heroC.eyebrow).replace(/\n/g, ' ')) + '</p>'
      : '';
    const heroHeadingText = heroC.heading !== undefined ? heroC.heading : 'Genuine software keys, accounts & subscriptions.';
    const heroHeadingHtml = esc(heroHeadingText).replace(/\n/g, '<br>');
    const heroDescText = heroC.description !== undefined ? heroC.description : 'Pay from your crypto-funded wallet and receive your license key or account credentials in seconds. Every listing shows live stock and warranty before you buy.';
    const heroDescHtml = heroDescText ? '<p class="mt-2.5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(heroDescText).replace(/\n/g, '<br>') + '</p>' : '';
    const featureCards = (Array.isArray(siteContent.features) ? siteContent.features : []).filter((f) => f && f.enabled !== false && f.heading);
    const chips = '<button type="button" data-cat="all" class="inline-flex h-8 items-center gap-1.5 rounded-[4px] border px-3 text-xs font-semibold transition-colors ' + (category === 'all' ? 'border-transparent bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-700 dark:bg-[#18181b] dark:text-zinc-300 dark:hover:text-white') + '"' + (category === 'all' ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>All products</button>' +
      cats.map((c) => '<button type="button" data-cat="' + esc(c.slug) + '" class="inline-flex h-8 items-center gap-1.5 rounded-[4px] border px-3 text-xs font-semibold transition-colors ' + (category === c.slug ? 'border-transparent bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-700 dark:bg-[#18181b] dark:text-zinc-300 dark:hover:text-white') + '"' + (category === c.slug ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' + esc(c.name) + '<span class="mono text-[10px] opacity-60">' + c.product_count + '</span></button>').join('');
    const subChips = subs.length ? '<div class="mt-2 flex flex-wrap items-center gap-1.5"><span class="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Subcategories</span>' +
      '<button type="button" data-sub="all" class="badge ' + (subcategory === 'all' ? 'badge-dark' : '') + ' cursor-pointer">All ' + esc(activeCat.name) + '</button>' +
      subs.map((s) => '<button type="button" data-sub="' + esc(s.slug) + '" class="badge ' + (subcategory === s.slug ? 'badge-dark' : '') + ' cursor-pointer">' + esc(s.name) + ' (' + s.product_count + ')</button>').join('') + '</div>' : '';
    const activeFilters = [];
    if (q.featured === '1') activeFilters.push('<span class="badge badge-info">Featured only</span>');
    if (q.on_sale === '1') activeFilters.push('<span class="badge badge-accent">On sale</span>');
    const html =
      '<section class="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#121214]">' +
        '<div class="mx-auto max-w-[1280px] px-4 py-8 sm:py-10">' +
          '<div class="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">' +
            '<div class="max-w-2xl">' +
              heroEyebrowHtml +
              '<h1 class="mt-2 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 sm:text-[32px] sm:leading-tight">' + heroHeadingHtml + '</h1>' +
              heroDescHtml +
            '</div>' +
            (heroStatsHtml ? '<div class="flex flex-wrap gap-2">' + heroStatsHtml + '</div>' : '') +
          '</div>' +
        '</div>' +
      '</section>' +
      '<section class="mx-auto max-w-[1280px] px-4 py-6 sm:py-8">' +
        '<div class="flex flex-col gap-3 lg:flex-row lg:items-center">' +
          '<form class="flex flex-1 items-center gap-2" data-home-search role="search"><label class="sr-only" for="home-search">Search products</label><div class="relative flex-1"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="home-search" name="search" value="' + esc(search) + '" class="input pl-8" placeholder="Search products, categories, software…" autocomplete="off"></div><button type="submit" class="btn btn-primary"><i data-lucide="search"></i>Search</button>' + (search ? '<button type="button" class="btn btn-secondary" data-clear-search>Clear</button>' : '') + '</form>' +
          '<div class="flex items-center gap-2"><label class="label mb-0 shrink-0" for="home-sort">Sort</label><select id="home-sort" class="input w-auto min-w-[160px]" data-home-sort>' +
            [['default', 'Recommended'], ['popular', 'Best selling'], ['newest', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['discount', 'Biggest discount'], ['name', 'Name A–Z']].map((o) => '<option value="' + o[0] + '"' + (sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
          '</select></div>' +
        '</div>' +
        '<div class="mt-3 flex flex-wrap items-center gap-2">' + chips + '</div>' + subChips +
        (activeFilters.length ? '<div class="mt-2 flex items-center gap-1.5">' + activeFilters.join('') + '</div>' : '') +
        '<div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800"><p class="text-xs text-zinc-500 dark:text-zinc-400">' + (search ? 'Results for <span class="font-semibold text-zinc-800 dark:text-zinc-100">"' + esc(search) + '"</span> — ' : '') + '<span class="mono font-semibold text-zinc-800 dark:text-zinc-100">' + productsRes.pagination.total + '</span> product' + (productsRes.pagination.total === 1 ? '' : 's') + (activeCat ? ' in ' + esc(activeCat.name) : '') + '</p>' +
          (productsRes.products.some((p) => p.is_pinned || p.is_featured) ? '<div class="flex items-center gap-1.5 text-[11px] text-zinc-500"><span class="badge badge-dark">TOP</span>Pinned listings appear first</div>' : '') +
        '</div>' +
        (productsRes.products.length
          ? '<div class="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">' + productsRes.products.map(AP.productCard).join('') + '</div><div class="mt-6">' + AP.pager(productsRes.pagination) + '</div>'
          : '<div class="card mt-4 px-6 py-14 text-center"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="package-search" class="h-5 w-5 text-zinc-400"></i></div><h2 class="mt-3 text-sm font-semibold">No products found</h2><p class="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Try a different search term or clear the filters to browse every listing.</p><button type="button" class="btn btn-primary mt-4" data-clear-all><i data-lucide="rotate-ccw"></i>Clear filters</button></div>') +
      '</section>' +
      (featureCards.length
        ? '<section class="mx-auto max-w-[1280px] px-4 pb-12">' +
            '<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">' +
              featureCards.map((f) =>
                '<div class="card flex items-start gap-3 p-4"><span class="icon-tile"><i data-lucide="' + esc(f.icon || 'sparkles') + '" class="h-4 w-4 text-[#c81e1e]"></i></span><div><h3 class="text-[13px] font-semibold">' + esc(f.heading) + '</h3>' + (f.description ? '<p class="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(f.description).replace(/\n/g, '<br>') + '</p>' : '') + '</div></div>').join('') +
            '</div>' +
          '</section>'
        : '');

    return {
      layout: 'public', title: 'Marketplace', activeNav: 'home', html,
      mount(main) {
        function setFilter(patch) { AP.setQuery(patch); }
        main.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => setFilter({ category: b.getAttribute('data-cat') === 'all' ? null : b.getAttribute('data-cat'), subcategory: null })));
        main.querySelectorAll('[data-sub]').forEach((b) => b.addEventListener('click', () => setFilter({ subcategory: b.getAttribute('data-sub') === 'all' ? null : b.getAttribute('data-sub') })));
        const form = main.querySelector('[data-home-search]');
        const input = form ? form.querySelector('input[name="search"]') : null;
        if (form) form.addEventListener('submit', (e) => { e.preventDefault(); setFilter({ search: input.value.trim() || null }); });
        if (input) { let t; input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { if (input.value.trim() === '') setFilter({ search: null }); }, 600); }); }
        const clear = main.querySelector('[data-clear-search]'); if (clear) clear.addEventListener('click', () => setFilter({ search: null }));
        const all = main.querySelector('[data-clear-all]'); if (all) all.addEventListener('click', () => AP.setQuery({ search: null, category: null, subcategory: null, sort: null, featured: null, on_sale: null }));
        const sortSel = main.querySelector('[data-home-sort]'); if (sortSel) sortSel.addEventListener('change', () => setFilter({ sort: sortSel.value === 'default' ? null : sortSel.value }));
      }
    };
  }

  // Render admin/CMS-authored HTML block inside a locked-down sandboxed iframe.
  AP.codeIframe = function (html, title, opts) {
    opts = opts || {};
    const height = opts.height || 360;
    const doc = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>html,body{margin:0;padding:0;font-family:Inter,system-ui,sans-serif;color:#18181b;background:transparent;font-size:14px;line-height:1.65}*{max-width:100%}img{height:auto}a{color:#c81e1e}</style></head><body>' + html +
      '<script>(function(){function send(){try{parent.postMessage({type:"ap-frame-height",id:"' + esc(opts.id || '') + '",height:Math.max(40,document.documentElement.scrollHeight)},"*")}catch(e){}}window.addEventListener("load",send);setTimeout(send,150);setTimeout(send,600);if(window.ResizeObserver){try{new ResizeObserver(send).observe(document.body)}catch(e){}}})();<\/script></body></html>';
    return '<iframe sandbox="allow-scripts" srcdoc="' + esc(doc) + '" title="' + esc(title || 'Rich content') + '" class="preview-frame block w-full" style="height:' + height + 'px" loading="lazy" data-ap-frame="' + esc(opts.id || '') + '"></iframe>';
  };
  window.addEventListener('message', function (e) {
    const d = e.data;
    if (!d || d.type !== 'ap-frame-height' || !d.id) return;
    document.querySelectorAll('[data-ap-frame="' + String(d.id).replace(/"/g, '') + '"]').forEach((f) => {
      const h = Math.max(40, Math.min(6000, Number(d.height) || 0));
      if (h) f.style.height = h + 'px';
    });
  });

  function textBlocks(text) {
    return String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => '<p class="text-[13px] leading-[1.75] text-zinc-600 dark:text-zinc-300">' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');
  }
  AP.textBlocks = textBlocks;

  // ---------- Product detail ----------
  async function productView(ctx) {
    const slug = ctx.params.slug;
    const res = await AP.api('/public/products/' + encodeURIComponent(slug));
    const p = res.product;
    const specialDeal = p.special_deal || null;
    if (specialDeal) {
      const original = specialDeal.original_price_cents != null ? specialDeal.original_price_cents : p.price_cents;
      const promo = specialDeal.deal_price_cents;
      p.name = specialDeal.title || p.name;
      p.short_desc = specialDeal.description || p.short_desc;
      p.price_cents = original;
      p.final_cents = promo;
      p.discount_percent = original > 0 && promo < original ? Math.max(1, Math.round(((original - promo) * 100) / original)) : 0;
      p.discount_badge = specialDeal.discount_badge || (p.discount_percent > 0 ? p.discount_percent + '% OFF' : 'SPECIAL DEAL');
      p.saved_cents = Math.max(0, original - promo);
    }
    const related = res.related || [];
    let wallets = [];
    const qtyFromUrl = Math.max(1, Math.min(20, parseInt(ctx.query.qty, 10) || 1));
    const maxQty = Math.max(1, Math.min(20, p.stock || 0));
    const qty = Math.min(qtyFromUrl, maxQty);
    const off = p.discount_percent > 0;
    const media = p.image_url
      ? '<img src="' + esc(p.image_url) + '" alt="' + esc(p.name) + '" class="h-full w-full object-cover">'
      : '<span class="text-[34px] leading-none" aria-hidden="true">' + esc(p.emoji || '📦') + '</span>';
    const descHtml = p.full_desc
      ? (p.desc_is_code ? AP.codeIframe(p.full_desc, p.name + ' description', { id: 'product-desc', height: 300 }) : '<div class="space-y-3">' + textBlocks(p.full_desc) + '</div>')
      : '<p class="text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(p.short_desc || 'No extended description provided. Contact support if you have questions about this listing.') + '</p>';
    const user = AP.state.user && AP.state.user.status === 'ACTIVE' ? AP.state.user : null;
    const wi = p.warranty_info || null;
    const wiParas = wi ? [wi.message, wi.instructions, wi.key_security, wi.replacement, wi.support].filter(Boolean) : [];
    const warrantyInfoCard = (wi && wi.enabled && (wi.heading || wiParas.length))
      ? '<div class="card p-4" data-warranty-info><h2 class="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">' + esc(wi.heading || 'Warranty & purchase instructions') + '</h2>' +
        wiParas.map((t) => '<p class="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">' + esc(t).replace(/\n/g, '<br>') + '</p>').join('') + '</div>'
      : '';
    const spec = [
      ['format', 'Format', p.format || 'KEY'],
      ['clock', 'Delivery', p.delivery || 'Instant'],
      ['shield', 'Warranty', p.warranty || '30 Days'],
      ['globe', 'Region', p.region || 'Global']
    ];
    const html =
      '<section class="mx-auto max-w-[1280px] px-4 py-5 sm:py-7">' +
        '<nav class="flex flex-wrap items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400" aria-label="Breadcrumb">' +
          '<a href="/" data-link class="hover:text-[#c81e1e]">Marketplace</a><i data-lucide="chevron-right" class="h-3 w-3"></i>' +
          '<a href="/?category=' + encodeURIComponent(p.category_slug) + '" data-link class="hover:text-[#c81e1e]">' + esc(p.category) + '</a>' +
          (p.subcategory ? '<i data-lucide="chevron-right" class="h-3 w-3"></i><a href="/?category=' + encodeURIComponent(p.category_slug) + '&subcategory=' + encodeURIComponent(p.subcategory_slug) + '" data-link class="hover:text-[#c81e1e]">' + esc(p.subcategory) + '</a>' : '') +
          '<i data-lucide="chevron-right" class="h-3 w-3"></i><span class="truncate text-zinc-800 dark:text-zinc-200" aria-current="page">' + esc(p.name) + '</span>' +
        '</nav>' +
        '<div class="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">' +
          '<div class="min-w-0 lg:col-span-7">' +
            '<div class="card p-4 sm:p-5">' +
              '<div class="flex flex-col gap-4 sm:flex-row sm:items-start">' +
                '<div class="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900">' + media + '</div>' +
                '<div class="min-w-0 flex-1">' +
                  '<div class="flex flex-wrap items-center gap-1.5"><span class="badge badge-danger">' + esc(p.category) + '</span>' + (p.subcategory ? '<span class="badge">' + esc(p.subcategory) + '</span>' : '') + (specialDeal ? '<span class="badge badge-dark">SPECIAL DEAL</span>' : '') + (p.is_pinned ? '<span class="badge badge-dark">TOP</span>' : '') + (p.is_featured ? '<span class="badge badge-info">Featured</span>' : '') + '</div>' +
                  '<h1 class="mt-2 text-xl font-semibold leading-snug tracking-tight text-zinc-900 dark:text-zinc-100 sm:text-2xl">' + esc(p.name) + '</h1>' +
                  '<p class="mt-2 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(p.short_desc || '') + '</p>' +
                  '<div class="mt-3 flex flex-wrap items-center gap-2">' +
                    (p.stock > 0 ? '<span class="badge badge-success"><i data-lucide="check-circle-2" class="h-3 w-3"></i>' + p.stock + ' in stock — ready for instant delivery</span>' : '<span class="badge badge-danger">Out of stock</span>') +
                    '<button type="button" class="btn btn-ghost btn-xs" data-copy="' + esc(location.origin + p.path) + '" data-copy-message="Product URL copied"><i data-lucide="link"></i>Copy URL</button>' +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<div class="mt-4 grid grid-cols-2 gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800 sm:grid-cols-4">' +
                spec.map((s) => '<div class="card-soft px-3 py-2.5"><p class="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400"><i data-lucide="' + s[0] + '" class="h-3 w-3"></i>' + s[1] + '</p><p class="mt-1 truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">' + esc(s[2]) + '</p></div>').join('') +
              '</div>' +
            '</div>' +
            '<div class="card mt-4 p-4 sm:p-5">' +
              '<div class="flex items-center justify-between gap-2"><h2 class="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Product description</h2><span class="badge">' + (p.desc_is_code ? 'Rich HTML' : 'Details') + '</span></div>' +
              '<div class="mt-3">' + descHtml + '</div>' +
            '</div>' +
            (related.length ? '<div class="mt-5"><div class="flex items-center justify-between"><h2 class="text-sm font-semibold">Related products</h2><a href="/?category=' + encodeURIComponent(p.category_slug) + '" data-link class="text-xs font-semibold text-[#c81e1e] hover:underline">View category</a></div><div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">' + related.map(AP.productCard).join('') + '</div></div>' : '') +
          '</div>' +
          '<div class="lg:col-span-5">' +
            '<div class="space-y-3 lg:sticky lg:top-[64px]" data-buybox>' +
              '<div class="card p-4 sm:p-5">' +
                '<div class="flex flex-wrap items-end justify-between gap-2">' +
                  '<div><p class="stat-label">Price</p><div class="mt-1 flex flex-wrap items-baseline gap-2"><span class="mono text-[26px] font-bold leading-none text-zinc-900 dark:text-zinc-100" data-bb-unit>' + esc(AP.money(p.final_cents)) + '</span>' + (off ? '<span class="mono text-[13px] text-zinc-400 line-through">' + esc(AP.money(p.price_cents)) + '</span><span class="badge badge-accent">' + esc(specialDeal ? (p.discount_badge || (p.discount_percent + '% OFF')) : (p.discount_percent + '% OFF')) + '</span>' : '') + '</div></div>' +
                  '<div class="text-right"><p class="stat-label">You save</p><p class="mono mt-1 text-sm font-semibold text-emerald-700 dark:text-emerald-400" data-bb-save>' + esc(AP.money(p.saved_cents)) + '</p></div>' +
                '</div>' +
                '<div class="mt-4 rounded-[5px] border border-zinc-200 p-3 dark:border-zinc-700">' +
                  '<div class="flex flex-wrap items-center justify-between gap-2"><label class="label mb-0" for="bb-qty">Quantity</label><span class="text-[11px] text-zinc-500 dark:text-zinc-400">' + (p.stock > 0 ? esc(String(Math.min(20, p.stock))) + ' max per order' : 'Unavailable') + '</span></div>' +
                  '<div class="mt-1.5 flex items-center gap-2">' +
                    '<div class="inline-flex items-center rounded-[4px] border border-zinc-300 dark:border-zinc-700">' +
                      '<button type="button" class="inline-flex h-9 w-9 items-center justify-center text-zinc-600 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-800" data-bb-minus aria-label="Decrease quantity"' + (qty <= 1 ? ' disabled' : '') + '><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>' +
                      '<input id="bb-qty" data-bb-qty-input type="number" min="1" max="' + maxQty + '" value="' + qty + '" class="mono h-9 w-12 border-x border-zinc-300 bg-transparent text-center text-sm font-semibold outline-none dark:border-zinc-700" aria-label="Quantity">' +
                      '<button type="button" class="inline-flex h-9 w-9 items-center justify-center text-zinc-600 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-800" data-bb-plus aria-label="Increase quantity"' + (qty >= maxQty ? ' disabled' : '') + '><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>' +
                    '</div>' +
                    '<div class="ml-auto text-right"><span class="text-[11px] text-zinc-500 dark:text-zinc-400">Total due </span><span class="mono text-sm font-bold" data-bb-total>' + esc(AP.money(p.final_cents * qty)) + '</span></div>' +
                  '</div>' +
                '</div>' +
                '<form class="mt-3" data-bb-promo novalidate>' +
                  '<label class="label" for="bb-coupon">Promo code</label>' +
                  '<div class="flex gap-2"><input id="bb-coupon" name="coupon" class="input mono flex-1 uppercase" placeholder="e.g. WELCOME10" autocomplete="off" maxlength="24" aria-describedby="bb-coupon-msg"><button type="submit" class="btn btn-primary shrink-0">Apply</button></div>' +
                  '<p class="mt-1.5 text-[11px] font-medium" id="bb-coupon-msg" data-bb-coupon-msg role="status"></p>' +
                '</form>' +
                '<dl class="mt-3 space-y-1.5 border-t border-zinc-200 pt-3 text-xs dark:border-zinc-800">' +
                  '<div class="flex justify-between gap-2"><dt class="text-zinc-500 dark:text-zinc-400">Subtotal</dt><dd class="mono font-medium" data-bb-subtotal>' + esc(AP.money(p.final_cents * qty)) + '</dd></div>' +
                  '<div class="flex justify-between gap-2"><dt class="text-zinc-500 dark:text-zinc-400">Coupon discount</dt><dd class="mono font-medium text-emerald-700 dark:text-emerald-400" data-bb-discount>-$0.00</dd></div>' +
                  '<div class="flex justify-between gap-2 border-t border-zinc-200 pt-1.5 text-[13px] font-semibold dark:border-zinc-800"><dt>Total due</dt><dd class="mono" data-bb-due>' + esc(AP.money(p.final_cents * qty)) + '</dd></div>' +
                '</dl>' +
                '<div class="mt-3 rounded-[5px] border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-[11.5px] leading-relaxed text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300" data-bb-wallet>' +
                  (user ? 'Wallet balance: <span class="mono font-semibold text-zinc-900 dark:text-zinc-100">' + esc(AP.money(user.balance_cents)) + '</span> — ' + (user.balance_cents >= p.final_cents * qty ? 'enough for this order.' : 'top up crypto in your dashboard before checkout.') : 'Sign in to pay from your wallet and apply coupons.') +
                '</div>' +
                '<div class="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center"><button type="button" class="btn btn-accent btn-lg w-full sm:w-auto sm:min-w-[150px]" data-bb-buy' + (p.stock <= 0 ? ' disabled' : '') + '><i data-lucide="shopping-bag"></i>' + (p.stock > 0 ? 'Buy Now' : 'Out of stock') + '</button>' +
                  '<a href="/dashboard?tab=deposits" data-link class="btn btn-secondary btn-lg w-full sm:w-auto"><i data-lucide="wallet"></i>Deposit Crypto</a></div>' +
                '<p class="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400"><i data-lucide="lock" class="mt-px h-3.5 w-3.5 shrink-0"></i>Secure wallet checkout. Keys are revealed only after payment and stored in your dashboard.</p>' +
              '</div>' +
              '<div class="card p-4">' +
                '<h2 class="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Purchase protection</h2>' +
                '<ul class="mt-2.5 space-y-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">' +
                  '<li class="flex items-start gap-2"><i data-lucide="shield-check" class="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600"></i><span><strong class="font-semibold text-zinc-900 dark:text-zinc-100">' + esc(p.warranty || '30 Days') + ' warranty</strong> — request a replacement from Purchases &amp; Keys if a key fails.</span></li>' +
                  '<li class="flex items-start gap-2"><i data-lucide="clock" class="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600"></i><span><strong class="font-semibold text-zinc-900 dark:text-zinc-100">' + esc(p.delivery || 'Instant') + ' delivery</strong> — your key is reserved the moment payment confirms.</span></li>' +
                  '<li class="flex items-start gap-2"><i data-lucide="headphones" class="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600"></i><span><strong class="font-semibold text-zinc-900 dark:text-zinc-100">Human support</strong> — open a ticket from the support messenger.</span></li>' +
                '</ul>' +
              '</div>' +
              warrantyInfoCard +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>';

    return {
      layout: 'public', title: p.name, activeNav: 'product', docTitle: p.name + ' — AccsPoint', html,
      mount(main) {
        const state = { qty: qty, coupon: null, discount: 0, maxQty: maxQty, unit: p.final_cents };
        const box = main.querySelector('[data-buybox]');
        function syncQtyButtons() {
          const m = box.querySelector('[data-bb-minus]'), pl = box.querySelector('[data-bb-plus]'), inp = box.querySelector('[data-bb-qty-input]');
          if (m) m.disabled = state.qty <= 1;
          if (pl) pl.disabled = state.qty >= state.maxQty;
          if (inp) inp.value = state.qty;
        }
        function paint() {
          const subtotal = state.unit * state.qty;
          const disc = state.coupon ? state.discount : 0;
          const due = Math.max(0, subtotal - disc);
          const set = (sel, v) => { const el = box.querySelector(sel); if (el) el.textContent = v; };
          set('[data-bb-total]', AP.money(due));
          set('[data-bb-subtotal]', AP.money(subtotal));
          set('[data-bb-discount]', '-' + AP.money(disc));
          set('[data-bb-due]', AP.money(due));
          const msg = box.querySelector('[data-bb-coupon-msg]');
          if (state.coupon) { msg.textContent = state.coupon + ' applied — you save ' + AP.money(state.discount) + '.'; msg.className = 'mt-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400'; }
          const wallet = box.querySelector('[data-bb-wallet]');
          const cur = AP.state.user && AP.state.user.status === 'ACTIVE' ? AP.state.user : null;
          if (wallet) {
            if (cur) wallet.innerHTML = 'Wallet balance: <span class="mono font-semibold text-zinc-900 dark:text-zinc-100">' + esc(AP.money(cur.balance_cents)) + '</span> — ' + (cur.balance_cents >= due ? 'enough for this order.' : 'top up crypto in your dashboard before checkout.');
            else wallet.textContent = 'Sign in to pay from your wallet and apply coupons.';
          }
          syncQtyButtons();
        }
        function setQty(n) { state.qty = Math.max(1, Math.min(state.maxQty, n || 1)); if (state.coupon) revalidateCoupon(); paint(); }
        async function revalidateCoupon() {
          if (!state.coupon) return;
          const cur = AP.state.user && AP.state.user.status === 'ACTIVE' ? AP.state.user : null;
          if (!cur) { state.coupon = null; state.discount = 0; return; }
          try {
            const r = await AP.api('/user/coupons/validate', { method: 'POST', body: { code: state.coupon, productId: p.id, qty: state.qty, dealId: specialDeal ? specialDeal.id : undefined } });
            if (r.ok) { state.discount = r.discount_cents; } else { state.coupon = null; state.discount = 0; const msg = box.querySelector('[data-bb-coupon-msg]'); msg.textContent = r.message || 'Coupon is no longer valid for this quantity.'; msg.className = 'mt-1.5 text-[11px] font-medium text-[#c81e1e] dark:text-rose-300'; }
          } catch (e) { state.coupon = null; state.discount = 0; }
          paint();
        }
        box.querySelector('[data-bb-minus]').addEventListener('click', () => setQty(state.qty - 1));
        box.querySelector('[data-bb-plus]').addEventListener('click', () => setQty(state.qty + 1));
        box.querySelector('[data-bb-qty-input]').addEventListener('change', (e) => setQty(parseInt(e.target.value, 10) || 1));
        const promo = box.querySelector('[data-bb-promo]');
        promo.addEventListener('submit', async (e) => {
          e.preventDefault();
          const input = promo.querySelector('input[name="coupon"]');
          const code = input.value.trim().toUpperCase();
          const msg = box.querySelector('[data-bb-coupon-msg]');
          if (!code) { state.coupon = null; state.discount = 0; msg.textContent = ''; paint(); return; }
          const cur = AP.state.user && AP.state.user.status === 'ACTIVE' ? AP.state.user : null;
          if (!cur) { msg.textContent = 'Please sign in to apply a promo code.'; msg.className = 'mt-1.5 text-[11px] font-medium text-[#c81e1e] dark:text-rose-300'; AP.navigate('/login?next=' + encodeURIComponent(location.pathname)); return; }
          const btn = promo.querySelector('button[type="submit"]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Checking';
          try {
            const r = await AP.api('/user/coupons/validate', { method: 'POST', body: { code: code, productId: p.id, qty: state.qty, dealId: specialDeal ? specialDeal.id : undefined } });
            if (r.ok) { state.coupon = r.code || code; state.discount = r.discount_cents; paint(); }
            else { state.coupon = null; state.discount = 0; msg.textContent = r.message || 'Invalid coupon code.'; msg.className = 'mt-1.5 text-[11px] font-medium text-[#c81e1e] dark:text-rose-300'; paint(); }
          } catch (err) { msg.textContent = err.message; msg.className = 'mt-1.5 text-[11px] font-medium text-[#c81e1e] dark:text-rose-300'; }
          btn.disabled = false; btn.textContent = 'Apply';
        });
        box.querySelector('[data-bb-buy]').addEventListener('click', () => {
          const cur = AP.state.user && AP.state.user.status === 'ACTIVE' ? AP.state.user : null;
          const target = '/confirm-purchase/' + encodeURIComponent(p.slug) + '?qty=' + state.qty + (specialDeal ? '&deal=' + encodeURIComponent(specialDeal.id) : '') + (state.coupon ? '&coupon=' + encodeURIComponent(state.coupon) : '');
          if (!cur) { AP.navigate('/login?next=' + encodeURIComponent(target)); return; }
          AP.navigate(target);
        });
      }
    };
  }

  // ---------- Auction bid modal (preserved for auction-enabled pages) ----------
  AP.openBidModal = function (auctionId, nextBidCents, title, onDone) {
    const user = AP.state.user;
    if (!user) { AP.navigate('/login?next=' + encodeURIComponent('/dashboard?tab=bids')); return; }
    if (user.status !== 'ACTIVE') { AP.toast('Your account is pending approval.', 'error'); return; }
    AP.modal({
      title: 'Place a bid',
      subtitle: esc(title || ''),
      size: 'max-w-md',
      body: '<form data-bid-form class="space-y-3"><div><label class="label" for="bid-amount">Your bid (USD)</label><div class="relative"><span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">$</span><input id="bid-amount" name="amount" class="input mono pl-6" inputmode="decimal" value="' + AP.dollars(nextBidCents) + '" required></div><p class="field-hint">Minimum bid: <span class="mono font-semibold">' + AP.esc(AP.money(nextBidCents)) + '</span>. Bids are binding and paid from your wallet if you win.</p></div><div class="alert alert-warn"><i data-lucide="triangle-alert" class="mt-px h-4 w-4 shrink-0"></i><p>When you are outbid, you will receive a notification so you can bid again.</p></div><div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" class="btn btn-secondary" data-modal-close>Cancel</button><button type="submit" class="btn btn-accent" data-bid-submit><i data-lucide="gavel"></i>Confirm Bid</button></div><p class="field-error" data-bid-error role="alert"></p></form>',
      onMount({ body, close }) {
        const form = body.querySelector('[data-bid-form]');
        const err = body.querySelector('[data-bid-error]');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const amount = form.querySelector('[name="amount"]').value.trim();
          const btn = form.querySelector('[data-bid-submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Placing bid';
          err.textContent = '';
          try {
            const r = await AP.api('/user/bids', { method: 'POST', body: { auctionId: auctionId, amount: amount } });
            AP.toast(r.message || 'Bid placed.');
            close();
            if (onDone) onDone(r.bid);
          } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.innerHTML = '<i data-lucide="gavel"></i>Confirm Bid'; AP.icons(); }
        });
      }
    });
  };

  async function dealsView() {
    const res = await AP.api('/public/deals');
    const products = res.products || [];
    const html =
      '<section class="mx-auto max-w-[1280px] px-4 py-7 sm:py-9">' +
        '<div class="flex flex-wrap items-end justify-between gap-3"><div><p class="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#c81e1e]">Special Deals</p><h1 class="mt-1 text-2xl font-semibold tracking-tight">Discounted keys &amp; exclusive offers</h1><p class="mt-1.5 max-w-xl text-[13px] text-zinc-500 dark:text-zinc-400">Limited-time price cuts on verified digital goods. Every purchase is delivered from your wallet balance and backed by the listed warranty.</p></div><a href="/" data-link class="btn btn-secondary"><i data-lucide="store"></i>Browse Marketplace</a></div>' +
        '<div class="mt-6">' +
          (products.length
            ? '<div class="flex items-center justify-between"><h2 class="text-sm font-semibold">On sale now</h2><span class="badge badge-accent">' + products.length + ' deal' + (products.length === 1 ? '' : 's') + '</span></div>' +
              '<div class="mt-3 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">' + products.map(AP.dealCard).join('') + '</div>'
            : '<div class="card px-6 py-12 text-center"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="badge-percent" class="h-5 w-5 text-zinc-400"></i></div><h2 class="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">No special deals available right now.</h2><p class="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">Check back soon for exclusive offers.</p><a href="/" data-link class="btn btn-secondary mt-4"><i data-lucide="store"></i>Browse Marketplace</a></div>') +
        '</div>' +
      '</section>';
    return {
      layout: 'public', title: 'Special Deals', activeNav: 'deals', html,
      mount() {}
    };
  }

  // ---------- Blog ----------
  function blogCard(p) {
    const media = p.cover_image
      ? '<img src="' + esc(p.cover_image) + '" alt="" class="h-40 w-full rounded-t-[5px] object-cover" loading="lazy">'
      : '<div class="flex h-40 w-full items-center justify-center rounded-t-[5px] border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900"><span class="icon-tile h-11 w-11"><i data-lucide="newspaper" class="h-5 w-5 text-[#c81e1e]"></i></span></div>';
    return '<article class="card flex flex-col overflow-hidden">' + media +
      '<div class="flex flex-1 flex-col p-4"><div class="flex flex-wrap items-center gap-2 text-[10.5px] text-zinc-500 dark:text-zinc-400"><span class="badge">' + esc(p.author || 'AccsPoint Team') + '</span>' + (p.show_date ? '<span>' + esc(AP.fmtDate(p.published_at || p.created_at)) + '</span>' : '') + '</div>' +
      '<h2 class="mt-2"><a href="/blog/' + encodeURIComponent(p.slug) + '" data-link class="text-[15px] font-semibold leading-snug hover:text-[#c81e1e] dark:hover:text-rose-300">' + esc(p.title) + '</a></h2>' +
      '<p class="mt-2 line-clamp-3 flex-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(p.excerpt || '') + '</p>' +
      '<a href="/blog/' + encodeURIComponent(p.slug) + '" data-link class="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#c81e1e] hover:underline">Read article<i data-lucide="arrow-right" class="h-3.5 w-3.5"></i></a></div></article>';
  }

  async function blogListView(ctx) {
    const params = new URLSearchParams();
    if (ctx.query.search) params.set('search', ctx.query.search);
    if (ctx.query.page) params.set('page', ctx.query.page);
    const res = await AP.api('/public/blog?' + params.toString());
    const html =
      '<section class="mx-auto max-w-[1180px] px-4 py-7 sm:py-9">' +
        '<div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p class="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#c81e1e]">Blog</p><h1 class="mt-1 text-2xl font-semibold tracking-tight">Guides, updates &amp; buying tips</h1><p class="mt-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">Everything you need to know about crypto deposits, activation and warranty replacements.</p></div>' +
          '<form class="flex w-full gap-2 sm:w-auto" data-blog-search role="search"><label class="sr-only" for="blog-search">Search articles</label><input id="blog-search" name="search" value="' + esc(ctx.query.search || '') + '" class="input sm:w-56" placeholder="Search articles…"><button type="submit" class="btn btn-primary"><i data-lucide="search"></i>Search</button></form></div>' +
        (res.posts.length ? '<div class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">' + res.posts.map(blogCard).join('') + '</div><div class="mt-6">' + AP.pager(res.pagination) + '</div>'
          : '<div class="card mt-5 px-6 py-14 text-center"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="file-search" class="h-5 w-5 text-zinc-400"></i></div><h2 class="mt-3 text-sm font-semibold">No articles found</h2><p class="mt-1 text-xs text-zinc-500">Try another search term or browse all posts.</p><button type="button" class="btn btn-secondary mt-3" data-clear-blog>Clear search</button></div>') +
      '</section>';
    return {
      layout: 'public', title: 'Blog', activeNav: 'blog', html,
      mount(main) {
        const f = main.querySelector('[data-blog-search]');
        if (f) f.addEventListener('submit', (e) => { e.preventDefault(); AP.setQuery({ search: f.querySelector('input').value.trim() || null }); });
        const c = main.querySelector('[data-clear-blog]'); if (c) c.addEventListener('click', () => AP.setQuery({ search: null }));
      }
    };
  }

  async function blogPostView(ctx) {
    const res = await AP.api('/public/blog/' + encodeURIComponent(ctx.params.slug));
    const p = res.post;
    const body = p.body_is_code
      ? AP.codeIframe(p.body, p.title, { id: 'blog-body', height: 420 })
      : (p.body ? '<div class="space-y-4">' + String(p.body).split(/\n{2,}/).map((para) => '<p class="text-[13.5px] leading-[1.8] text-zinc-600 dark:text-zinc-300">' + esc(para.trim()).replace(/\n/g, '<br>') + '</p>').join('') + '</div>' : '<p class="text-sm text-zinc-500">This article has no content yet.</p>');
    const html =
      '<article class="mx-auto max-w-3xl px-4 py-7 sm:py-10">' +
        '<a href="/blog" data-link class="inline-flex items-center gap-1 text-xs font-semibold text-zinc-500 hover:text-[#c81e1e] dark:text-zinc-400"><i data-lucide="arrow-left" class="h-3.5 w-3.5"></i>All articles</a>' +
        '<div class="mt-4 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="badge badge-danger">' + esc(p.author || 'AccsPoint Team') + '</span>' + (p.show_date ? '<span>' + esc(AP.fmtDate(p.published_at || p.created_at)) + '</span>' : '') + '<button type="button" class="btn btn-ghost btn-xs" data-copy="' + esc(location.origin + '/blog/' + p.slug) + '" data-copy-message="Article link copied"><i data-lucide="link"></i>Copy link</button></div>' +
        '<h1 class="mt-3 text-2xl font-semibold leading-tight tracking-tight sm:text-[30px]">' + esc(p.title) + '</h1>' +
        (p.excerpt ? '<p class="mt-3 text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(p.excerpt) + '</p>' : '') +
        (p.cover_image ? '<img src="' + esc(p.cover_image) + '" alt="" class="mt-5 h-56 w-full rounded-[6px] border border-zinc-200 object-cover dark:border-zinc-700 sm:h-72">' : '') +
        '<div class="card mt-5 p-5 sm:p-7">' + body + '</div>' +
        '<div class="mt-5 flex flex-wrap items-center justify-between gap-3"><a href="/blog" data-link class="btn btn-secondary"><i data-lucide="arrow-left"></i>Back to blog</a><a href="/" data-link class="btn btn-primary"><i data-lucide="store"></i>Browse marketplace</a></div>' +
      '</article>';
    return { layout: 'public', title: p.title, activeNav: 'blog-post', docTitle: p.title + ' — AccsPoint Blog', html };
  }

  // ---------- Static / CMS pages ----------
  const PAGE_KEYS = { about: 'about', contact: 'contact', terms: 'terms', privacy: 'privacy' };
  const PAGE_NAV = { about: 'about', contact: 'contact', terms: 'legal', privacy: 'legal' };
  async function pageView(ctx) {
    // Built-in pages (/about, /contact, /terms, /privacy) and custom pages (/page/<slug>).
    const isCustom = !!(ctx.params && ctx.params.slug);
    const rawKey = isCustom ? ctx.params.slug : (ctx.params.key || String(ctx.path || '').replace(/^\/+/, ''));
    const key = isCustom ? rawKey : (PAGE_KEYS[rawKey] || 'about');
    const res = await AP.api('/public/pages/' + key);
    const cfg = AP.state.config || {};
    const cContact = (cfg.content && cfg.content.contact) || {};
    const tg = cContact.telegram || cfg.support_telegram || 'https://t.me/accspoint_support';
    const mail = cContact.email || cfg.support_email || 'support@accspoint.io';
    let content;
    if (res.is_code) content = AP.codeIframe(res.body, res.title, { id: 'page-' + key, height: 300 });
    else if (res.body) content = '<div class="space-y-4">' + String(res.body).split(/\n{2,}/).map((para) => '<p class="text-[13.5px] leading-[1.8] text-zinc-600 dark:text-zinc-300">' + esc(para.trim()).replace(/\n/g, '<br>') + '</p>').join('') + '</div>';
    else content = '<p class="text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">This page has not been configured yet. Contact support for details.</p>';
    // Banner image from the Pages Manager (the Contact page shows it inside its own card below).
    const banner = res.image_url && key !== 'contact'
      ? '<img src="' + esc(res.image_url) + '" alt="" class="mb-5 h-44 w-full rounded-[6px] border border-zinc-200 object-cover dark:border-zinc-700 sm:h-56">'
      : '';
    let extra = '';
    if (key === 'contact') {
      const signedIn = AP.state.user && AP.state.user.status === 'ACTIVE';
      const contactImg = res.image_url ? '<img src="' + esc(res.image_url) + '" alt="" class="mb-4 h-40 w-full rounded-[6px] border border-zinc-200 object-cover dark:border-zinc-700">' : '';
      const contactBody = res.is_code
        ? contactImg + content
        : contactImg + '<div class="space-y-3">' + (res.body ? String(res.body).split(/\n{2,}/).map((para) => '<p class="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">' + esc(para.trim()) + '</p>').join('') : '') + '</div>' +
          '<div class="mt-4 grid gap-2 sm:grid-cols-2"><a href="' + esc(tg) + '" target="_blank" rel="noopener noreferrer" class="btn btn-accent btn-lg"><i data-lucide="send"></i>Message on Telegram</a><a href="mailto:' + esc(mail) + '" class="btn btn-secondary btn-lg"><i data-lucide="mail"></i>' + esc(mail) + '</a></div>' +
          '<button type="button" class="btn btn-ghost mt-2 w-full" data-open-contact-modal><i data-lucide="headset"></i>Open Direct Contact card</button>';
      extra = '<div class="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12">' +
        '<div class="card p-5 lg:col-span-5"><h2 class="text-sm font-semibold">Contact channels</h2><p class="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Our team replies fastest on Telegram. Registered users can also chat inside the dashboard support messenger.</p><div class="mt-4 space-y-2.5"><div class="flex items-start gap-2.5"><span class="icon-tile-sm"><i data-lucide="send" class="h-4 w-4 text-[#229ED9]"></i></span><div class="min-w-0"><p class="text-xs font-semibold">Telegram</p><a href="' + esc(tg) + '" target="_blank" rel="noopener noreferrer" class="break-anywhere text-[11.5px] text-[#c81e1e] hover:underline">' + esc(tg.replace(/^https?:\/\//, '')) + '</a></div></div><div class="flex items-start gap-2.5"><span class="icon-tile-sm"><i data-lucide="mail" class="h-4 w-4 text-[#c81e1e]"></i></span><div class="min-w-0"><p class="text-xs font-semibold">Email</p><a href="mailto:' + esc(mail) + '" class="break-anywhere text-[11.5px] text-zinc-600 hover:underline dark:text-zinc-300">' + esc(mail) + '</a></div></div><div class="flex items-start gap-2.5"><span class="icon-tile-sm"><i data-lucide="clock" class="h-4 w-4 text-emerald-600"></i></span><div><p class="text-xs font-semibold">Response time</p><p class="text-[11.5px] text-zinc-500 dark:text-zinc-400">Usually within a few hours, 7 days a week.</p></div></div></div>' +
          (signedIn ? '<button type="button" class="btn btn-primary mt-4 w-full" data-open-messenger><i data-lucide="message-square-text"></i>Open Support Messenger</button>' : '<a href="/login" data-link class="btn btn-primary mt-4 w-full"><i data-lucide="log-in"></i>Sign in for ticket support</a>') +
        '</div>' +
        '<div class="card p-5 lg:col-span-7">' + contactBody + '</div>' +
      '</div>' +
      '<div class="card mt-5 p-5 sm:p-6"><div class="flex items-start gap-3"><span class="icon-tile"><i data-lucide="mail-plus" class="h-4 w-4 text-[#c81e1e]"></i></span><div><h2 class="text-sm font-semibold">Send us a message</h2><p class="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">This creates a guest support ticket. We reply to the email address you provide.</p></div></div>' +
        '<form class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2" data-contact-form novalidate>' +
          '<div><label class="label" for="ct-email">Email address</label><input id="ct-email" name="email" type="email" class="input" placeholder="you@example.com" required autocomplete="email" value="' + esc((AP.state.user && AP.state.user.email) || '') + '"></div>' +
          '<div><label class="label" for="ct-subject">Subject</label><input id="ct-subject" name="subject" class="input" placeholder="e.g. Question about Windows 11 keys" required maxlength="150"></div>' +
          '<div class="sm:col-span-2"><label class="label" for="ct-message">Message</label><textarea id="ct-message" name="message" class="input" rows="4" placeholder="How can we help?" required maxlength="3000"></textarea></div>' +
          '<div class="sm:col-span-2 flex flex-col-reverse items-start gap-2 sm:flex-row sm:items-center sm:justify-between"><p class="text-[11px] text-zinc-500 dark:text-zinc-400">Your message is rate-limited and stored securely.</p><div class="flex w-full gap-2 sm:w-auto"><button type="reset" class="btn btn-secondary flex-1 sm:flex-none">Clear</button><button type="submit" class="btn btn-primary flex-1 sm:flex-none" data-contact-submit><i data-lucide="send"></i>Send message</button></div></div>' +
          '<div class="hidden sm:col-span-2" data-contact-result role="status"></div>' +
        '</form></div>';
    }
    const heading = key === 'contact' ? 'Contact AccsPoint' : res.title;
    const intro = key === 'contact' ? 'Questions about an order, deposit or pending account? Reach us on Telegram, email, or send a guest ticket below.' : key === 'about' ? 'The team and mission behind AccsPoint.' : key === 'terms' ? 'Please read these terms carefully before using AccsPoint.' : key === 'privacy' ? 'How AccsPoint collects, uses and protects your information.' : '';
    const html =
      '<section class="mx-auto max-w-[1180px] px-4 py-7 sm:py-10">' +
        '<div class="max-w-2xl"><p class="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#c81e1e]">' + (key === 'about' ? 'About us' : key === 'contact' ? 'Support' : 'Legal') + '</p><h1 class="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">' + esc(heading) + '</h1><p class="mt-2 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(intro) + '</p></div>' +
        banner + '<div class="mt-5 card p-5 sm:p-7">' + content + '</div>' + extra +
      '</section>';
    const view = {
      layout: 'public', title: res.title, activeNav: PAGE_NAV[key] || '', html,
      mount(main) {
        const modalBtn = main.querySelector('[data-open-contact-modal]'); if (modalBtn) modalBtn.addEventListener('click', () => AP.openDirectContact());
        const form = main.querySelector('[data-contact-form]');
        if (form) form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const result = form.querySelector('[data-contact-result]');
          const email = form.querySelector('[name="email"]').value.trim(), subject = form.querySelector('[name="subject"]').value.trim(), message = form.querySelector('[name="message"]').value.trim();
          if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { result.className = 'sm:col-span-2 alert alert-danger'; result.textContent = 'Please enter a valid email address.'; result.classList.remove('hidden'); result.scrollIntoView({ block: 'nearest' }); return; }
          if (subject.length < 3) { result.className = 'sm:col-span-2 alert alert-danger'; result.textContent = 'Subject must be at least 3 characters.'; result.classList.remove('hidden'); return; }
          if (message.length < 5) { result.className = 'sm:col-span-2 alert alert-danger'; result.textContent = 'Message must be at least 5 characters.'; result.classList.remove('hidden'); return; }
          const btn = form.querySelector('[data-contact-submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Sending';
          try {
            const r = await AP.api('/public/contact', { method: 'POST', body: { email: email, subject: subject, message: message } });
            result.className = 'sm:col-span-2 alert alert-success';
            result.innerHTML = '<i data-lucide="check-circle-2" class="mt-px h-4 w-4 shrink-0"></i><div><p class="font-semibold">Message sent — reference ' + AP.esc(r.ticket_code) + '</p><p class="mt-0.5">' + AP.esc(r.message) + '</p></div>';
            result.classList.remove('hidden'); AP.icons();
            form.reset();
          } catch (err) { result.className = 'sm:col-span-2 alert alert-danger'; result.textContent = err.message; result.classList.remove('hidden'); }
          btn.disabled = false; btn.innerHTML = '<i data-lucide="send"></i>Send message'; AP.icons();
        });
      }
    };
    return view;
  }

  // ---------- Route registration ----------
  AP.addRoute('/', homeView);
  AP.addRoute('/deals', dealsView);
  AP.addRoute('/auctions', dealsView);
  AP.addRoute('/blog', blogListView);
  AP.addRoute('/blog/:slug', blogPostView);
  AP.addRoute('/about', pageView);
  AP.addRoute('/contact', pageView);
  AP.addRoute('/terms', pageView);
  AP.addRoute('/privacy', pageView);
  // Custom pages from the admin Pages Manager.
  AP.addRoute('/page/:slug', pageView);
  // Product URLs /<category>/<slug> and /<category>/<subcategory>/<slug> are registered last in app.js so they never shadow static routes.
  AP.addProductRoutes = function () {
    AP.addRoute('/:category/:slug', productView);
    AP.addRoute('/:category/:subcategory/:slug', productView);
  };
})();

/* AccsPoint checkout flow: confirm purchase, processing, order success. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;

  function authGate(next) {
    return {
      layout: 'bare', title: 'Sign in',
      html: '<div class="flex min-h-[70vh] items-center justify-center"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>',
      mount() { AP.navigate('/login?next=' + encodeURIComponent(next), { replace: true }); }
    };
  }

  // ======================= CONFIRM PURCHASE =======================
  async function confirmView(ctx) {
    const slug = ctx.params.slug;
    const here = location.pathname + location.search;
    const user = AP.state.user;
    if (!user) return authGate(here);
    if (user.status === 'PENDING') return { layout: 'bare', title: 'Pending approval', html: '<div class="min-h-[70vh]"></div>', mount() { AP.navigate('/pending-approval', { replace: true }); } };
    if (user.status !== 'ACTIVE') return authGate(here);

    const state = {
      slug: slug,
      qty: Math.max(1, parseInt(ctx.query.qty, 10) || 1),
      dealId: (ctx.query.deal || '').toString().trim(),
      couponInput: (ctx.query.coupon || '').toString().toUpperCase(),
      appliedCoupon: (ctx.query.coupon || '').toString().toUpperCase() || null,
      quote: null,
      busy: false,
      error: '',
      dealMsg: '',
      couponMsg: '',
      couponOk: false
    };

    function couponQs() { return state.appliedCoupon ? '&coupon=' + encodeURIComponent(state.appliedCoupon) : ''; }
    function dealQs() { return state.dealId ? '&deal=' + encodeURIComponent(state.dealId) : ''; }
    function applyDealState(r) {
      if (r.deal_unavailable) { state.dealMsg = 'This special deal is no longer active. Normal Marketplace pricing applies.'; state.dealId = ''; }
      else state.dealMsg = '';
    }
    async function loadQuote() {
      const r = await AP.api('/user/checkout/' + encodeURIComponent(state.slug) + '?qty=' + state.qty + dealQs() + couponQs());
      state.quote = r;
      applyDealState(r);
      state.qty = Math.max(1, Math.min(r.max_qty || 1, state.qty));
      if (r.coupon && r.coupon.error) {
        state.couponMsg = r.coupon.error; state.couponOk = false; state.appliedCoupon = null;
      } else if (r.coupon && r.coupon.code) {
        state.couponMsg = r.coupon.code + ' applied — you save ' + AP.money(r.coupon.discount_cents) + '.';
        state.couponOk = true; state.appliedCoupon = r.coupon.code;
      } else if (!state.appliedCoupon) {
        state.couponMsg = ''; state.couponOk = false;
      }
      return r;
    }

    let quote;
    try { quote = await loadQuote(); }
    catch (e) {
      return {
        layout: 'public', title: 'Checkout', activeNav: '',
        html: '<section class="mx-auto max-w-lg px-4 py-16 text-center"><div class="card p-6"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="package-x" class="h-5 w-5 text-[#c81e1e]"></i></div><h1 class="mt-3 text-base font-semibold">Checkout unavailable</h1><p class="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(e.message || 'This product could not be loaded.') + '</p><div class="mt-4 flex flex-wrap justify-center gap-2"><a href="/" data-link class="btn btn-primary"><i data-lucide="store"></i>Browse marketplace</a><a href="/dashboard" data-link class="btn btn-secondary">Go to dashboard</a></div></div></section>'
      };
    }
    const p = quote.product;
    const deal = quote.deal || null;
    const dealTitle = (deal && deal.title) || p.name;
    const dealDesc = (deal && deal.description) || p.short_desc || '';
    const dealUnit = quote.unit_cents != null ? quote.unit_cents : p.final_cents;
    const hasCompare = !!(deal || p.discount_percent > 0);
    const compareCents = deal ? deal.original_price_cents : p.price_cents;
    const compareBadge = deal ? deal.discount_badge : (p.discount_percent > 0 ? p.discount_percent + '% OFF' : '');
    if (!quote.max_qty || quote.max_qty < 1 || p.stock < 1) {
      return {
        layout: 'public', title: 'Checkout', activeNav: '',
        html: '<section class="mx-auto max-w-lg px-4 py-16 text-center"><div class="card p-6"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="package-x" class="h-5 w-5 text-[#c81e1e]"></i></div><h1 class="mt-3 text-base font-semibold">Out of stock</h1><p class="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(p.name) + ' is currently unavailable. Check back soon or browse other listings.</p><div class="mt-4 flex flex-wrap justify-center gap-2"><a href="/" data-link class="btn btn-primary"><i data-lucide="store"></i>Browse marketplace</a><a href="/deals" data-link class="btn btn-secondary">View deals</a></div></div></section>'
      };
    }
    const media = p.image_url
      ? '<img src="' + esc(p.image_url) + '" alt="" class="h-full w-full rounded-[6px] object-cover">'
      : '<span class="text-[20px] leading-none" aria-hidden="true">' + esc(p.emoji || '📦') + '</span>';

    const html =
      '<section class="mx-auto max-w-[1120px] px-4 py-6 sm:py-8">' +
        '<nav class="flex flex-wrap items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400" aria-label="Breadcrumb">' +
          '<a href="/" data-link class="hover:text-[#c81e1e]">Marketplace</a><i data-lucide="chevron-right" class="h-3 w-3"></i>' +
          (p.path ? '<a href="' + esc(p.path) + '" data-link class="hover:text-[#c81e1e]">' + esc(dealTitle) + '</a><i data-lucide="chevron-right" class="h-3 w-3"></i>' : '') +
          '<span class="text-zinc-800 dark:text-zinc-200" aria-current="page">Confirm purchase</span>' +
        '</nav>' +
        '<div class="mt-3 flex flex-wrap items-end justify-between gap-2"><div><h1 class="text-xl font-semibold tracking-tight sm:text-2xl">Confirm purchase</h1><p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Review your order and pay from your crypto-funded wallet balance. Keys are delivered instantly.</p></div><span class="badge badge-success"><i data-lucide="shield-check" class="h-3 w-3"></i>Buyer protected</span></div>' +
        '<div class="alert alert-warn mt-3' + (quote.deal_unavailable ? '' : ' hidden') + '" role="status" data-co-deal-note>' + esc(state.dealMsg || '') + '</div>' +
        '<div class="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">' +
          '<div class="min-w-0 space-y-4 lg:col-span-7">' +
            '<div class="card overflow-hidden">' +
              '<div class="flex flex-col gap-3.5 p-4 sm:flex-row sm:items-start sm:p-5">' +
                '<div class="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900">' + media + '</div>' +
                '<div class="min-w-0 flex-1">' +
                  '<div class="flex flex-wrap items-center gap-1.5"><span class="badge badge-danger">' + esc(p.category) + '</span>' + (p.subcategory ? '<span class="badge">' + esc(p.subcategory) + '</span>' : '') + '<span class="badge">' + esc(p.format || 'KEY') + '</span><span class="badge">' + esc(p.warranty || '30 Days') + ' warranty</span>' + (deal ? '<span class="badge badge-accent"><i data-lucide="flame" class="h-3 w-3"></i>Special Deal</span>' : '') + '</div>' +
                  '<h2 class="mt-1.5 text-base font-semibold leading-snug" data-co-title>' + esc(dealTitle) + '</h2>' +
                  '<p class="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400" data-co-desc>' + esc(dealDesc) + '</p>' +
                  '<div class="mt-2 flex flex-wrap items-baseline gap-2"><span class="mono text-sm font-bold">' + esc(AP.money(dealUnit)) + '</span><span class="text-[11px] text-zinc-500">per unit</span>' + (hasCompare ? '<span class="mono text-[11px] text-zinc-400 line-through">' + esc(AP.money(compareCents)) + '</span><span class="badge badge-accent">' + esc(compareBadge) + '</span>' : '') + '</div>' +
                '</div>' +
              '</div>' +
              '<div class="border-t border-zinc-200 px-4 py-4 dark:border-zinc-800 sm:px-5">' +
                '<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">' +
                  '<div><label class="label" for="co-qty">Quantity</label><div class="mt-1 inline-flex items-center rounded-[4px] border border-zinc-300 dark:border-zinc-700">' +
                    '<button type="button" class="inline-flex h-9 w-9 items-center justify-center text-zinc-600 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-800" data-co-minus aria-label="Decrease quantity"><i data-lucide="minus" class="h-3.5 w-3.5"></i></button>' +
                    '<span class="mono inline-flex h-9 min-w-[44px] items-center justify-center border-x border-zinc-300 text-sm font-semibold dark:border-zinc-700" data-co-qty>' + state.qty + '</span>' +
                    '<button type="button" class="inline-flex h-9 w-9 items-center justify-center text-zinc-600 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-800" data-co-plus aria-label="Increase quantity"><i data-lucide="plus" class="h-3.5 w-3.5"></i></button>' +
                  '</div><p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">Up to <span class="mono font-semibold" data-co-max>' + quote.max_qty + '</span> per order &middot; <span class="mono font-semibold" data-co-stock>' + p.stock + '</span> in stock</p></div>' +
                  '<div class="sm:text-right"><p class="stat-label">Line subtotal</p><p class="mono mt-0.5 text-lg font-bold" data-co-line>' + esc(AP.money(quote.subtotal_cents)) + '</p></div>' +
                '</div>' +
                '<div class="mt-4 rounded-[5px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900">' +
                  '<label class="label" for="co-coupon">Promo code <span class="font-normal normal-case text-zinc-400">(optional)</span></label>' +
                  '<form class="mt-1 flex gap-2" data-co-coupon-form novalidate><input id="co-coupon" name="coupon" class="input mono flex-1 uppercase" placeholder="e.g. WELCOME10" autocomplete="off" maxlength="24" value="' + esc(state.appliedCoupon || state.couponInput || '') + '"><button type="submit" class="btn btn-primary shrink-0" data-co-apply><i data-lucide="tag"></i>Apply</button>' + (state.appliedCoupon ? '<button type="button" class="btn btn-secondary shrink-0" data-co-remove aria-label="Remove coupon"><i data-lucide="x"></i></button>' : '') + '</form>' +
                  '<p class="mt-1.5 text-[11px] font-medium" data-co-coupon-msg role="status"></p>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="card p-4 sm:p-5"><h2 class="text-sm font-semibold">How delivery works</h2><ol class="mt-3 space-y-2.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">' +
              [['wallet', 'Pay from wallet balance', 'The total is debited atomically. If stock, coupon or balance changed, nothing is charged.'], ['key-round', 'Keys reserved instantly', 'Your unique license key or account credentials are revealed right after payment.'], ['shield-check', 'Warranty included', 'Every order carries its listing warranty — request a replacement from Purchases & Keys.']].map((s) => '<li class="flex items-start gap-2.5"><span class="icon-tile-sm"><i data-lucide="' + s[0] + '" class="h-4 w-4 text-[#c81e1e]"></i></span><div><p class="font-semibold text-zinc-900 dark:text-zinc-100">' + s[1] + '</p><p class="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">' + s[2] + '</p></div></li>').join('') +
            '</ol></div>' +
          '</div>' +
          '<div class="lg:col-span-5"><div class="space-y-3 lg:sticky lg:top-[64px]">' +
            '<div class="card p-4 sm:p-5" data-co-receipt>' +
              '<h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="receipt-text" class="h-4 w-4 text-zinc-500"></i>Order receipt</h2>' +
              '<dl class="mt-3 space-y-2 border-t border-zinc-200 pt-3 text-xs dark:border-zinc-800">' +
                '<div class="flex justify-between gap-2"><dt class="text-zinc-500 dark:text-zinc-400">Subtotal <span class="text-[10.5px]">(<span data-co-rqty>' + state.qty + '</span> &times; <span class="mono" data-co-runit>' + esc(AP.money(quote.unit_cents)) + '</span>)</span></dt><dd class="mono font-medium" data-co-subtotal>' + esc(AP.money(quote.subtotal_cents)) + '</dd></div>' +
                '<div class="flex justify-between gap-2"><dt class="text-zinc-500 dark:text-zinc-400">Coupon discount</dt><dd class="mono font-medium text-emerald-700 dark:text-emerald-400" data-co-discount>' + (quote.discount_cents ? '-' + esc(AP.money(quote.discount_cents)) : '$0.00') + '</dd></div>' +
                '<div class="flex justify-between gap-2 border-t border-zinc-200 pt-2.5 text-sm font-semibold dark:border-zinc-800"><dt>Total due</dt><dd class="mono text-base" data-co-total>' + esc(AP.money(quote.total_cents)) + '</dd></div>' +
              '</dl>' +
              '<div class="mt-3 rounded-[5px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900">' +
                '<p class="stat-label">Wallet balance</p>' +
                '<div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs"><span class="mono font-semibold text-zinc-500 dark:text-zinc-400" data-co-before>' + esc(AP.money(quote.balance_before_cents)) + '</span><i data-lucide="arrow-right" class="h-3.5 w-3.5 text-zinc-400"></i><span class="mono text-sm font-bold ' + (quote.sufficient ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#c81e1e] dark:text-rose-300') + '" data-co-after>' + esc(AP.money(quote.balance_after_cents)) + '</span><span class="text-[11px] text-zinc-500 dark:text-zinc-400">after payment</span></div>' +
                '<p class="mt-1.5 text-[11px] font-medium ' + (quote.sufficient ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#c81e1e] dark:text-rose-300') + '" data-co-funds>' + (quote.sufficient ? 'Wallet balance covers this order.' : 'Insufficient balance — deposit crypto to top up.') + '</p>' +
              '</div>' +
              '<div class="alert alert-danger mt-3" role="alert" data-co-error hidden></div>' +
              '<button type="button" class="btn btn-accent btn-lg mt-4 w-full" data-co-pay' + (quote.sufficient ? '' : ' disabled') + '><i data-lucide="lock"></i>Pay with Wallet' + '</button>' +
              '<button type="button" class="btn btn-secondary mt-2 w-full" data-co-deposit><i data-lucide="wallet"></i>Deposit Crypto</button>' +
              '<p class="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400"><i data-lucide="lock" class="mt-px h-3.5 w-3.5 shrink-0"></i>Payment is processed server-side in a single atomic transaction. Clicking twice will not double-charge you.</p>' +
            '</div>' +
          '</div></div>' +
        '</div>' +
      '</section>';

    return {
      layout: 'public', title: 'Confirm purchase', activeNav: '', docTitle: 'Confirm purchase — AccsPoint', html,
      mount(main) {
        const btnPay = main.querySelector('[data-co-pay]');
        const btnDeposit = main.querySelector('[data-co-deposit]');
        const errEl = main.querySelector('[data-co-error]');
        const msgEl = main.querySelector('[data-co-coupon-msg]');

        function paint() {
          const q = state.quote;
          const set = (sel, v) => { const el = main.querySelector(sel); if (el) el.textContent = v; };
          const activeDeal = q.deal || null;
          set('[data-co-title]', (activeDeal && activeDeal.title) || q.product.name);
          set('[data-co-desc]', (activeDeal && activeDeal.description) || q.product.short_desc || '');
          const dealNote = main.querySelector('[data-co-deal-note]');
          if (dealNote) { if (state.dealMsg) { dealNote.textContent = state.dealMsg; dealNote.classList.remove('hidden'); } else dealNote.classList.add('hidden'); }
          set('[data-co-qty]', String(state.qty));
          set('[data-co-rqty]', String(state.qty));
          set('[data-co-runit]', AP.money(q.unit_cents));
          set('[data-co-line]', AP.money(q.subtotal_cents));
          set('[data-co-subtotal]', AP.money(q.subtotal_cents));
          set('[data-co-discount]', q.discount_cents ? '-' + AP.money(q.discount_cents) : '$0.00');
          set('[data-co-total]', AP.money(q.total_cents));
          set('[data-co-before]', AP.money(q.balance_before_cents));
          const after = main.querySelector('[data-co-after]');
          if (after) { after.textContent = AP.money(q.balance_after_cents); after.className = 'mono text-sm font-bold ' + (q.sufficient ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#c81e1e] dark:text-rose-300'); }
          const funds = main.querySelector('[data-co-funds]');
          if (funds) { funds.textContent = q.sufficient ? 'Wallet balance covers this order.' : 'Insufficient balance — deposit crypto to top up.'; funds.className = 'mt-1.5 text-[11px] font-medium ' + (q.sufficient ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#c81e1e] dark:text-rose-300'); }
          const minus = main.querySelector('[data-co-minus]'), plus = main.querySelector('[data-co-plus]');
          if (minus) minus.disabled = state.qty <= 1;
          if (plus) plus.disabled = state.qty >= (q.max_qty || 1);
          if (btnPay) { btnPay.disabled = !q.sufficient || state.busy; btnPay.innerHTML = state.busy ? '<span class="spinner"></span>Processing payment…' : '<i data-lucide="lock"></i>Pay with Wallet'; }
          if (msgEl) {
            msgEl.textContent = state.couponMsg || '';
            msgEl.className = 'mt-1.5 text-[11px] font-medium ' + (state.couponOk ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#c81e1e] dark:text-rose-300');
          }
          const form = main.querySelector('[data-co-coupon-form]');
          if (form) {
            const old = form.querySelector('[data-co-remove]');
            if (state.appliedCoupon && !old) {
              const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-secondary shrink-0'; b.setAttribute('data-co-remove', ''); b.setAttribute('aria-label', 'Remove coupon'); b.innerHTML = '<i data-lucide="x"></i>';
              form.appendChild(b);
              b.addEventListener('click', () => { state.appliedCoupon = null; state.couponMsg = ''; state.couponOk = false; const inp = form.querySelector('input'); if (inp) inp.value = ''; refresh(); });
            } else if (!state.appliedCoupon && old) old.remove();
          }
          if (errEl) { if (state.error) { errEl.textContent = state.error; errEl.classList.remove('hidden'); } else errEl.classList.add('hidden'); }
          if (AP.icons) AP.icons();
        }
        async function refresh() {
          const qtyReq = state.qty, coupon = state.appliedCoupon;
          try {
            const r = await AP.api('/user/checkout/' + encodeURIComponent(state.slug) + '?qty=' + qtyReq + dealQs() + (coupon ? '&coupon=' + encodeURIComponent(coupon) : ''));
            if (state.qty !== qtyReq || state.appliedCoupon !== coupon) return; // stale
            state.quote = r;
            applyDealState(r);
            state.qty = Math.max(1, Math.min(r.max_qty || 1, state.qty));
            if (r.coupon && r.coupon.error) { state.couponMsg = r.coupon.error; state.couponOk = false; state.appliedCoupon = null; }
            else if (r.coupon && r.coupon.code) { state.couponMsg = r.coupon.code + ' applied — you save ' + AP.money(r.coupon.discount_cents) + '.'; state.couponOk = true; state.appliedCoupon = r.coupon.code; }
            else if (!state.appliedCoupon) { state.couponMsg = ''; state.couponOk = false; }
            if (r.max_qty && state.qty > r.max_qty) state.qty = r.max_qty;
          } catch (e) { state.error = e.message; }
          paint();
        }
        async function setQty(n) {
          const max = state.quote.max_qty || 1;
          const next = Math.max(1, Math.min(max, n || 1));
          if (next === state.qty) return;
          state.qty = next; state.error = '';
          paint();
          await refresh();
        }
        main.querySelector('[data-co-minus]').addEventListener('click', () => setQty(state.qty - 1));
        main.querySelector('[data-co-plus]').addEventListener('click', () => setQty(state.qty + 1));
        const cf = main.querySelector('[data-co-coupon-form]');
        cf.addEventListener('submit', async (e) => {
          e.preventDefault();
          const input = cf.querySelector('input');
          const code = input.value.trim().toUpperCase();
          state.error = '';
          if (!code) { state.appliedCoupon = null; state.couponMsg = ''; state.couponOk = false; const b = cf.querySelector('[data-co-apply]'); if (b) { b.disabled = true; b.innerHTML = '<span class="spinner"></span>'; } await refresh(); if (b) { b.disabled = false; b.innerHTML = '<i data-lucide="tag"></i>Apply'; AP.icons(); } return; }
          const btn = cf.querySelector('[data-co-apply]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Checking';
          try {
            const r = await AP.api('/user/checkout/' + encodeURIComponent(state.slug) + '?qty=' + state.qty + dealQs() + '&coupon=' + encodeURIComponent(code));
            state.quote = r;
            applyDealState(r);
            if (r.coupon && r.coupon.code) { state.appliedCoupon = r.coupon.code; state.couponMsg = state.appliedCoupon + ' applied — you save ' + AP.money(r.coupon.discount_cents) + '.'; state.couponOk = true; input.value = state.appliedCoupon; }
            else { state.appliedCoupon = null; state.couponMsg = (r.coupon && r.coupon.error) || 'Invalid coupon code.'; state.couponOk = false; }
          } catch (err) { state.appliedCoupon = null; state.couponMsg = err.message || 'Could not apply this coupon.'; state.couponOk = false; }
          btn.disabled = false; btn.innerHTML = '<i data-lucide="tag"></i>Apply';
          paint();
        });
        btnDeposit.addEventListener('click', () => {
          if (typeof AP.openDepositWizard !== 'function') { AP.navigate('/dashboard?tab=deposits'); return; }
          AP.openDepositWizard({ onDone() { AP.refreshUser().then(() => refresh()); } });
        });
        btnPay.addEventListener('click', async () => {
          if (state.busy) return;
          state.busy = true; state.error = ''; paint();
          try {
            const r = await AP.api('/user/checkout', { method: 'POST', body: { slug: state.slug, qty: state.qty, couponCode: state.appliedCoupon || '', dealId: state.dealId || '' } });
            const code = r.order && r.order.order_code;
            AP.toast('Payment complete. Delivering your keys…');
            if (AP.refreshUser) AP.refreshUser();
            AP.navigate('/order-processing?order=' + encodeURIComponent(code || ''));
            return;
          } catch (err) {
            state.busy = false; state.error = err.message || 'Payment could not be completed.';
            paint();
            try { await loadQuote(); } catch (_) {}
            paint();
          }
        });
        paint();
      }
    };
  }

  // ======================= PROCESSING =======================
  function processingView(ctx) {
    const orderCode = (ctx.query.order || '').toString().trim();
    if (!orderCode) { setTimeout(() => AP.navigate('/dashboard?tab=purchases', { replace: true }), 0); }
    const html =
      '<section class="mx-auto flex min-h-[68vh] max-w-md flex-col items-center justify-center px-4 py-12 text-center">' +
        '<div class="card w-full p-6 sm:p-8">' +
          '<span class="spinner spinner-lg mx-auto text-[#c81e1e]"></span>' +
          '<h1 class="mt-5 text-lg font-semibold tracking-tight">Processing your order</h1>' +
          '<p class="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Securing your key' + (orderCode ? ' for <span class="mono font-semibold text-zinc-800 dark:text-zinc-200">' + esc(orderCode) + '</span>' : '') + '. This takes a few seconds — please keep this page open.</p>' +
          '<div class="mt-5 space-y-2 text-left">' +
            [['check-circle-2', 'Payment confirmed'], ['key-round', 'Reserving unused keys from stock'], ['receipt-text', 'Generating your receipt & warranty']].map((s, i) => '<div class="flex items-center gap-2.5 rounded-[5px] border border-zinc-200 px-3 py-2.5 dark:border-zinc-700" style="animation: apFade .4s ease both; animation-delay:' + (i * 0.25) + 's"><span class="icon-tile-sm"><i data-lucide="' + s[0] + '" class="h-4 w-4 text-[#c81e1e]"></i></span><span class="text-xs font-medium">' + s[1] + '</span></div>').join('') +
          '</div>' +
        '</div>' +
        '<p class="mt-4 text-[11px] text-zinc-400">Order <span class="mono">' + esc(orderCode) + '</span></p>' +
      '</section>';
    return {
      layout: 'public', title: 'Processing order', activeNav: '', docTitle: 'Processing order — AccsPoint', html,
      mount() {
        let t = null;
        if (orderCode) t = setTimeout(() => AP.navigate('/order-success/' + encodeURIComponent(orderCode), { replace: true }), 1700);
        AP.onCleanup(() => { if (t) clearTimeout(t); });
      }
    };
  }

  // ======================= ORDER SUCCESS =======================
  async function orderSuccessView(ctx) {
    const user = AP.state.user;
    if (!user) return authGate(location.pathname);
    if (user.status === 'PENDING') return { layout: 'bare', title: 'Pending approval', html: '<div class="min-h-[70vh]"></div>', mount() { AP.navigate('/pending-approval', { replace: true }); } };
    if (user.status !== 'ACTIVE') return authGate(location.pathname);
    const code = ctx.params.orderCode;
    const r = await AP.api('/user/orders/' + encodeURIComponent(code));
    const o = r.order;
    const allKeys = (o.keys || []).map((k) => k.key_value).join('\n');
    const wi = o.warranty_info || null;
    const wiParas = wi ? [wi.message, wi.instructions, wi.key_security, wi.replacement, wi.support].filter(Boolean) : [];
    const warrantyBlock = (wi && wi.enabled && (wi.heading || wiParas.length))
      ? '<div class="alert alert-warn mt-4"><i data-lucide="triangle-alert" class="mt-px h-4 w-4 shrink-0"></i><div>' +
        (wi.heading ? '<p class="font-semibold">' + esc(wi.heading) + '</p>' : '') +
        wiParas.map((t, i) => '<p class="' + (i === 0 ? 'mt-0.5' : 'mt-1.5') + '">' + esc(t).replace(/\n/g, '<br>') + '</p>').join('') +
        '</div></div>'
      : '';
    const productHref = ctx.query.product ? null : null;
    const html =
      '<section class="mx-auto max-w-[980px] px-4 py-6 sm:py-8">' +
        '<div class="card overflow-hidden">' +
          '<div class="border-b border-zinc-200 bg-emerald-50/70 px-5 py-5 dark:border-zinc-800 dark:bg-emerald-950/20 sm:px-6">' +
            '<div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">' +
              '<div class="flex items-start gap-3.5">' +
                '<span class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[6px] border border-emerald-200 bg-white text-emerald-600 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-400"><i data-lucide="party-popper" class="h-5 w-5"></i></span>' +
                '<div><p class="text-[11px] font-semibold uppercase tracking-[0.1em] text-emerald-700 dark:text-emerald-400">Payment successful</p><h1 class="mt-0.5 text-xl font-semibold tracking-tight sm:text-2xl">Your order is complete</h1><p class="mt-1 max-w-lg text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">' + esc(o.product_name) + ' &times; ' + o.qty + '. Your key' + (o.keys.length === 1 ? ' is' : 's are') + ' ready below and saved in Purchases &amp; Keys.</p></div>' +
              '</div>' +
              '<div class="text-left sm:text-right"><p class="stat-label">Order code</p><p class="mono mt-0.5 text-sm font-bold">' + esc(o.order_code) + '</p><button type="button" class="btn btn-ghost btn-xs mt-1" data-copy="' + esc(o.order_code) + '" data-copy-message="Order code copied"><i data-lucide="copy"></i>Copy code</button></div>' +
            '</div>' +
          '</div>' +
          '<div class="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800 sm:grid-cols-4 sm:px-6">' +
            '<div><p class="stat-label">Subtotal</p><p class="mono mt-1 text-sm font-semibold">' + esc(AP.money(o.subtotal_cents)) + '</p></div>' +
            '<div><p class="stat-label">Discount' + (o.coupon_code ? ' (' + esc(o.coupon_code) + ')' : '') + '</p><p class="mono mt-1 text-sm font-semibold text-emerald-700 dark:text-emerald-400">' + (o.discount_cents ? '-' + esc(AP.money(o.discount_cents)) : '$0.00') + '</p></div>' +
            '<div><p class="stat-label">Total paid</p><p class="mono mt-1 text-sm font-bold">' + esc(AP.money(o.total_cents)) + '</p></div>' +
            '<div><p class="stat-label">Wallet balance</p><p class="mono mt-1 text-[12.5px] font-semibold"><span class="text-zinc-500 dark:text-zinc-400">' + esc(AP.money(o.balance_before_cents)) + '</span> <i data-lucide="arrow-right" class="inline h-3 w-3 text-zinc-400"></i> ' + esc(AP.money(o.balance_after_cents)) + '</p></div>' +
          '</div>' +
          '<div class="px-5 py-5 sm:px-6">' +
            '<div class="flex flex-wrap items-center justify-between gap-2"><h2 class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="key-round" class="h-4 w-4 text-[#c81e1e]"></i>Your key' + (o.keys.length === 1 ? '' : 's') + ' (' + o.keys.length + ')</h2>' + (o.keys.length > 1 ? '<button type="button" class="btn btn-primary btn-sm" data-copy="' + esc(allKeys) + '" data-copy-message="All keys copied"><i data-lucide="copy"></i>Copy All Keys</button>' : '') + '</div>' +
            '<div class="mt-3 space-y-2">' + o.keys.map((k, i) => '<div class="flex flex-col gap-2 rounded-[5px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900 sm:flex-row sm:items-center"><span class="mono inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] bg-white text-[10px] font-bold text-zinc-500 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700">' + (i + 1) + '</span><code class="mono min-w-0 flex-1 break-all text-[12.5px] font-semibold leading-relaxed text-zinc-800 dark:text-zinc-100">' + esc(k.key_value) + '</code><button type="button" class="btn btn-primary btn-sm shrink-0" data-copy="' + esc(k.key_value) + '" data-copy-message="Key copied"><i data-lucide="copy"></i>Copy Key</button></div>').join('') + '</div>' +
            '<div class="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">' +
              '<a href="/dashboard?tab=purchases" data-link class="btn btn-accent btn-lg w-full sm:w-auto sm:min-w-[170px]"><i data-lucide="layout-dashboard"></i>View My Assets</a>' +
              '<a href="/" data-link class="btn btn-secondary btn-lg w-full sm:w-auto"><i data-lucide="store"></i>Continue shopping</a>' +
              (o.product_path ? '<a href="' + esc(o.product_path) + '" data-link class="btn btn-ghost btn-lg w-full sm:w-auto">Product page</a>' : '') +
            '</div>' +
            warrantyBlock +
          '</div>' +
        '</div>' +
        '<div class="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400"><span>Order placed ' + esc(AP.fmtDate(o.created_at, { time: true })) + '</span><a href="/contact" data-link class="font-semibold hover:text-[#c81e1e]">Need help with this order?</a></div>' +
      '</section>';

    return {
      layout: 'public', title: 'Order complete', activeNav: '', docTitle: 'Order ' + o.order_code + ' complete — AccsPoint', html,
      mount() {
        if (o.product_slug) {
          // Replace the last detail link with the real product route from the API.
          const links = document.querySelectorAll('a[href^="/product/"]');
          links.forEach((a) => { a.setAttribute('href', '/product/' + o.product_slug); });
        }
      }
    };
  }

  AP.addRoute('/confirm-purchase/:slug', confirmView);
  AP.addRoute('/order-processing', processingView);
  AP.addRoute('/order-success/:orderCode', orderSuccessView);
})();

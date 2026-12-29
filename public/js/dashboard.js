/* AccsPoint user dashboard: overview, purchases & keys, bids, deposits, activity, security + crypto deposit wizard. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;

  const TABS = [
    { key: 'overview', label: 'Overview', icon: 'layout-dashboard' },
    { key: 'purchases', label: 'Purchases & Keys', icon: 'key-round' },
    { key: 'bids', label: 'Bids', icon: 'gavel' },
    { key: 'deposits', label: 'Deposits', icon: 'wallet' },
    { key: 'activity', label: 'Activity', icon: 'history' },
    { key: 'security', label: 'Security', icon: 'shield-check' }
  ];

  function loginRedirect() {
    return { layout: 'bare', title: 'Sign in', html: '<div class="flex min-h-[70vh] items-center justify-center"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>', mount() { AP.navigate('/login?next=' + encodeURIComponent(location.pathname + location.search), { replace: true }); } };
  }
  function loadingView(title) {
    return { layout: 'dashboard', title: title || 'Dashboard', html: '<div class="mx-auto max-w-[1180px] px-4 py-20 text-center"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>' };
  }
  AP.dashboardLoading = loadingView;

  function tabHref(tab) { return '/dashboard?tab=' + tab; }

  // ======================= DEPOSIT WIZARD =======================
  AP.openDepositWizard = function (opts) {
    opts = opts || {};
    const st = { step: 1, wallets: [], globalMin: 100, loaded: false, loadError: '', amount: '', network: '', txHash: '', deposit: null, busy: false, error: '', timer: null, countdownEnd: 0, done: false, tick: null };
    AP.modal({
      title: 'Deposit Crypto',
      subtitle: 'Crypto-only wallet top-up. Every transaction is checked for duplicates and reviewed manually.',
      size: 'max-w-lg',
      body: '<div data-wiz></div>',
      onClose() {
        if (st.timer) clearTimeout(st.timer);
        if (st.tick) clearInterval(st.tick);
        if (st.done && typeof opts.onDone === 'function') { try { opts.onDone(st.deposit); } catch (e) {} }
      },
      onMount({ body, close }) {
        const root = body.querySelector('[data-wiz]');

        function selectedWallet() { return st.wallets.find((w) => w.network === st.network) || null; }
        function minFor(w) { return w ? Math.max(100, w.min_amount_cents || 100, st.globalMin || 0) : Math.max(100, st.globalMin || 0); }
        function stepsBar() {
          const names = ['Amount', 'Send & TXID', 'Verifying', 'Pending review'];
          return '<ol class="mb-4 grid grid-cols-4 gap-1.5" aria-label="Deposit progress">' + names.map((nm, i) => {
            const n = i + 1, on = st.step === n, done = st.step > n;
            return '<li class="flex flex-col items-center gap-1 text-center"><span class="mono inline-flex h-6 w-6 items-center justify-center rounded-[4px] text-[10.5px] font-bold ' + (on ? 'bg-[#c81e1e] text-white' : done ? 'bg-emerald-600 text-white' : 'border border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400') + '">' + (done ? '✓' : n) + '</span><span class="text-[10px] font-semibold ' + (on ? 'text-zinc-900 dark:text-zinc-100' : 'text-zinc-500 dark:text-zinc-400') + '">' + nm + '</span></li>';
          }).join('') + '</ol>';
        }
        function errorBox(msg) {
          if (!msg) return '';
          return '<div class="alert alert-danger mb-3" role="alert"><i data-lucide="alert-circle" class="mt-px h-4 w-4 shrink-0"></i><span data-wiz-error>' + esc(msg) + '</span></div>';
        }
        function bindStep1() {
          const amt = root.querySelector('[name="amount"]');
          root.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => { amt.value = b.getAttribute('data-quick'); amt.dispatchEvent(new Event('input')); }));
          const net = root.querySelector('[name="network"]');
          const minNote = root.querySelector('[data-min-note]');
          function paintMin() {
            const w = selectedWallet();
            st.network = net.value;
            minNote.textContent = w ? ('Minimum for ' + w.label + ': ' + AP.money(minFor(w))) : 'Select a network to see its minimum.';
          }
          net.addEventListener('change', paintMin);
          paintMin();
          root.querySelector('[data-wiz-next]').addEventListener('click', () => {
            const amountStr = amt.value.trim().replace(/[$,\s]/g, '');
            const w = selectedWallet();
            if (!w) { st.error = 'Choose a deposit network.'; render(); return; }
            if (!/^\d+(\.\d{1,2})?$/.test(amountStr)) { st.error = 'Enter a valid USD amount (e.g. 25 or 25.00).'; render(); return; }
            const cents = Math.round(Number(amountStr) * 100);
            const minC = minFor(w);
            if (cents < minC) { st.error = 'Minimum deposit for ' + w.label + ' is ' + AP.money(minC) + '.'; render(); return; }
            if (cents > 100000000) { st.error = 'Deposit amount is too large. Contact support for OTC deposits.'; render(); return; }
            st.error = ''; st.amount = amountStr; st.network = w.network; st.step = 2; render();
          });
        }
        function bindStep2() {
          root.querySelector('[data-wiz-back]').addEventListener('click', () => { st.error = ''; st.step = 1; render(); });
          const txInput = root.querySelector('[name="txHash"]');
          txInput.addEventListener('input', () => { txInput.classList.remove('border-[#c81e1e]'); const e = root.querySelector('[data-wiz-error]'); if (e) e.textContent = ''; });
          root.querySelector('[data-wiz-submit]').addEventListener('click', async () => {
            if (st.busy) return;
            const tx = txInput.value.trim();
            if (tx.length < 10) { st.error = 'Please paste the full transaction ID (TXID) from your wallet or exchange.'; render(); return; }
            if (!/^[A-Za-z0-9:_+/=.-]{10,200}$/.test(tx)) { st.error = 'TXID contains invalid characters. Paste it exactly as shown in your wallet.'; render(); return; }
            st.busy = true; st.error = ''; st.txHash = tx; render();
            try {
              const r = await AP.api('/user/deposits', { method: 'POST', body: { network: st.network, amount: st.amount, txHash: tx } });
              st.deposit = r.deposit; st.busy = false; st.done = true; st.step = 3;
              if (AP.state.user) { /* balance unchanged until approval */ }
              render();
              st.timer = setTimeout(() => { st.step = 4; st.countdownEnd = Date.now() + 30 * 60 * 1000; render(); }, 2300);
            } catch (ex) {
              st.busy = false; st.error = ex.message || 'Deposit could not be submitted. Please try again.';
              const dup = ex.data && ex.data.code === 'DUPLICATE_TX';
              render();
              const e = root.querySelector('[data-wiz-error]'); if (e) e.textContent = ex.message;
              const box = root.querySelector('[data-dup-box]'); if (dup && box) box.classList.remove('hidden');
              const inp = root.querySelector('[name="txHash"]'); if (inp) { inp.classList.add('border-[#c81e1e]'); inp.focus(); }
            }
          });
        }
        function qrBlock(address) {
          let svg = '';
          try { if (window.qrcode) { const qr = window.qrcode(0, 'M'); qr.addData(address); qr.make(); svg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } } catch (e) { svg = ''; }
          if (!svg) return '';
          return '<div class="flex flex-col items-center gap-1.5"><div class="h-36 w-36 rounded-[5px] border border-zinc-200 bg-white p-2 [&_svg]:block [&_svg]:h-full [&_svg]:w-full" data-qr aria-label="QR code for deposit address">' + svg + '</div><span class="text-[10.5px] text-zinc-500 dark:text-zinc-400">Scan with your wallet app</span></div>';
        }
        function render() {
          if (st.tick) { clearInterval(st.tick); st.tick = null; }
          if (!st.loaded && !st.loadError) {
            root.innerHTML = '<div class="py-10 text-center text-xs text-zinc-500"><span class="spinner mr-2 align-middle"></span>Loading deposit networks…</div>';
            return;
          }
          if (st.loadError) {
            root.innerHTML = '<div class="alert alert-danger" role="alert"><i data-lucide="alert-circle" class="mt-px h-4 w-4 shrink-0"></i><div><p class="font-semibold">Deposit networks unavailable</p><p class="mt-0.5">' + esc(st.loadError) + '</p></div></div>';
            AP.icons(); return;
          }
          let html = stepsBar();
          if (st.step === 1) {
            const w = selectedWallet();
            html += '<form data-step1 novalidate>' + errorBox(st.error) +
              '<div><label class="label" for="wiz-amount">Amount in USD</label><div class="relative"><span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-semibold text-zinc-400">$</span><input id="wiz-amount" name="amount" class="input mono !h-10 pl-7 text-[15px] font-semibold" inputmode="decimal" placeholder="25.00" value="' + esc(st.amount) + '" autocomplete="off" autofocus></div>' +
              '<div class="mt-2 flex flex-wrap items-center gap-1.5">' + [10, 25, 50, 100].map((v) => '<button type="button" class="btn btn-secondary btn-sm mono" data-quick="' + v + '">$' + v + '</button>').join('') + '<span class="ml-auto text-[11px] text-zinc-500 dark:text-zinc-400" data-min-note></span></div></div>' +
              '<div class="mt-3.5"><label class="label" for="wiz-network">Network</label><select id="wiz-network" name="network" class="input">' + st.wallets.map((w) => '<option value="' + esc(w.network) + '"' + (st.network === w.network ? ' selected' : '') + '>' + esc(w.label) + ' — min ' + esc(AP.money(minFor(w))) + '</option>').join('') + '</select><p class="field-hint">USDT networks and Binance Pay are supported. Balances are credited after manual verification.</p></div>' +
              '<div class="mt-4 rounded-[5px] border border-zinc-200 bg-zinc-50 p-3 text-[11.5px] leading-relaxed text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"><p class="flex items-start gap-2"><i data-lucide="info" class="mt-px h-3.5 w-3.5 shrink-0 text-[#c81e1e]"></i><span>Deposits are crypto-only. Choose an amount and network, send the exact amount, then paste your transaction ID (TXID) so support can credit your wallet.</span></p></div>' +
              '<div class="mt-4 flex justify-end"><button type="button" class="btn btn-accent btn-lg w-full sm:w-auto sm:min-w-[150px]" data-wiz-next' + (st.wallets.length ? '' : ' disabled') + '>Continue<i data-lucide="arrow-right"></i></button></div></form>';
          } else if (st.step === 2) {
            const w = selectedWallet();
            const cents = Math.round(Number(st.amount) * 100);
            html += '<div data-step2>' + errorBox(st.error) +
              '<div class="flex flex-wrap items-center justify-between gap-2 rounded-[5px] border border-zinc-200 bg-zinc-50 px-3 py-2.5 dark:border-zinc-700 dark:bg-zinc-900"><div><p class="stat-label">You send</p><p class="mono text-lg font-bold">' + esc(AP.money(cents)) + '</p></div><div class="text-right"><p class="stat-label">Network</p><p class="text-xs font-semibold">' + esc(w.label) + '</p><p class="mono text-[10.5px] text-zinc-500">' + esc(w.network) + '</p></div></div>' +
              '<div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">' +
                '<div><p class="label">Deposit address</p><div class="flex items-start gap-2 rounded-[5px] border border-zinc-200 bg-white p-2.5 dark:border-zinc-700 dark:bg-zinc-900"><code class="mono min-w-0 flex-1 break-all text-[11.5px] leading-relaxed text-zinc-800 dark:text-zinc-100">' + esc(w.address) + '</code><button type="button" class="btn btn-primary btn-sm shrink-0" data-copy="' + esc(w.address) + '" data-copy-message="Deposit address copied"><i data-lucide="copy"></i>Copy</button></div>' +
                '<p class="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">Send only <strong class="font-semibold text-zinc-800 dark:text-zinc-100">' + esc(w.label) + '</strong> to this address.</p></div>' +
                qrBlock(w.address) +
              '</div>' +
              '<div class="alert alert-warn mt-3"><i data-lucide="triangle-alert" class="mt-px h-4 w-4 shrink-0"></i><div><p class="font-semibold">Send on the correct network only</p><p class="mt-0.5">' + esc(w.warning || 'Only send the supported asset on the selected network.') + ' Transfers sent on the wrong network or to the wrong address cannot be recovered. Deposits that cannot be auto-verified are reviewed manually by support.</p></div></div>' +
              '<div class="mt-3.5"><label class="label" for="wiz-tx">Transaction ID (TXID / hash)</label><textarea id="wiz-tx" name="txHash" class="input mono" rows="2" placeholder="Paste the transaction hash from your wallet or exchange" spellcheck="false" autocomplete="off" maxlength="200">' + esc(st.txHash) + '</textarea><p class="field-hint">A TXID can only be claimed once. If you already submitted this TXID, paste your new deposit transaction ID.</p><p class="field-error hidden" data-dup-box>' + esc('This TX ID has already been claimed. Please paste your new deposit transaction ID.') + '</p></div>' +
              '<div class="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between"><button type="button" class="btn btn-secondary btn-lg" data-wiz-back' + (st.busy ? ' disabled' : '') + '><i data-lucide="arrow-left"></i>Back</button><button type="button" class="btn btn-accent btn-lg sm:min-w-[190px]" data-wiz-submit' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '<span class="spinner"></span>Submitting…' : '<i data-lucide="send"></i>I\'ve Sent It — Verify') + '</button></div></div>';
          } else if (st.step === 3) {
            html += '<div class="py-10 text-center" data-step3><span class="spinner spinner-lg text-[#c81e1e]"></span><h3 class="mt-4 text-sm font-semibold">Verifying transaction on the blockchain…</h3><p class="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Checking the network, confirmations and TXID uniqueness for <span class="mono">' + esc(st.deposit ? st.deposit.ref : '') + '</span>. This usually takes a few seconds.</p><div class="mx-auto mt-5 h-1.5 w-48 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"><div class="h-full w-1/2 animate-pulse rounded-full bg-[#c81e1e]"></div></div></div>';
          } else if (st.step === 4) {
            const d = st.deposit || {};
            const remaining = Math.max(0, st.countdownEnd - Date.now());
            const cfg = AP.state.config || {};
            const tg = cfg.support_telegram || 'https://t.me/accspoint_support';
            html += '<div data-step4>' +
              '<div class="flex items-start gap-3 rounded-[5px] border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/60 dark:bg-amber-950/30"><span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-amber-200 bg-white text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300"><i data-lucide="hourglass" class="h-4 w-4"></i></span><div><h3 class="text-sm font-semibold text-amber-900 dark:text-amber-200">Deposit submitted for manual review</h3><p class="mt-1 text-xs leading-relaxed text-amber-800 dark:text-amber-200/90">Transaction could not be auto-verified. Support can approve your deposit manually.</p></div></div>' +
              '<dl class="mt-3.5 divide-y divide-zinc-200 rounded-[5px] border border-zinc-200 text-xs dark:divide-zinc-800 dark:border-zinc-700">' +
                '<div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"><dt class="text-zinc-500 dark:text-zinc-400">Ref ID</dt><dd class="mono font-bold text-zinc-900 dark:text-zinc-100">' + esc(d.ref || '') + '</dd></div>' +
                '<div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"><dt class="text-zinc-500 dark:text-zinc-400">Amount</dt><dd class="mono font-semibold">' + esc(AP.money(d.amount_cents)) + '</dd></div>' +
                '<div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"><dt class="text-zinc-500 dark:text-zinc-400">Network</dt><dd class="font-semibold">' + esc(d.network) + '</dd></div>' +
                '<div class="px-3.5 py-2.5"><dt class="text-zinc-500 dark:text-zinc-400">TXID</dt><dd class="mt-1 flex items-start gap-2"><span class="mono min-w-0 flex-1 break-all text-[11px] leading-relaxed">' + esc(d.tx_hash || '') + '</span><button type="button" class="btn btn-secondary btn-xs shrink-0" data-copy="' + esc(d.tx_hash || '') + '" data-copy-message="TXID copied"><i data-lucide="copy"></i>Copy</button></dd></div>' +
                '<div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"><dt class="text-zinc-500 dark:text-zinc-400">Status</dt><dd><span class="badge badge-warn">PENDING MANUAL APPROVAL</span></dd></div>' +
                '<div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"><dt class="text-zinc-500 dark:text-zinc-400">Expected review window</dt><dd class="mono text-sm font-bold text-[#c81e1e] dark:text-rose-300" data-wiz-countdown>' + esc(AP.clock(remaining / 1000)) + '</dd></div>' +
              '</dl>' +
              '<p class="mt-2 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">Our team reviews deposits within 30 minutes during normal hours. You will receive a notification the moment your wallet is credited — no need to keep this window open.</p>' +
              '<div class="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">' +
                '<button type="button" class="btn btn-accent btn-lg w-full" data-wiz-contact><i data-lucide="headset"></i>Direct Message Contact</button>' +
                '<a href="' + esc(tg) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-lg w-full"><i data-lucide="send"></i>Telegram Support</a>' +
              '</div>' +
              '<button type="button" class="btn btn-ghost mt-2 w-full" data-wiz-finish>View my deposits<i data-lucide="arrow-right"></i></button>' +
            '</div>';
          }
          root.innerHTML = html;
          AP.icons();
          if (st.step === 1 && !root.querySelector('[name="amount"]').value) { st.amount = ''; }
          if (st.step === 1) bindStep1();
          else if (st.step === 2) bindStep2();
          else if (st.step === 4) {
            const cd = root.querySelector('[data-wiz-countdown]');
            st.tick = setInterval(() => {
              if (!document.body.contains(cd)) { clearInterval(st.tick); return; }
              const rem = st.countdownEnd - Date.now();
              if (rem <= 0) { cd.textContent = '00:00 — contact support'; clearInterval(st.tick); }
              else cd.textContent = AP.clock(rem / 1000);
            }, 1000);
            root.querySelector('[data-wiz-contact]').addEventListener('click', () => { close(); if (AP.openChat) AP.openChat(); else AP.openDirectContact(); });
            root.querySelector('[data-wiz-finish]').addEventListener('click', () => { close(); if (typeof opts.onDone === 'function') opts.onDone(st.deposit); });
          }
        }
        render();
        AP.api('/public/wallets').then((r) => {
          st.wallets = r.wallets || []; st.globalMin = r.global_min_cents || 100; st.loaded = true;
          if (st.wallets.length && !st.network) st.network = st.wallets[0].network;
          render();
        }).catch((e) => { st.loadError = e.message || 'Could not load wallets.'; render(); });
      }
    });
  };

  // ======================= DASHBOARD VIEW =======================
  async function dashboardView(ctx) {
    const user = AP.state.user;
    if (!user) return loginRedirect();
    if (user.status === 'PENDING') { return { layout: 'bare', title: 'Pending approval', html: '<div class="flex min-h-[70vh] items-center justify-center"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>', mount() { AP.navigate('/pending-approval', { replace: true }); } }; }
    if (user.status !== 'ACTIVE') return loginRedirect();
    const tabs = TABS.map((t) => t.key);
    const tab = tabs.includes(ctx.query.tab) ? ctx.query.tab : 'overview';
    const q = ctx.query;

    // Data fetching per tab
    const calls = [AP.api('/user/overview')];
    if (tab === 'purchases') calls.push(AP.api('/user/orders?' + new URLSearchParams({ search: q.search || '', page: q.page || '1', limit: '5' }).toString()));
    else if (tab === 'bids') calls.push(AP.api('/user/bids'));
    else if (tab === 'deposits') calls.push(AP.api('/user/deposits?' + new URLSearchParams({ page: q.page || '1', limit: '5' }).toString()));
    else if (tab === 'activity') calls.push(AP.api('/user/activity?' + new URLSearchParams({ action: q.action || 'ALL', page: q.page || '1', limit: '8' }).toString()));
    const results = await Promise.all(calls);
    const ov = results[0];
    if (ov.user) { AP.state.user = ov.user; user.balance_cents = ov.user.balance_cents; }
    const stats = ov.stats || {};
    if (ov.stats && typeof ov.stats.unread_notifications === 'number') { AP.state.unread = ov.stats.unread_notifications; AP.updateUnreadBadges(); }

    const walletStrip =
      '<section class="card p-4 sm:p-5">' +
        '<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">' +
          '<div class="min-w-0">' +
            '<div class="flex flex-wrap items-center gap-2"><p class="stat-label">Available Wallet Balance</p>' + (stats.pending_deposits_count ? '<span class="badge badge-warn">' + stats.pending_deposits_count + ' deposit' + (stats.pending_deposits_count === 1 ? '' : 's') + ' pending review</span>' : '') + '</div>' +
            '<p class="mono mt-1.5 text-[28px] font-bold leading-none text-zinc-900 dark:text-zinc-100 sm:text-[32px]" data-wallet-balance>' + esc(AP.money(user.balance_cents)) + '</p>' +
            '<p class="mt-2 text-[11.5px] text-zinc-500 dark:text-zinc-400">Hi ' + esc((user.name || '').split(' ')[0]) + ' — wallet funds are used for instant key purchases and auction bids. Deposits are crypto-only.</p>' +
          '</div>' +
          '<div class="flex shrink-0 flex-col gap-2 xs:flex-row sm:flex-row">' +
            '<button type="button" class="btn btn-accent btn-lg w-full sm:w-auto" data-open-deposit><i data-lucide="plus"></i>Deposit Crypto</button>' +
            '<a href="/" data-link class="btn btn-secondary btn-lg w-full sm:w-auto"><i data-lucide="store"></i>Buy Keys</a>' +
          '</div>' +
        '</div>' +
      '</section>';

    const tabNav = '<nav class="mt-4 flex items-center gap-5 overflow-x-auto border-b border-zinc-200 px-1 no-scrollbar dark:border-zinc-800" aria-label="Dashboard sections">' +
      TABS.map((t) => '<a href="' + tabHref(t.key) + '" data-link class="nav-tab pb-0 ' + (tab === t.key ? 'nav-tab-active' : '') + '"' + (tab === t.key ? ' aria-current="page"' : '') + '><i data-lucide="' + t.icon + '" class="h-3.5 w-3.5"></i>' + t.label + (t.key === 'deposits' && stats.pending_deposits_count ? '<span class="badge badge-warn ml-0.5">' + stats.pending_deposits_count + '</span>' : '') + '</a>').join('') +
    '</nav>';

    let content = '';
    if (tab === 'overview') {
      const cards = [
        { label: 'Total orders', value: String(stats.orders_count || 0), sub: 'Completed purchases', icon: 'shopping-bag', tone: 'text-zinc-500' },
        { label: 'Keys owned', value: String(stats.keys_count || 0), sub: 'Across all orders', icon: 'key-round', tone: 'text-zinc-500' },
        { label: 'Total spent', value: AP.money(stats.total_spent_cents || 0), sub: 'From wallet balance', icon: 'receipt-text', tone: 'text-zinc-500', mono: true },
        { label: 'Active bids', value: String(stats.active_bids || 0), sub: 'Auctions still live', icon: 'gavel', tone: 'text-zinc-500' }
      ];
      content =
        (stats.pending_deposits_count ? '<div class="alert alert-warn mt-4"><i data-lucide="hourglass" class="mt-px h-4 w-4 shrink-0"></i><div><p class="font-semibold">' + stats.pending_deposits_count + ' crypto deposit' + (stats.pending_deposits_count === 1 ? '' : 's') + ' awaiting manual approval</p><p class="mt-0.5">Total pending: <span class="mono font-semibold">' + esc(AP.money(stats.pending_deposits_cents)) + '</span>. Support reviews deposits within 30 minutes — <a href="/dashboard?tab=deposits" data-link class="font-semibold underline">view deposits</a>.</p></div></div>' : '') +
        (stats.support_unread ? '<div class="alert alert-info mt-4"><i data-lucide="message-square-text" class="mt-px h-4 w-4 shrink-0"></i><div class="flex flex-wrap items-center justify-between gap-2"><p>You have <strong>' + stats.support_unread + '</strong> unread support ' + (stats.support_unread === 1 ? 'reply' : 'replies') + '.</p><button type="button" class="btn btn-primary btn-sm" data-open-messenger><i data-lucide="message-square-text"></i>Open chat</button></div></div>' : '') +
        '<div class="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">' + cards.map((c) => '<div class="card p-4"><div class="flex items-center justify-between gap-2"><p class="stat-label">' + c.label + '</p><span class="icon-tile-sm"><i data-lucide="' + c.icon + '" class="h-4 w-4 ' + c.tone + '"></i></span></div><p class="' + (c.mono ? 'mono ' : '') + 'mt-2 text-[22px] font-bold leading-none text-zinc-900 dark:text-zinc-100">' + esc(c.value) + '</p><p class="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">' + c.sub + '</p></div>').join('') + '</div>' +
        '<div class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">' +
          '<div class="card lg:col-span-7"><div class="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><h2 class="text-sm font-semibold">Recent orders</h2><a href="/dashboard?tab=purchases" data-link class="text-[11.5px] font-semibold text-[#c81e1e] hover:underline">View all</a></div>' +
            ((ov.recent_orders || []).length ? '<div class="divide-y divide-zinc-100 dark:divide-zinc-800">' + ov.recent_orders.map((o) => '<div class="flex flex-wrap items-center gap-3 px-4 py-3"><span class="icon-tile-sm"><i data-lucide="package" class="h-4 w-4 text-zinc-500"></i></span><div class="min-w-0 flex-1"><p class="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">' + esc(o.product_name) + '</p><p class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="mono">' + esc(o.order_code) + '</span> &middot; ' + esc(AP.fmtDate(o.created_at, { time: true })) + ' &middot; ' + o.keys.length + ' key' + (o.keys.length === 1 ? '' : 's') + '</p></div><div class="text-right"><p class="mono text-xs font-bold">' + esc(AP.money(o.total_cents)) + '</p>' + AP.statusBadge(o.status) + '</div><a href="/dashboard?tab=purchases&search=' + encodeURIComponent(o.order_code) + '" data-link class="btn btn-secondary btn-sm">View keys</a></div>').join('') + '</div>' : '<div class="px-4 py-10 text-center text-xs text-zinc-500">No orders yet. <a href="/" data-link class="link">Browse the marketplace</a> to buy your first key.</div>') +
          '</div>' +
          '<div class="flex flex-col gap-4 lg:col-span-5">' +
            '<div class="card"><div class="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><h2 class="text-sm font-semibold">Recent deposits</h2><a href="/dashboard?tab=deposits" data-link class="text-[11.5px] font-semibold text-[#c81e1e] hover:underline">View all</a></div>' +
              ((ov.recent_deposits || []).length ? '<div class="divide-y divide-zinc-100 dark:divide-zinc-800">' + ov.recent_deposits.map((d) => '<div class="flex items-center justify-between gap-2 px-4 py-2.5"><div class="min-w-0"><p class="mono text-xs font-semibold">' + esc(AP.money(d.amount_cents)) + ' <span class="font-sans font-normal text-zinc-500">via ' + esc(d.network) + '</span></p><p class="mono mt-0.5 text-[10.5px] text-zinc-500">' + esc(d.ref) + ' &middot; ' + esc(AP.fmtDate(d.created_at)) + '</p></div>' + AP.statusBadge(d.status) + '</div>').join('') + '</div>' : '<div class="px-4 py-8 text-center text-xs text-zinc-500">No deposits yet. <button type="button" class="link" data-open-deposit>Deposit crypto</button></div>') +
            '</div>' +
            '<div class="card"><div class="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><h2 class="text-sm font-semibold">Notifications</h2><a href="/dashboard?tab=activity" data-link class="text-[11.5px] font-semibold text-[#c81e1e] hover:underline">Activity</a></div>' +
              ((ov.recent_notifications || []).length ? '<div class="divide-y divide-zinc-100 dark:divide-zinc-800">' + ov.recent_notifications.map((n) => '<div class="flex items-start gap-2.5 px-4 py-2.5"><span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-[1px] ' + (n.is_read ? 'bg-zinc-300 dark:bg-zinc-700' : 'bg-[#c81e1e]') + '"></span><div class="min-w-0 flex-1"><p class="truncate text-xs font-semibold">' + esc(n.title) + '</p><p class="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(n.body) + '</p><p class="mt-0.5 text-[10.5px] text-zinc-400">' + esc(AP.timeAgo(n.created_at)) + '</p></div></div>').join('') + '</div>' : '<div class="px-4 py-8 text-center text-xs text-zinc-500">No notifications yet.</div>') +
            '</div>' +
          '</div>' +
        '</div>';
    } else if (tab === 'purchases') {
      const data = results[1];
      const orders = data.orders || [];
      content =
        '<div class="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">' +
          '<form class="flex flex-1 gap-2" data-order-search role="search"><label class="sr-only" for="order-search">Search orders</label><div class="relative flex-1 sm:max-w-xs"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="order-search" name="search" value="' + esc(q.search || '') + '" class="input pl-8" placeholder="Search order code or product…"></div><button type="submit" class="btn btn-primary">Search</button>' + (q.search ? '<button type="button" class="btn btn-secondary" data-clear-order-search>Clear</button>' : '') + '</form>' +
          '<p class="text-[11.5px] text-zinc-500 dark:text-zinc-400">' + data.pagination.total + ' order' + (data.pagination.total === 1 ? '' : 's') + ' &middot; Keys are revealed only to you</p>' +
        '</div>' +
        (orders.length ? '<div class="mt-4 space-y-3.5">' + orders.map((o) => {
          const allKeys = o.keys.map((k) => k.key_value).join('\n');
          const wi = o.warranty_info;
          const wiParas = wi ? [wi.message, wi.instructions, wi.key_security, wi.replacement, wi.support].filter(Boolean) : [];
          const wiHtml = (wi && wi.enabled && (wi.heading || wiParas.length))
            ? '<div class="mt-3 rounded-[5px] border border-zinc-200 bg-zinc-50 px-3 py-2.5 dark:border-zinc-700 dark:bg-zinc-900">' +
              (wi.heading ? '<p class="text-[11.5px] font-semibold text-zinc-900 dark:text-zinc-100">' + esc(wi.heading) + '</p>' : '') +
              wiParas.map((t) => '<p class="mt-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(t).replace(/\n/g, '<br>') + '</p>').join('') + '</div>'
            : '';
          return '<article class="card overflow-hidden">' +
            '<div class="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 bg-zinc-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/40">' +
              '<div class="min-w-0"><div class="flex flex-wrap items-center gap-2"><span class="mono text-xs font-bold text-zinc-900 dark:text-zinc-100">' + esc(o.order_code) + '</span>' + AP.statusBadge(o.status) + (o.coupon_code ? '<span class="badge badge-accent">' + esc(o.coupon_code) + '</span>' : '') + '</div>' +
              '<h3 class="mt-1.5 text-sm font-semibold leading-snug text-zinc-900 dark:text-zinc-100">' + esc(o.product_name) + '</h3>' +
              '<p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">' + esc(AP.fmtDate(o.created_at, { time: true })) + ' &middot; Qty ' + o.qty + ' &times; <span class="mono">' + esc(AP.money(o.unit_price_cents)) + '</span>' + (o.discount_cents ? ' &middot; Discount <span class="mono">-' + esc(AP.money(o.discount_cents)) + '</span>' : '') + '</p></div>' +
              '<div class="text-right"><p class="stat-label">Paid from wallet</p><p class="mono mt-0.5 text-lg font-bold text-zinc-900 dark:text-zinc-100">' + esc(AP.money(o.total_cents)) + '</p>' + (o.warranty_until ? '<p class="mt-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">Warranty until ' + esc(AP.fmtDate(o.warranty_until)) + '</p>' : '') + '</div>' +
            '</div>' +
            '<div class="px-4 py-3.5">' +
              '<div class="flex flex-wrap items-center justify-between gap-2"><h4 class="text-[11.5px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Your key' + (o.keys.length === 1 ? '' : 's') + ' (' + o.keys.length + ')</h4>' + (o.keys.length > 1 ? '<button type="button" class="btn btn-primary btn-sm" data-copy="' + esc(allKeys) + '" data-copy-message="All keys copied"><i data-lucide="copy"></i>Copy All Keys</button>' : '') + '</div>' +
              '<div class="mt-2 space-y-2">' + o.keys.map((k, i) => '<div class="flex items-start gap-2 rounded-[5px] border border-zinc-200 bg-white p-2.5 dark:border-zinc-700 dark:bg-zinc-900"><span class="mono inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] bg-zinc-100 text-[10px] font-bold text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">' + (i + 1) + '</span><code class="mono min-w-0 flex-1 break-all text-[12px] leading-relaxed text-zinc-800 dark:text-zinc-100">' + esc(k.key_value) + '</code><button type="button" class="btn btn-primary btn-sm shrink-0" data-copy="' + esc(k.key_value) + '" data-copy-message="Key copied"><i data-lucide="copy"></i>Copy Key</button></div>').join('') + '</div>' +
              wiHtml + '<div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800"><p class="text-[11px] text-zinc-500 dark:text-zinc-400">Key not working? Request a warranty replacement and support will swap it.</p>' + '<div class="flex flex-wrap gap-1.5">' + (o.status === 'COMPLETED' ? '<button type="button" class="btn btn-secondary btn-sm" data-replace-order="' + o.id + '" data-order-code="' + esc(o.order_code) + '"><i data-lucide="shield-alert"></i>Request Warranty Replacement</button>' : '<span class="badge badge-danger">Refunded — warranty void</span>') + '<a href="/product/' + encodeURIComponent(o.product_slug) + '" data-link class="btn btn-ghost btn-sm hidden">Details</a></div></div>' +
            '</div>' +
          '</article>';
        }).join('') + '</div><div class="mt-5">' + AP.pager(data.pagination) + '</div>'
          : '<div class="card mt-4 px-6 py-14 text-center"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="key-round" class="h-5 w-5 text-zinc-400"></i></div><h2 class="mt-3 text-sm font-semibold">' + (q.search ? 'No orders match your search' : 'No purchases yet') + '</h2><p class="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + (q.search ? 'Try a different order code or product name.' : 'Once you buy a key it appears here instantly with Copy Key and warranty replacement controls.') + '</p>' + (q.search ? '<button type="button" class="btn btn-secondary mt-4" data-clear-order-search>Clear search</button>' : '<a href="/" data-link class="btn btn-primary mt-4"><i data-lucide="store"></i>Browse marketplace</a>') + '</div>');
    } else if (tab === 'bids') {
      const bids = results[1].bids || [];
      content = '<div class="mt-4 flex flex-wrap items-center justify-between gap-2"><p class="text-xs text-zinc-500 dark:text-zinc-400">' + bids.length + ' bid' + (bids.length === 1 ? '' : 's') + ' placed. Outbid? Jump back to the auction before it ends.</p><a href="/deals#auctions" data-link class="btn btn-secondary btn-sm"><i data-lucide="gavel"></i>View live auctions</a></div>' +
        (bids.length ? '<div class="card mt-3 overflow-hidden"><div class="overflow-x-auto"><table class="rtable"><thead><tr><th>Auction</th><th>Your bid</th><th>Top bid</th><th>Status</th><th>Ended / Ends</th><th>Placed</th><th></th></tr></thead><tbody>' +
          bids.map((b) => '<tr><td data-label="Auction" class="stack-cell"><div class="flex items-center gap-2"><span class="icon-tile-sm text-sm">' + esc(b.emoji || '⚡') + '</span><div><p class="text-xs font-semibold leading-snug">' + esc(b.title) + '</p><p class="mono mt-0.5 text-[10.5px] text-zinc-500">' + esc(b.auction_code) + '</p></div></div></td><td data-label="Your bid"><span class="mono font-semibold">' + esc(AP.money(b.amount_cents)) + '</span></td><td data-label="Top bid"><span class="mono">' + esc(AP.money(b.top_bid_cents)) + '</span></td><td data-label="Status">' + AP.statusBadge(b.status) + '</td><td data-label="Ends" class="text-xs text-zinc-500">' + esc(AP.fmtDate(b.ends_at, { time: true })) + '</td><td data-label="Placed" class="text-xs text-zinc-500">' + esc(AP.fmtDate(b.created_at, { time: true })) + '</td><td data-label="" class="stack-cell sm:text-right">' + (b.status === 'OUTBID' ? '<a href="/deals#auctions" data-link class="btn btn-primary btn-sm">Bid again</a>' : '') + '</td></tr>').join('') +
          '</tbody></table></div></div>'
          : '<div class="card mt-3 px-6 py-14 text-center"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="gavel" class="h-5 w-5 text-zinc-400"></i></div><h2 class="mt-3 text-sm font-semibold">No bids yet</h2><p class="mx-auto mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">Join a live auction on the Special Deals page. Bids are paid from your wallet if you win.</p><a href="/deals#auctions" data-link class="btn btn-primary mt-4"><i data-lucide="gavel"></i>Browse auctions</a></div>');
    } else if (tab === 'deposits') {
      const data = results[1];
      const deps = data.deposits || [];
      content =
        '<div class="mt-4 card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div class="flex items-start gap-3"><span class="icon-tile"><i data-lucide="bitcoin" class="h-4 w-4 text-[#c81e1e]"></i></span><div><h2 class="text-sm font-semibold">Deposit crypto to top up your wallet</h2><p class="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">USDT (TRC20, BEP20, ERC20, Polygon, Solana, TON) and Binance Pay are supported. Minimum deposit: <span class="mono font-semibold">' + esc(AP.money((AP.state.config && AP.state.config.min_deposit_cents) || 100)) + '</span>. Each TXID can only be claimed once.</p></div></div><button type="button" class="btn btn-accent btn-lg shrink-0" data-open-deposit><i data-lucide="plus"></i>Deposit Crypto</button></div>' +
        (deps.length ? '<div class="card mt-4 overflow-hidden"><div class="overflow-x-auto"><table class="rtable"><thead><tr><th>Ref / Date</th><th>Network</th><th>Amount</th><th>TXID</th><th>Status</th><th>Note</th></tr></thead><tbody>' +
          deps.map((d) => '<tr><td data-label="Ref"><p class="mono text-xs font-bold">' + esc(d.ref) + '</p><p class="mt-0.5 text-[10.5px] text-zinc-500">' + esc(AP.fmtDate(d.created_at, { time: true })) + '</p></td><td data-label="Network"><span class="badge">' + esc(d.network) + '</span></td><td data-label="Amount"><span class="mono font-semibold">' + esc(AP.money(d.amount_cents)) + '</span></td><td data-label="TXID" class="stack-cell"><div class="flex items-start gap-1.5"><code class="mono min-w-0 flex-1 break-all text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">' + esc(d.tx_hash) + '</code><button type="button" class="btn btn-secondary btn-xs shrink-0" data-copy="' + esc(d.tx_hash) + '" data-copy-message="TXID copied" aria-label="Copy TXID"><i data-lucide="copy"></i></button></div></td><td data-label="Status">' + AP.statusBadge(d.status, d.status === 'PENDING' ? 'PENDING REVIEW' : null) + (d.reviewed_at ? '<p class="mt-1 text-[10px] text-zinc-500">' + esc(AP.fmtDate(d.reviewed_at)) + '</p>' : '') + '</td><td data-label="Note" class="max-w-[220px] text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + (d.admin_note ? esc(d.admin_note) : '—') + '</td></tr>').join('') +
          '</tbody></table></div></div><div class="mt-5">' + AP.pager(data.pagination) + '</div>'
          : '<div class="card mt-4 px-6 py-14 text-center"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="wallet" class="h-5 w-5 text-zinc-400"></i></div><h2 class="mt-3 text-sm font-semibold">No deposits yet</h2><p class="mx-auto mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">Choose a network, send USDT or Binance Pay, then paste the TXID. Deposits are credited after verification.</p><button type="button" class="btn btn-accent mt-4" data-open-deposit><i data-lucide="plus"></i>Deposit Crypto</button></div>');
    } else if (tab === 'activity') {
      const data = results[1];
      const acts = data.activity || [];
      content =
        '<div class="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p class="text-xs text-zinc-500 dark:text-zinc-400">Account audit trail for your orders, deposits, bids, sign-ins and security changes.</p>' +
        '<form class="flex items-center gap-2" data-activity-filter><label class="label mb-0" for="act-action">Action</label><select id="act-action" name="action" class="input w-auto min-w-[160px]"><option value="ALL">All actions</option>' + (data.actions || []).map((a) => '<option value="' + esc(a) + '"' + ((q.action || 'ALL') === a ? ' selected' : '') + '>' + esc(a.replace(/_/g, ' ')) + '</option>').join('') + '</select><noscript><button type="submit" class="btn btn-secondary">Filter</button></noscript></form></div>' +
        (acts.length ? '<div class="card mt-3 overflow-hidden"><div class="overflow-x-auto"><table class="rtable"><thead><tr><th>When</th><th>Action</th><th>Status</th><th>Target</th><th>Details</th></tr></thead><tbody>' +
          acts.map((a) => '<tr><td data-label="When" class="whitespace-nowrap text-[11.5px] text-zinc-500">' + esc(AP.fmtDate(a.created_at, { time: true })) + '</td><td data-label="Action"><span class="badge">' + esc(String(a.action || '').replace(/_/g, ' ')) + '</span></td><td data-label="Status">' + AP.statusBadge(a.status) + '</td><td data-label="Target"><span class="mono text-[11.5px]">' + esc(a.target || '—') + '</span></td><td data-label="Details" class="stack-cell"><span class="break-anywhere text-[11px] text-zinc-500 dark:text-zinc-400">' + esc(summarizeDetails(a.details)) + '</span></td></tr>').join('') +
          '</tbody></table></div></div><div class="mt-5">' + AP.pager(data.pagination) + '</div>'
          : '<div class="card mt-3 px-6 py-14 text-center"><div class="icon-tile mx-auto h-11 w-11"><i data-lucide="history" class="h-5 w-5 text-zinc-400"></i></div><h2 class="mt-3 text-sm font-semibold">No activity found</h2><p class="mt-1 text-xs text-zinc-500">Try selecting a different action.</p></div>');
    } else if (tab === 'security') {
      const isGoogle = user.provider === 'GOOGLE';
      content =
        '<div class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">' +
          '<div class="card p-5 lg:col-span-7">' +
            '<h2 class="text-sm font-semibold">Change password</h2><p class="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + (isGoogle ? 'Your account was created with Google Sign-In. Password changes are managed in your Google Account.' : 'Choose a strong password of at least 8 characters with a letter and a number. Changing it signs out your other sessions.') + '</p>' +
            (isGoogle ? '' :
              '<form class="mt-4 space-y-3.5" data-password-form novalidate>' +
                '<div><label class="label" for="sec-current">Current password</label><input id="sec-current" name="currentPassword" type="password" class="input" autocomplete="current-password" required></div>' +
                '<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2"><div><label class="label" for="sec-new">New password</label><input id="sec-new" name="newPassword" type="password" class="input" autocomplete="new-password" placeholder="8+ chars, letter &amp; number" required></div><div><label class="label" for="sec-confirm">Confirm new password</label><input id="sec-confirm" name="confirmPassword" type="password" class="input" autocomplete="new-password" required></div></div>' +
                '<div class="hidden" data-pw-result role="status"></div>' +
                '<button type="submit" class="btn btn-primary" data-pw-submit><i data-lucide="key-round"></i>Update password</button>' +
              '</form>') +
          '</div>' +
          '<div class="flex flex-col gap-4 lg:col-span-5">' +
            '<div class="card p-5"><div class="flex items-start justify-between gap-3"><div><h2 class="text-sm font-semibold">Two-factor authentication</h2><p class="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Add an extra verification preference to your account. This setting is stored on your profile and flagged on sign-in reviews.</p></div><button type="button" role="switch" aria-checked="' + (user.two_factor ? 'true' : 'false') + '" aria-label="Toggle two-factor authentication" class="switch mt-0.5" data-twofactor><span class="switch-knob"></span></button></div><p class="mt-3 text-[11px] font-semibold ' + (user.two_factor ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-500 dark:text-zinc-400') + '" data-2fa-state>' + (user.two_factor ? 'Two-factor is enabled on your account.' : 'Two-factor is currently disabled.') + '</p></div>' +
            '<div class="card p-5"><h2 class="text-sm font-semibold">Account details</h2><dl class="mt-3 space-y-2 text-xs"><div class="flex justify-between gap-3"><dt class="text-zinc-500 dark:text-zinc-400">Name</dt><dd class="font-medium text-right">' + esc(user.name) + '</dd></div><div class="flex justify-between gap-3"><dt class="text-zinc-500 dark:text-zinc-400">Username</dt><dd class="mono font-medium">' + esc(user.username ? '@' + user.username : '—') + '</dd></div><div class="flex justify-between gap-3"><dt class="text-zinc-500 dark:text-zinc-400">Email</dt><dd class="break-anywhere text-right font-medium">' + esc(user.email) + '</dd></div><div class="flex justify-between gap-3"><dt class="text-zinc-500 dark:text-zinc-400">Sign-in method</dt><dd>' + (isGoogle ? '<span class="badge badge-info">GOOGLE</span>' : '<span class="badge">EMAIL</span>') + '</dd></div><div class="flex justify-between gap-3"><dt class="text-zinc-500 dark:text-zinc-400">Member since</dt><dd class="font-medium">' + esc(AP.fmtDate(user.created_at)) + '</dd></div></dl></div>' +
          '</div>' +
        '</div>';
    }

    const html = '<section class="mx-auto max-w-[1180px] px-4 py-5 sm:py-7">' + walletStrip + tabNav + content + '</section>';

    function summarizeDetails(raw) {
      const d = AP.parseDetails(raw);
      if (!d) return '—';
      if (typeof d !== 'object') return String(d);
      const parts = [];
      for (const k of Object.keys(d)) {
        const v = d[k];
        if (v == null || v === '' || k === 'receiver_email') continue;
        let val = typeof v === 'object' ? JSON.stringify(v) : String(v);
        if (/_cents$/.test(k) && /^-?\d+$/.test(val)) val = AP.money(parseInt(val, 10));
        if (val.length > 70) val = val.slice(0, 70) + '…';
        parts.push(k.replace(/_/g, ' ') + ': ' + val);
      }
      return parts.join(' · ') || '—';
    }

    return {
      layout: 'dashboard', title: 'Dashboard', html,
      mount(main) {
        // Deposit triggers
        main.querySelectorAll('[data-open-deposit]').forEach((b) => b.addEventListener('click', () => AP.openDepositWizard({ onDone() { if (tab === 'deposits' || tab === 'overview') { AP.refreshUser().then(() => AP.renderRoute({ keepScroll: true })); } } })));
        // Purchases search
        const os = main.querySelector('[data-order-search]');
        if (os) os.addEventListener('submit', (e) => { e.preventDefault(); AP.setQuery({ search: os.querySelector('input').value.trim() || null }); });
        main.querySelectorAll('[data-clear-order-search]').forEach((b) => b.addEventListener('click', () => AP.setQuery({ search: null })));
        // Warranty replacement
        main.querySelectorAll('[data-replace-order]').forEach((b) => b.addEventListener('click', () => {
          const id = b.getAttribute('data-replace-order'), code = b.getAttribute('data-order-code');
          AP.modal({
            title: 'Request warranty replacement',
            subtitle: 'Order <span class="mono font-semibold">' + esc(code) + '</span> — support will review your request as a ticket.',
            size: 'max-w-md',
            body: '<form data-rep-form class="space-y-3"><div><label class="label" for="rep-reason">What went wrong? <span class="font-normal normal-case text-zinc-400">(optional)</span></label><textarea id="rep-reason" name="reason" class="input" rows="3" maxlength="600" placeholder="e.g. Key says already in use / account password changed"></textarea></div><div class="alert alert-info"><i data-lucide="info" class="mt-px h-4 w-4 shrink-0"></i><p>Support replies in the Support Messenger, and you will get a notification. Keep the replacement ticket open until it is resolved.</p></div><div class="hidden" data-rep-result role="status"></div><div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" class="btn btn-secondary" data-modal-close>Cancel</button><button type="submit" class="btn btn-accent" data-rep-submit><i data-lucide="shield-alert"></i>Submit request</button></div></form>',
            onMount({ body, close }) {
              const form = body.querySelector('[data-rep-form]');
              form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const btn = form.querySelector('[data-rep-submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Submitting';
                try {
                  const r = await AP.api('/user/orders/' + id + '/replacement', { method: 'POST', body: { reason: form.querySelector('[name="reason"]').value.trim() } });
                  AP.toast(r.message || 'Replacement request submitted.');
                  close();
                  AP.refreshUnread();
                } catch (err) { const res = form.querySelector('[data-rep-result]'); res.className = 'alert alert-danger'; res.textContent = err.message; btn.disabled = false; btn.innerHTML = '<i data-lucide="shield-alert"></i>Submit request'; AP.icons(); }
              });
            }
          });
        }));
        // Activity filter
        const af = main.querySelector('[data-activity-filter]');
        if (af) af.querySelector('select').addEventListener('change', (e) => AP.setQuery({ action: e.target.value === 'ALL' ? null : e.target.value }));
        // Security: password
        const pf = main.querySelector('[data-password-form]');
        if (pf) pf.addEventListener('submit', async (e) => {
          e.preventDefault();
          const res = pf.querySelector('[data-pw-result]');
          const cur = pf.querySelector('[name="currentPassword"]').value, np = pf.querySelector('[name="newPassword"]').value, cf = pf.querySelector('[name="confirmPassword"]').value;
          res.classList.remove('hidden');
          if (!cur) { res.className = 'alert alert-danger'; res.textContent = 'Enter your current password.'; return; }
          if (np.length < 8 || !/[A-Za-z]/.test(np) || !/\d/.test(np)) { res.className = 'alert alert-danger'; res.textContent = 'New password must be at least 8 characters and include a letter and a number.'; return; }
          if (np !== cf) { res.className = 'alert alert-danger'; res.textContent = 'New password and confirmation do not match.'; return; }
          const btn = pf.querySelector('[data-pw-submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Updating';
          try {
            const r = await AP.api('/user/change-password', { method: 'POST', body: { currentPassword: cur, newPassword: np } });
            res.className = 'alert alert-success'; res.textContent = r.message || 'Password updated.';
            pf.reset();
          } catch (err) { res.className = 'alert alert-danger'; res.textContent = err.message; }
          btn.disabled = false; btn.innerHTML = '<i data-lucide="key-round"></i>Update password'; AP.icons();
        });
        // Security: 2FA
        const tf = main.querySelector('[data-twofactor]');
        if (tf) tf.addEventListener('click', async () => {
          const nextVal = tf.getAttribute('aria-checked') !== 'true';
          tf.disabled = true;
          try {
            const r = await AP.api('/user/two-factor', { method: 'POST', body: { enabled: nextVal } });
            tf.setAttribute('aria-checked', r.two_factor ? 'true' : 'false');
            if (AP.state.user) AP.state.user.two_factor = !!r.two_factor;
            const st = main.querySelector('[data-2fa-state]');
            if (st) { st.textContent = r.two_factor ? 'Two-factor is enabled on your account.' : 'Two-factor is currently disabled.'; st.className = 'mt-3 text-[11px] font-semibold ' + (r.two_factor ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-500 dark:text-zinc-400'); }
            AP.toast(r.message || 'Preference saved.');
          } catch (err) { AP.toast(err.message, 'error'); }
          tf.disabled = false;
        });
        // Pagination buttons are handled globally in core.js
      }
    };
  }

  // Global handler for pagination buttons (storefront + dashboard + admin)
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-goto-page]');
    if (!b || b.disabled) return;
    const page = parseInt(b.getAttribute('data-goto-page'), 10);
    if (!Number.isFinite(page) || page < 1) return;
    AP.setQuery({ page: page > 1 ? String(page) : null });
  });

  AP.addRoute('/dashboard', dashboardView);
  // /dashboard/<tab> works like /dashboard?tab=<tab>.
  AP.addRoute('/dashboard/:tab', (ctx) => dashboardView(Object.assign({}, ctx, { query: Object.assign({}, ctx.query, { tab: ctx.params.tab }) })));
})();

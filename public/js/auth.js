/* AccsPoint authentication: tabbed Sign In / Create Account card, waiting-for-approval, forgot password. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;

  const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const REMEMBER_KEY = 'accs_remember_id';

  function setAuthState(r) {
    AP.state.user = (r && r.user) || null;
    AP.state.pending = !!(r && r.pending);
    if (AP.state.user && AP.state.user.status === 'ACTIVE') { AP.refreshUnread(); } else { AP.state.unread = 0; }
  }
  AP.setAuthState = setAuthState;
  function afterAuth(r, next) {
    setAuthState(r);
    if (AP.chatAuthChanged) AP.chatAuthChanged();
    if (r.pending || (r.user && r.user.status === 'PENDING')) { AP.navigate('/waiting-approval'); return; }
    const fallback = r.user && r.user.role === 'SUPER_ADMIN' ? '/admin' : '/dashboard';
    AP.navigate(AP.safeNext(next, fallback));
  }

  // ---------- Google Identity Services ----------
  let gisPromise = null;
  function loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve();
    if (gisPromise) return gisPromise;
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true; s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => { gisPromise = null; reject(new Error('Could not load Google sign-in. Check your connection or use email and password.')); };
      document.head.appendChild(s);
    });
    return gisPromise;
  }
  function googleConfigured() {
    const cfg = AP.state.config || {};
    return !!(cfg.google_oauth_enabled && cfg.google_client_id);
  }
  // One Tap prompt behind a custom-labeled button (used where the copy must be exact).
  function googlePromptLogin(errEl, btn) {
    if (!googleConfigured()) { if (errEl) { errEl.textContent = 'Google sign-in is not configured on this server. Please use email and password.'; errEl.classList.remove('hidden'); } return; }
    if (btn) btn.disabled = true;
    loadGis().then(() => {
      try {
        window.google.accounts.id.initialize({
          client_id: AP.state.config.google_client_id,
          callback: (resp) => { if (resp && resp.credential) googleCredentialLogin(resp.credential, AP.state.routeCtx.query.next || '', errEl, btn); },
          ux_mode: 'popup', auto_select: false
        });
        window.google.accounts.id.prompt();
        if (btn) btn.disabled = false;
      } catch (e) { if (btn) btn.disabled = false; AP.toast('Google sign-in is unavailable right now. Please use email and password.', 'error'); }
    }).catch((e) => { if (btn) btn.disabled = false; AP.toast(e.message, 'error'); });
  }
  async function googleCredentialLogin(credential, next, errEl, btn) {
    if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
    if (btn) { btn.disabled = true; }
    try {
      const r = await AP.api('/auth/google', { method: 'POST', body: { credential: credential, chat_token: AP.chatToken ? AP.chatToken() : undefined } });
      AP.toast('Signed in with Google.');
      afterAuth(r, next);
    } catch (e) {
      if (errEl) { errEl.textContent = e.message; errEl.classList.remove('hidden'); }
      if (btn) btn.disabled = false;
      AP.toast(e.message, 'error');
    }
  }

  // ---------- Shared bits ----------
  function alertBox(msg, tone) {
    tone = tone || 'danger';
    return '<div class="alert alert-' + tone + (msg ? '' : ' hidden') + '" role="alert" data-auth-error><i data-lucide="alert-circle" class="mt-px h-4 w-4 shrink-0"></i><span>' + esc(msg || '') + '</span></div>';
  }
  function passField(id, name, placeholder, extra) {
    return '<div class="relative"><input id="' + id + '" name="' + name + '" type="password" class="input !pr-9" autocomplete="' + (extra === 'new' ? 'new-password' : 'current-password') + '" placeholder="' + esc(placeholder) + '" required>' +
      '<button type="button" class="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200" data-toggle-pass="' + id + '" aria-label="Show or hide password" tabindex="-1"><i data-lucide="eye" class="h-4 w-4"></i></button></div>';
  }
  function bindPassToggles(root) {
    root.querySelectorAll('[data-toggle-pass]').forEach((b) => b.addEventListener('click', () => {
      const el = document.getElementById(b.getAttribute('data-toggle-pass'));
      if (!el) return;
      el.type = el.type === 'password' ? 'text' : 'password';
      b.innerHTML = '<i data-lucide="' + (el.type === 'password' ? 'eye' : 'eye-off') + '" class="h-4 w-4"></i>';
      AP.icons();
    }));
  }
  const GOOGLE_G_ICON = '<span class="font-bold text-[#c81e1e]" aria-hidden="true">G</span>';

  // =====================================================
  //  Combined auth card: Sign In | Create Account (tabs)
  // =====================================================
  function authView(ctx, initialTab) {
    const next = ctx.query.next || '';
    const cfg = AP.state.config || {};
    const remembered = (function () { try { return localStorage.getItem(REMEMBER_KEY) || ''; } catch (_) { return ''; } })();
    const captchaBox =
      '<div class="rounded-[4px] border border-zinc-200 bg-zinc-50 p-3 space-y-2 dark:border-zinc-800 dark:bg-zinc-950">' +
        '<div class="flex items-center justify-between gap-2"><span class="flex items-center gap-1.5 text-[12px] font-semibold text-zinc-700 dark:text-zinc-200"><i data-lucide="shield" class="h-3.5 w-3.5 text-zinc-500"></i>Bot Protection: Solve Math</span>' +
        '<button type="button" class="text-[11px] text-zinc-500 underline hover:text-zinc-900 dark:hover:text-white" data-cap-refresh>New question</button></div>' +
        '<div class="flex items-center gap-2"><div class="mono flex h-9 shrink-0 items-center rounded-[4px] border border-zinc-300 bg-white px-3 text-[13px] font-semibold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"><span data-cap-question>Loading question…</span></div>' +
        '<input id="reg-captcha" name="captchaAnswer" type="text" inputmode="numeric" autocomplete="off" placeholder="Answer" class="mono h-9 min-w-0 flex-1 rounded-[4px] border border-zinc-300 bg-white px-3 text-[13px] focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" required></div>' +
        '<p class="hidden text-[11px] font-medium text-[#c81e1e]" data-cap-error>Incorrect answer. Please solve the new question.</p>' +
      '</div>';
    const divider = (label) => '<div class="relative flex items-center py-1"><div class="flex-grow border-t border-zinc-200 dark:border-zinc-800"></div><span class="mx-3 shrink-0 text-[10.5px] uppercase tracking-wider text-zinc-400">' + label + '</span><div class="flex-grow border-t border-zinc-200 dark:border-zinc-800"></div></div>';

    const html =
      '<section class="mx-auto w-full max-w-[400px] px-4 py-8 sm:py-12">' +
        '<div class="overflow-hidden rounded-md border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">' +
          '<div class="space-y-3 border-b border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-900/60">' +
            '<div class="flex items-center gap-3">' + AP.logoMark('h-9 w-9 rounded-[8px]') +
            '<div class="min-w-0"><h1 id="auth-heading" class="text-[15px] font-bold leading-tight text-zinc-900 dark:text-white">Welcome back</h1>' +
            '<p id="auth-subheading" class="truncate text-[12px] text-zinc-500 dark:text-zinc-400">Sign in to access your wallet, keys, and orders.</p></div></div>' +
            '<div class="relative grid grid-cols-2 rounded-[6px] bg-zinc-200/70 p-1 text-[12.5px] font-semibold dark:bg-zinc-800">' +
              '<span id="tab-slider" class="absolute bottom-1 left-1 top-1 w-[calc(50%-4px)] rounded-[4px] border border-zinc-200 bg-white shadow-sm transition-transform duration-300 ease-out dark:border-zinc-700 dark:bg-zinc-950"></span>' +
              '<button type="button" id="tab-btn-login" class="relative z-10 rounded-[4px] py-1.5 text-zinc-900 transition-colors dark:text-white" data-auth-tab="login">Sign In</button>' +
              '<button type="button" id="tab-btn-register" class="relative z-10 rounded-[4px] py-1.5 text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white" data-auth-tab="register">Create Account</button>' +
            '</div>' +
          '</div>' +

          // ----- Panel: Sign In -----
          '<div id="panel-login" class="p-5 auth-panel">' +
            '<form data-login-form class="space-y-3.5" novalidate>' +
              (next ? '<div class="alert alert-info"><i data-lucide="info" class="mt-px h-4 w-4 shrink-0"></i><span>Sign in to continue to <span class="mono font-semibold">' + esc(next) + '</span>.</span></div>' : '') +
              alertBox('') +
              '<div><label class="label" for="login-identifier">Email or Username</label><input id="login-identifier" name="identifier" type="text" class="input" autocomplete="username" placeholder="you@email.com or username" value="' + esc(remembered) + '" required autofocus></div>' +
              '<div><div class="mb-1 flex items-center justify-between"><label class="label !mb-0" for="login-pass">Password</label><a href="/forgot-password' + (remembered && !remembered.includes('@') ? '?identifier=' + encodeURIComponent(remembered) : '') + '" data-link class="text-[11.5px] text-zinc-500 hover:text-zinc-900 dark:hover:text-white">Forgot?</a></div>' +
              passField('login-pass', 'password', 'Enter your password') + '</div>' +
              '<label class="flex items-center gap-2 text-[12px] text-zinc-600 dark:text-zinc-300"><input type="checkbox" name="remember"' + (remembered ? ' checked' : '') + '> Remember this device</label>' +
              '<button type="submit" class="btn btn-accent btn-lg w-full" data-login-submit><i data-lucide="log-in"></i>Sign In</button>' +
              divider('or') +
              '<button type="button" class="btn btn-secondary w-full" data-google-login>' + GOOGLE_G_ICON + 'Continue with Google</button>' +
              '<p class="pt-1 text-center text-[11px] text-zinc-400">Need help before signing in? <button type="button" class="font-semibold text-[#c81e1e] hover:underline" data-open-support>Chat with support</button></p>' +
            '</form>' +
          '</div>' +

          // ----- Panel: Create Account -----
          '<div id="panel-register" class="hidden p-5 auth-panel">' +
            (cfg.require_manual_approval === false ? '<div class="alert alert-info mb-1"><i data-lucide="info" class="mt-px h-4 w-4 shrink-0"></i><span>New accounts are activated immediately — no approval wait.</span></div>' : '') +
            '<form data-register-form class="space-y-3.5" novalidate>' +
              alertBox('') +
              '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2"><div><label class="label" for="reg-username">Username</label><input id="reg-username" name="username" type="text" class="input mono" autocomplete="username" placeholder="alex_rivera" maxlength="20" required></div>' +
              '<div><label class="label" for="reg-name">Full Name</label><input id="reg-name" name="name" type="text" class="input" autocomplete="name" placeholder="Alex Rivera" maxlength="80" required></div></div>' +
              '<div><label class="label" for="reg-email">Email Address</label><input id="reg-email" name="email" type="email" class="input" autocomplete="email" placeholder="demo@accspoint.io" maxlength="190" required></div>' +
              '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2"><div><label class="label" for="reg-pass">Password</label>' + passField('reg-pass', 'password', 'Min 8 chars', 'new') + '</div>' +
              '<div><label class="label" for="reg-confirm">Confirm Password</label>' + passField('reg-confirm', 'confirmPassword', 'Repeat password', 'new') + '</div></div>' +
              captchaBox +
              '<button type="submit" class="btn btn-accent btn-lg w-full" data-register-submit><i data-lucide="user-plus"></i>Create Accounts (Submit for Approval)</button>' +
              divider('or instant') +
              '<button type="button" class="btn btn-secondary w-full" data-google-prompt>' + GOOGLE_G_ICON + 'Continue with Google (Approved Automatically)</button>' +
              '<p class="pt-1 text-center text-[11px] text-zinc-400">Questions before registering? <button type="button" class="font-semibold text-[#c81e1e] hover:underline" data-open-support>Chat with support</button></p>' +
            '</form>' +
          '</div>' +
        '</div>' +
      '</section>';

    return {
      layout: 'bare', title: initialTab === 'register' ? 'Create account' : 'Sign in', html,
      docTitle: (initialTab === 'register' ? 'Create account' : 'Sign in') + ' — ' + ((AP.state.config && AP.state.config.site_name) || 'AccsPoint'),
      mount(main) {
        const slider = main.querySelector('#tab-slider');
        const btnLogin = main.querySelector('#tab-btn-login');
        const btnReg = main.querySelector('#tab-btn-register');
        const heading = main.querySelector('#auth-heading');
        const sub = main.querySelector('#auth-subheading');
        const panelLogin = main.querySelector('#panel-login');
        const panelRegister = main.querySelector('#panel-register');
        const loginForm = main.querySelector('[data-login-form]');
        const registerForm = main.querySelector('[data-register-form]');
        const loginErr = loginForm.querySelector('[data-auth-error]');
        const regErr = registerForm.querySelector('[data-auth-error]');
        let tab = initialTab === 'register' ? 'register' : 'login';

        const TAB_ON = 'relative z-10 rounded-[4px] py-1.5 text-zinc-900 transition-colors dark:text-white';
        const TAB_OFF = 'relative z-10 rounded-[4px] py-1.5 text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white';
        function applyTab() {
          const register = tab === 'register';
          slider.style.transform = register ? 'translateX(100%)' : 'translateX(0%)';
          btnLogin.className = register ? TAB_OFF : TAB_ON;
          btnReg.className = register ? TAB_ON : TAB_OFF;
          heading.textContent = register ? 'Create your account' : 'Welcome back';
          sub.textContent = register ? 'Manual accounts require quick admin approval.' : 'Sign in to access your wallet, keys, and orders.';
          panelRegister.classList.toggle('hidden', !register);
          panelLogin.classList.toggle('hidden', register);
          [panelLogin, panelRegister].forEach((p) => { p.style.opacity = '0'; p.style.transform = 'translateY(6px)'; });
          requestAnimationFrame(() => {
            const active = register ? panelRegister : panelLogin;
            active.style.opacity = '1'; active.style.transform = 'translateY(0)';
          });
          history.replaceState({}, '', (register ? '/register' : '/login') + (next ? '?next=' + encodeURIComponent(next) : ''));
          document.title = (register ? 'Create account' : 'Sign in') + ' — ' + ((AP.state.config && AP.state.config.site_name) || 'AccsPoint');
        }
        btnLogin.addEventListener('click', () => { if (tab !== 'login') { tab = 'login'; applyTab(); } });
        btnReg.addEventListener('click', () => { if (tab !== 'register') { tab = 'register'; applyTab(); loadCaptcha(); } });
        applyTab();

        // ----- Login submit -----
        const signInLabel = '<i data-lucide="log-in"></i>Sign In';
        let lockTimer = null;
        // Disable the button and count the wait down, e.g. "Try again in 4:20".
        function startLockout(btn, seconds) {
          if (lockTimer) clearInterval(lockTimer);
          let left = Math.max(1, Math.ceil(seconds));
          const paint = () => {
            btn.disabled = true;
            btn.textContent = 'Try again in ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
            if (left === 0) { clearInterval(lockTimer); lockTimer = null; btn.disabled = false; btn.innerHTML = signInLabel; AP.icons(); return; }
            left -= 1;
          };
          paint();
          lockTimer = setInterval(paint, 1000);
        }
        loginForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          loginErr.classList.add('hidden');
          const identifier = loginForm.querySelector('[name="identifier"]').value.trim();
          const pass = document.getElementById('login-pass').value;
          if (identifier.length < 3) { loginErr.querySelector('span').textContent = 'Enter your email address or username.'; loginErr.classList.remove('hidden'); return; }
          if (pass.length < 6) { loginErr.querySelector('span').textContent = 'Password must be at least 6 characters.'; loginErr.classList.remove('hidden'); return; }
          const remember = loginForm.querySelector('[name="remember"]').checked;
          try { if (remember) localStorage.setItem(REMEMBER_KEY, identifier); else localStorage.removeItem(REMEMBER_KEY); } catch (_) {}
          const btn = loginForm.querySelector('[data-login-submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Signing in';
          try {
            const r = await AP.api('/auth/login', { method: 'POST', body: { identifier: identifier, password: pass, chat_token: AP.chatToken ? AP.chatToken() : undefined } });
            AP.toast('Welcome back, ' + (r.user.name || 'there').split(' ')[0] + '!');
            afterAuth(r, next);
          } catch (err) {
            loginErr.querySelector('span').textContent = err.message; loginErr.classList.remove('hidden');
            const wait = err.status === 429 ? Number((err.data || {}).retryAfter) : 0;
            if (wait > 0) startLockout(btn, wait);
            else { btn.disabled = false; btn.innerHTML = signInLabel; AP.icons(); }
          }
        });

        // ----- Register: captcha + submit -----
        const capQ = registerForm.querySelector('[data-cap-question]');
        const capInput = registerForm.querySelector('[name="captchaAnswer"]');
        const capErrEl = registerForm.querySelector('[data-cap-error]');
        async function loadCaptcha() {
          capQ.textContent = 'Loading…'; capInput.value = ''; capErrEl.classList.add('hidden');
          try { const c = await AP.api('/auth/captcha'); capQ.textContent = c.question || 'Captcha unavailable'; capInput.disabled = false; }
          catch (_) { capQ.textContent = 'Could not load — tap New question'; }
        }
        registerForm.querySelector('[data-cap-refresh]').addEventListener('click', loadCaptcha);
        if (tab === 'register') loadCaptcha();

        registerForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          regErr.classList.add('hidden'); capErrEl.classList.add('hidden');
          const username = registerForm.querySelector('[name="username"]').value.trim().toLowerCase().replace(/\s+/g, '_');
          const name = registerForm.querySelector('[name="name"]').value.trim();
          const email = registerForm.querySelector('[name="email"]').value.trim();
          const pass = document.getElementById('reg-pass').value;
          const confirm = document.getElementById('reg-confirm').value;
          function regFail(msg) { regErr.querySelector('span').textContent = msg; regErr.classList.remove('hidden'); regErr.scrollIntoView({ block: 'nearest' }); }
          if (!USERNAME_RE.test(username)) { regFail('Username must be 3–20 characters (lowercase letters, numbers, underscores).'); registerForm.querySelector('[name="username"]').focus(); return; }
          if (name.length < 2) { regFail('Please enter your full name (2–80 characters).'); registerForm.querySelector('[name="name"]').focus(); return; }
          if (!EMAIL_RE.test(email)) { regFail('Please enter a valid email address.'); registerForm.querySelector('[name="email"]').focus(); return; }
          if (pass.length < 8 || !/[A-Za-z]/.test(pass) || !/\d/.test(pass)) { regFail('Password must be at least 8 characters and include a letter and a number.'); document.getElementById('reg-pass').focus(); return; }
          if (pass !== confirm) { regFail('Passwords do not match. Please re-enter Confirm Password.'); document.getElementById('reg-confirm').focus(); return; }
          if (!capInput.value.trim()) { regFail('Answer the Bot Protection math question to continue.'); capInput.focus(); return; }
          const btn = registerForm.querySelector('[data-register-submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Submitting for approval';
          try {
            const r = await AP.api('/auth/register', { method: 'POST', body: { name: name, email: email, username: username, password: pass, captchaAnswer: capInput.value.trim(), chat_token: AP.chatToken ? AP.chatToken() : undefined } });
            if (r.pending) {
              setAuthState({ user: r.user, pending: true });
              if (AP.chatAuthChanged) AP.chatAuthChanged();
              AP.toast('Account submitted — awaiting manual approval.', 'info');
              AP.navigate('/waiting-approval');
            } else {
              AP.toast(r.message || 'Account created.');
              setAuthState({ user: r.user, pending: false });
              if (AP.chatAuthChanged) AP.chatAuthChanged();
              AP.navigate(AP.safeNext(next, '/dashboard'));
            }
          } catch (err) {
            if (err.data && err.data.captcha_invalid) { capErrEl.classList.remove('hidden'); loadCaptcha(); }
            else regFail(err.message);
            btn.disabled = false; btn.innerHTML = '<i data-lucide="user-plus"></i>Create Accounts (Submit for Approval)'; AP.icons();
          }
        });

        bindPassToggles(main);
        main.querySelectorAll('[data-open-support]').forEach((b) => b.addEventListener('click', () => AP.openChat()));
        const gl = main.querySelector('[data-google-login]');
        if (gl) gl.addEventListener('click', () => googlePromptLogin(loginErr, gl));
        const gp = main.querySelector('[data-google-prompt]');
        if (gp) gp.addEventListener('click', () => googlePromptLogin(regErr, gp));
      }
    };
  }

  // =====================================================
  //  Waiting for Approval (/waiting-approval)
  // =====================================================
  function waitingView() {
    const user = AP.state.user;
    if (!user) { setTimeout(() => AP.navigate('/login', { replace: true }), 0); return { layout: 'bare', title: 'Waiting for approval', html: '<div class="flex min-h-[60vh] items-center justify-center"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>' }; }
    if (user.status === 'ACTIVE') { setTimeout(() => AP.navigate(user.role === 'SUPER_ADMIN' ? '/admin' : '/dashboard', { replace: true }), 0); return { layout: 'bare', title: 'Account active', html: '<div class="flex min-h-[60vh] items-center justify-center"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>' }; }
    const cfg = AP.state.config || {};
    const tg = cfg.support_telegram || 'https://t.me/accspoint_support';
    const summaryRow = (label, valueCls, value) => '<div class="flex justify-between gap-2"><span class="text-zinc-500 dark:text-zinc-400">' + label + '</span><span class="' + valueCls + '">' + value + '</span></div>';
    const html =
      '<section class="mx-auto w-full max-w-[460px] px-4 py-8 sm:py-12">' +
        '<div class="overflow-hidden rounded-md border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">' +
          '<div class="flex items-start gap-3 border-b border-zinc-200 bg-zinc-50/70 p-5 dark:border-zinc-800 dark:bg-zinc-900/60">' +
            '<span class="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400"><i data-lucide="clock" class="h-4 w-4"></i></span>' +
            '<div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-2"><h1 class="text-[15.5px] font-bold leading-tight text-zinc-900 dark:text-white">Waiting for Approval</h1>' +
            '<span class="mono rounded-[3px] border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">WAITING</span></div>' +
            '<p class="mt-1 text-[12.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">Please wait a few minutes — our support team can review your account manually.</p></div>' +
          '</div>' +
          '<div class="space-y-4 p-5">' +
            '<div class="space-y-1.5 rounded-[4px] border border-zinc-200 bg-zinc-50 p-3.5 text-[12.5px] dark:border-zinc-800 dark:bg-zinc-950">' +
              summaryRow('Username', 'mono truncate font-medium text-zinc-900 dark:text-white', '@' + esc(user.username || '')) +
              summaryRow('Full Name', 'truncate font-medium text-zinc-900 dark:text-white', esc(user.name)) +
              summaryRow('Email', 'mono truncate text-zinc-800 dark:text-zinc-200', esc(user.email)) +
              '<div class="mt-1 flex justify-between gap-2 border-t border-dashed border-zinc-200 pt-0.5 dark:border-zinc-800"><span class="text-zinc-500 dark:text-zinc-400">Status</span><span class="font-semibold text-amber-700 dark:text-amber-400">Pending Manual Review</span></div>' +
            '</div>' +
            '<div class="space-y-2"><p class="text-[12.5px] font-semibold text-zinc-900 dark:text-white">Need manual approval faster? Contact support directly:</p>' +
              '<button type="button" class="btn btn-lg w-full !h-10 bg-[#18181b] text-white hover:bg-[#27272a]" data-open-support><i data-lucide="message-square" class="h-4 w-4"></i>Contact Directly via Message</button>' +
              '<a href="' + esc(tg) + '" target="_blank" rel="noopener noreferrer" class="btn w-full !h-10 border border-[#229ED9] bg-[#229ED9] text-white hover:bg-[#1b85b8]"><i data-lucide="send" class="h-4 w-4"></i>Contact via Telegram</a>' +
            '</div>' +
            '<div class="border-t border-dashed border-zinc-200 dark:border-zinc-800"></div>' +
            '<div class="space-y-2.5 rounded-[6px] border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950"><p class="text-[12px] leading-relaxed text-zinc-600 dark:text-zinc-300">If you need instant access, please sign in using a Google account.</p>' +
              '<button type="button" class="btn btn-secondary w-full" data-google-prompt>' + GOOGLE_G_ICON + 'Continue with Google</button></div>' +
            '<div class="pt-1 text-center"><a href="/login" data-link class="inline-flex items-center gap-1 text-[12px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"><i data-lucide="arrow-left" class="h-3.5 w-3.5"></i> Back to Sign In / Create Account</a></div>' +
            '<div class="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400"><span class="spinner !h-3 !w-3 !border-[1.5px]"></span>Checking approval status automatically…</div>' +
          '</div>' +
        '</div>' +
      '</section>';

    return {
      layout: 'bare', title: 'Waiting for approval', html,
      mount(main) {
        main.querySelectorAll('[data-open-support]').forEach((b) => b.addEventListener('click', () => AP.openChat()));
        const gp = main.querySelector('[data-google-prompt]');
        if (gp) gp.addEventListener('click', () => googlePromptLogin(null, gp));
        let stopped = false;
        async function poll() {
          if (stopped) return;
          try {
            const r = await AP.api('/auth/me', { noAuthRedirect: true });
            if (r.user && r.user.status === 'ACTIVE') {
              stopped = true; setAuthState({ user: r.user, pending: false });
              if (AP.chatAuthChanged) AP.chatAuthChanged();
              AP.toast('Your account has been approved. Welcome to AccsPoint!');
              AP.navigate(r.user.role === 'SUPER_ADMIN' ? '/admin' : '/dashboard');
              return;
            }
            if (!r.user) { stopped = true; AP.navigate('/login', { replace: true }); return; }
            if (r.user.status === 'BANNED') { stopped = true; AP.state.user = null; AP.toast('Your account is unavailable. Contact support.', 'error'); AP.navigate('/login', { replace: true }); return; }
          } catch (_) {}
        }
        const t = setInterval(poll, 8000);
        AP.onCleanup(() => { stopped = true; clearInterval(t); });
      }
    };
  }

  // =====================================================
  //  Forgot Password (/forgot-password) — 3 steps
  // =====================================================
  function forgotView(ctx) {
    // Only the short-lived server token is kept here. No username, email or id reaches the page.
    let resetToken = null;
    const prefill = ctx.query.identifier || '';
    const html =
      '<section class="mx-auto w-full max-w-[420px] px-4 py-8 sm:py-12">' +
        '<div class="overflow-hidden rounded-md border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">' +
          '<div class="flex items-center gap-3 border-b border-zinc-200 bg-zinc-50/70 p-5 dark:border-zinc-800 dark:bg-zinc-900/60">' +
            AP.logoMark('h-9 w-9 rounded-[8px]') +
            '<div class="min-w-0"><h1 id="fp-heading" class="text-[15px] font-bold leading-tight text-zinc-900 dark:text-white">Forgot Password</h1>' +
            '<p id="fp-subheading" class="truncate text-[12px] text-zinc-500 dark:text-zinc-400">Enter your username or email to find your account.</p></div>' +
          '</div>' +

          // ----- Step 1: Find Account -----
          '<div id="fp-step1" class="p-5 auth-panel">' +
            '<form data-fp-lookup-form class="space-y-3.5" novalidate>' +
              '<div><label class="label" for="fp-identifier">Username or Email</label>' +
              '<input id="fp-identifier" name="identifier" type="text" class="input mono" autocomplete="username" placeholder="alex_rivera or demo@accspoint.io" value="' + esc(prefill) + '">' +
              '<p class="mt-1 text-[11px] text-zinc-400">We\'ll check our database for a matching username or email.</p></div>' +
              '<div id="fp-notfound" class="hidden flex items-start gap-2 rounded-[4px] border border-rose-200 bg-rose-50 p-2.5 text-[12px] font-medium text-[#c81e1e] dark:border-red-900 dark:bg-red-950/30 dark:text-rose-300"><i data-lucide="alert-circle" class="mt-0.5 h-4 w-4 shrink-0"></i><span id="fp-notfound-text"></span></div>' +
              // Status only: never print the matched account's username, email, name or id.
              '<div id="fp-found" class="hidden space-y-0.5 rounded-[4px] border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950/30">' +
                '<div class="flex items-center gap-2 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-400"><i data-lucide="check-circle-2" class="h-4 w-4"></i>Account found</div>' +
                '<p class="text-[11.5px] text-zinc-600 dark:text-zinc-300">You can now continue to reset your password.</p>' +
              '</div>' +
              '<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">' +
                '<button type="submit" id="fp-check-btn" class="btn btn-secondary w-full"><i data-lucide="search" class="h-4 w-4"></i>Check Account</button>' +
                '<button type="button" id="fp-continue-btn" class="btn btn-primary w-full" disabled>Continue →</button>' +
              '</div>' +
              '<div class="pt-1 text-center"><a href="/login" data-link class="inline-flex items-center gap-1 text-[12px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"><i data-lucide="arrow-left" class="h-3.5 w-3.5"></i> Back to Sign In</a></div>' +
            '</form>' +
          '</div>' +

          // ----- Step 2: Reset Password -----
          '<div id="fp-step2" class="hidden p-5 auth-panel">' +
            '<form data-fp-reset-form class="space-y-3.5" novalidate>' +
              '<div class="rounded-[4px] border border-zinc-200 bg-zinc-50 p-3 text-[12px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">Enter and confirm your new password below.</div>' +
              '<div><label class="label" for="fp-new-pass">New Password</label>' + passField('fp-new-pass', 'password', 'Minimum 8 characters', 'new') + '</div>' +
              '<div><label class="label" for="fp-confirm-pass">Confirm New Password</label>' + passField('fp-confirm-pass', 'confirmPassword', 'Repeat new password', 'new') + '</div>' +
              '<div id="fp-reset-error" class="hidden rounded-[4px] border border-rose-200 bg-rose-50 p-2.5 text-[12px] font-medium text-[#c81e1e] dark:border-red-900 dark:bg-red-950/30 dark:text-rose-300"></div>' +
              '<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">' +
                '<button type="button" id="fp-back-btn" class="btn btn-secondary w-full">← Back</button>' +
                '<button type="submit" class="btn btn-primary w-full" data-fp-submit>Reset Password</button>' +
              '</div>' +
            '</form>' +
          '</div>' +

          // ----- Step 3: Success -----
          '<div id="fp-step3" class="hidden space-y-4 p-5 auth-panel">' +
            '<div class="flex items-start gap-3 rounded-[6px] border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/30">' +
              '<span class="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-100 text-emerald-600 dark:border-emerald-700 dark:bg-emerald-900/50"><i data-lucide="check" class="h-4 w-4 stroke-[2.5]"></i></span>' +
              '<div class="min-w-0"><h2 class="text-[14.5px] font-bold leading-tight text-zinc-900 dark:text-white">Password Reset Successful</h2>' +
              '<p class="mt-1 text-[12px] leading-relaxed text-zinc-600 dark:text-zinc-300">Your password has been updated. You can now sign in with your new password.</p></div>' +
            '</div>' +
            '<a href="/login" data-link class="btn btn-primary w-full !h-10"><i data-lucide="log-in" class="h-4 w-4"></i>Back to Sign In</a>' +
            '<p class="text-center text-[11px] text-zinc-400">Didn\'t request this change? <button type="button" class="font-semibold text-[#c81e1e] hover:underline" data-open-support>Contact support</button></p>' +
          '</div>' +
        '</div>' +
      '</section>';

    return {
      layout: 'bare', title: 'Forgot password', html,
      mount(main) {
        const heading = main.querySelector('#fp-heading');
        const subheading = main.querySelector('#fp-subheading');
        const step1 = main.querySelector('#fp-step1');
        const step2 = main.querySelector('#fp-step2');
        const step3 = main.querySelector('#fp-step3');
        const notFoundBox = main.querySelector('#fp-notfound');
        const notFoundText = main.querySelector('#fp-notfound-text');
        const foundBox = main.querySelector('#fp-found');
        const identifierInput = main.querySelector('#fp-identifier');
        const continueBtn = main.querySelector('#fp-continue-btn');
        // Forget the verified account as soon as the identifier changes, so an old match cannot be reused.
        function clearMatch() {
          resetToken = null;
          foundBox.classList.add('hidden');
          continueBtn.disabled = true;
        }
        const checkBtn = main.querySelector('#fp-check-btn');
        const errEl = main.querySelector('#fp-reset-error');

        function showStep(n, headTitle, headSub) {
          [step1, step2, step3].forEach((el) => el.classList.add('hidden'));
          const el = n === 1 ? step1 : n === 2 ? step2 : step3;
          el.classList.remove('hidden');
          if (headTitle) heading.textContent = headTitle;
          if (headSub) subheading.textContent = headSub;
          AP.icons();
        }

        // ----- Step 1: lookup -----
        main.querySelector('[data-fp-lookup-form]').addEventListener('submit', async (e) => {
          e.preventDefault();
          notFoundBox.classList.add('hidden');
          clearMatch();
          const raw = (identifierInput.value || '').trim().toLowerCase();
          if (!raw) {
            notFoundText.textContent = 'Please enter your username or email first.';
            notFoundBox.classList.remove('hidden'); notFoundBox.classList.add('flex');
            return;
          }
          const isEmail = raw.includes('@');
          checkBtn.disabled = true; checkBtn.innerHTML = '<span class="spinner"></span>Checking';
          try {
            const r = await AP.api('/auth/forgot/lookup', { method: 'POST', body: { identifier: raw } });
            resetToken = r.reset_token || null;
            if (!resetToken) throw new AP.ApiError('Could not start a password reset. Please try again.', 500, {});
            foundBox.classList.remove('hidden');
            continueBtn.disabled = false;
            AP.toast('Account found. Click Continue to reset your password.', 'info');
          } catch (err) {
            notFoundText.textContent = err.status === 400 ? err.message : (isEmail ? 'Your email not found.' : 'Your username not found.');
            notFoundBox.classList.remove('hidden'); notFoundBox.classList.add('flex');
          }
          checkBtn.disabled = false; checkBtn.innerHTML = '<i data-lucide="search" class="h-4 w-4"></i>Check Account'; AP.icons();
        });
        identifierInput.addEventListener('input', () => { if (resetToken || !foundBox.classList.contains('hidden')) clearMatch(); });
        continueBtn.addEventListener('click', () => {
          if (!resetToken) return;
          document.getElementById('fp-new-pass').value = '';
          document.getElementById('fp-confirm-pass').value = '';
          errEl.classList.add('hidden');
          showStep(2, 'Reset Password', 'Create a new password for your account.');
          document.getElementById('fp-new-pass').focus();
        });

        // ----- Step 2: reset -----
        main.querySelector('#fp-back-btn').addEventListener('click', () => showStep(1, 'Forgot Password', 'Enter your username or email to find your account.'));
        main.querySelector('[data-fp-reset-form]').addEventListener('submit', async (e) => {
          e.preventDefault();
          errEl.classList.add('hidden');
          if (!resetToken) { showStep(1, 'Forgot Password', 'Enter your username or email to find your account.'); return; }
          const p1 = document.getElementById('fp-new-pass').value;
          const p2 = document.getElementById('fp-confirm-pass').value;
          function fail(msg) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
          if (p1.length < 8) { fail('Password must be at least 8 characters.'); return; }
          if (!/[A-Za-z]/.test(p1) || !/\d/.test(p1)) { fail('Password must include at least one letter and one number.'); return; }
          if (p1 !== p2) { fail('Passwords do not match. Please re-enter Confirm New Password.'); return; }
          const btn = main.querySelector('[data-fp-submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Resetting';
          try {
            await AP.api('/auth/forgot/reset', { method: 'POST', body: { reset_token: resetToken, password: p1 } });
            clearMatch();
            AP.state.user = null; AP.state.pending = false; AP.state.unread = 0;
            if (AP.chatAuthChanged) AP.chatAuthChanged();
            showStep(3, 'Password Updated', 'You can now sign in with your new password.');
            AP.toast('Password reset successful.');
          } catch (err2) {
            fail(err2.message);
            btn.disabled = false; btn.innerHTML = 'Reset Password';
          }
        });

        main.querySelectorAll('[data-open-support]').forEach((b) => b.addEventListener('click', () => AP.openChat()));
        bindPassToggles(main);
        if (prefill) identifierInput.focus();
      }
    };
  }

  AP.addRoute('/login', (ctx) => authView(ctx, 'login'));
  AP.addRoute('/register', (ctx) => authView(ctx, 'register'));
  AP.addRoute('/waiting-approval', waitingView);
  AP.addRoute('/pending-approval', waitingView); // legacy path kept working (server redirects here)
  AP.addRoute('/forgot-password', forgotView);
})();

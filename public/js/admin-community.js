/* AccsPoint admin community: users + support console. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;
  AP.admin = AP.admin || {};

  // ======================= USERS =======================
  function openUserEditModal(user, onDone) {
    const state = { saving: false, initial: '' };
    const me = AP.state.user || {};
    const body =
      '<form data-user-form class="space-y-4" novalidate>' +
        '<div class="flex items-center gap-3 rounded-[6px] border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900/60">' +
          '<span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#18181b] text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">' + esc(AP.initials(user.name)) + '</span>' +
          '<div class="min-w-0 flex-1"><p class="truncate text-[13px] font-semibold">' + esc(user.name) + ' <span class="mono text-[11px] font-normal text-zinc-500">#' + user.id + '</span></p><p class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">' + AP.roleBadge(user.role) + AP.statusBadge(user.status) + '<span class="badge">' + esc(user.provider) + '</span>' + (user.muted ? '<span class="badge badge-warn">Muted</span>' : '') + '</p></div>' +
          '<div class="text-right"><p class="stat-label">Wallet</p><p class="mono text-sm font-bold">' + esc(AP.money(user.balance_cents)) + '</p></div>' +
        '</div>' +
        '<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
          '<div><label class="label" for="uf-name">Full name *</label><input id="uf-name" name="name" class="input" maxlength="80" value="' + esc(user.name) + '"></div>' +
          '<div><label class="label" for="uf-username">Username</label><input id="uf-username" name="username" class="input mono" maxlength="24" value="' + esc(user.username || '') + '" placeholder="optional"><p class="field-hint">3–24 chars: a–z, 0–9, underscore.</p></div>' +
          '<div class="sm:col-span-2"><label class="label" for="uf-email">Email *</label><input id="uf-email" name="email" type="email" class="input" maxlength="190" value="' + esc(user.email) + '" autocomplete="off"></div>' +
          '<div><label class="label" for="uf-role">Role</label><select id="uf-role" name="role" class="input"' + (user.id === me.id ? ' disabled' : '') + '><option value="BUYER"' + (user.role === 'BUYER' ? ' selected' : '') + '>Buyer</option><option value="SUPER_ADMIN"' + (user.role === 'SUPER_ADMIN' ? ' selected' : '') + '>Super Admin</option></select>' + (user.id === me.id ? '<p class="field-hint">You cannot change your own role.</p>' : '<p class="field-hint">Super Admins can access this admin panel.</p>') + '</div>' +
          '<div><label class="label" for="uf-balance">Wallet balance ($)</label><input id="uf-balance" name="balance" class="input mono" inputmode="decimal" value="' + esc(AP.dollars(user.balance_cents)) + '"><p class="field-hint">Editing adjusts the balance and notifies the user.</p></div>' +
          '<div class="sm:col-span-2 border-t border-zinc-200 pt-3 dark:border-zinc-800"><label class="label" for="uf-pass">Reset password <span class="font-normal normal-case text-zinc-400">(optional)</span></label><input id="uf-pass" name="newPassword" type="password" class="input" maxlength="128" placeholder="Leave blank to keep the current password" autocomplete="new-password"><p class="field-hint">8–128 characters with at least one letter and one number. Setting a password signs the user out of other sessions.</p></div>' +
        '</div>' +
        '<div data-form-error class="alert alert-danger hidden" role="alert"></div>' +
        '<div class="flex flex-col-reverse gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between"><p class="text-[11px] text-zinc-500 dark:text-zinc-400">Member since ' + esc(AP.fmtDate(user.created_at)) + ' &middot; ' + (user.orders_count || 0) + ' orders &middot; ' + (user.deposits_count || 0) + ' deposits</p><div class="flex flex-col-reverse gap-2 sm:flex-row"><button type="button" class="btn btn-secondary" data-modal-close>Cancel</button><button type="submit" class="btn btn-primary" data-save><i data-lucide="save"></i>Save user</button></div></div>' +
      '</form>';
    const snap = (form) => Array.from(form.querySelectorAll('input,select')).filter((el) => !el.disabled).map((el) => el.value).join('\u0001');

    AP.modal({
      title: 'Edit ' + esc(user.name),
      subtitle: 'Update account details, role, wallet balance or reset the password.',
      size: 'max-w-2xl',
      body: body,
      beforeClose: async function () {
        if (state.saving) return false;
        const form = document.querySelector('[data-user-form]');
        if (!form || snap(form) === state.initial) return true;
        return await AP.confirm({ title: 'Discard unsaved changes?', message: 'Your edits to this user have not been saved.', confirmText: 'Discard changes', cancelText: 'Keep editing', danger: true });
      },
      onMount({ body: b, close }) {
        const form = b.querySelector('[data-user-form]');
        const errBox = form.querySelector('[data-form-error]');
        state.initial = snap(form);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (state.saving) return;
          errBox.classList.add('hidden');
          const val = (n) => { const el = form.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : ''; };
          const name = val('name');
          if (name.length < 2) { AP.admin.formError(form, 'Name must be at least 2 characters.'); form.querySelector('[name="name"]').focus(); return; }
          const username = val('username').toLowerCase();
          if (username && !/^[a-z0-9_]{3,24}$/.test(username)) { AP.admin.formError(form, 'Username must be 3–24 characters (letters, numbers, underscores).'); form.querySelector('[name="username"]').focus(); return; }
          const email = val('email').toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { AP.admin.formError(form, 'Enter a valid email address.'); form.querySelector('[name="email"]').focus(); return; }
          const balRaw = val('balance').replace(/[$,\s]/g, '');
          if (!/^\d+(\.\d{1,2})?$/.test(balRaw)) { AP.admin.formError(form, 'Wallet balance must be a valid amount of 0 or more (max 2 decimals).'); form.querySelector('[name="balance"]').focus(); return; }
          const np = val('newPassword');
          if (np) {
            if (np.length < 8) { AP.admin.formError(form, 'New password must be at least 8 characters.'); form.querySelector('[name="newPassword"]').focus(); return; }
            if (!/[A-Za-z]/.test(np) || !/\d/.test(np)) { AP.admin.formError(form, 'New password must include at least one letter and one number.'); form.querySelector('[name="newPassword"]').focus(); return; }
          }
          const payload = { name: name, username: username, email: email, balance: balRaw };
          const roleEl = form.querySelector('[name="role"]');
          if (roleEl && !roleEl.disabled) payload.role = roleEl.value;
          if (np) payload.newPassword = np;
          const btn = form.querySelector('[data-save]'); const old = btn.innerHTML;
          state.saving = true; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Saving';
          try {
            const r = await AP.api('/admin/users/' + user.id, { method: 'PUT', body: payload });
            state.saving = false; state.initial = snap(form);
            AP.toast(r.message || 'User updated.');
            close();
            if (typeof onDone === 'function') onDone(r.user);
            if (user.id === me.id && AP.refreshUser) AP.refreshUser();
          } catch (err) {
            state.saving = false; btn.disabled = false; btn.innerHTML = old; AP.icons();
            AP.admin.formError(form, err.message || 'Could not update user.');
          }
        });
      }
    });
  }

  async function usersView(ctx) {
    const q = ctx.query || {};
    const params = new URLSearchParams();
    ['search', 'status', 'provider', 'role', 'page'].forEach((k) => { if (q[k]) params.set(k, q[k]); });
    const r = await AP.api('/admin/users?' + params.toString());
    const users = r.users || [], stats = r.stats || {}, pg = r.pagination, pendingUsers = r.pending_users || [];
    const manual = r.require_manual_approval !== false;
    const me = AP.state.user || {};
    const pick = (v, allowed) => { const u = String(v || '').toUpperCase(); return allowed.includes(u) ? u : 'ALL'; };
    const selStatus = pick(q.status, ['ACTIVE', 'PENDING', 'BANNED']);
    const selProvider = pick(q.provider, ['EMAIL', 'GOOGLE']);
    const selRole = pick(q.role, ['BUYER', 'SUPER_ADMIN']);
    const hasFilters = !!(q.search || selStatus !== 'ALL' || selProvider !== 'ALL' || selRole !== 'ALL');

    const pendingBanner = (manual || pendingUsers.length) ? (
      '<section class="card overflow-hidden border-amber-200 dark:border-amber-900/50">' +
        '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 dark:border-amber-900/50 dark:bg-amber-950/20">' +
          '<div class="flex flex-wrap items-center gap-2"><span class="badge ' + (manual ? 'badge-warn' : 'badge-success') + '"><i data-lucide="' + (manual ? 'shield-alert' : 'shield-check') + '" class="h-3 w-3"></i>Email Approval ' + (manual ? 'ON' : 'OFF') + '</span><p class="text-[11.5px] text-zinc-600 dark:text-zinc-300">' + (manual ? 'New email registrations wait here until approved. Google sign-ins activate instantly.' : 'New email registrations are activated instantly. Existing pending accounts still need approval.') + '</p></div>' +
          '<a href="/admin/settings" data-link class="text-[11.5px] font-semibold text-[#c81e1e] hover:underline dark:text-rose-300">Change in Settings</a>' +
        '</div>' +
        (pendingUsers.length
          ? '<div class="divide-y divide-zinc-100 dark:divide-zinc-800">' + pendingUsers.map((u) =>
              '<div class="flex flex-wrap items-center gap-3 px-4 py-2.5">' +
                '<span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[11px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">' + esc(AP.initials(u.name)) + '</span>' +
                '<div class="min-w-0 flex-1"><p class="truncate text-xs font-semibold">' + esc(u.name) + '</p><p class="break-anywhere text-[11px] text-zinc-500 dark:text-zinc-400">' + esc(u.email) + ' &middot; registered ' + esc(AP.timeAgo(u.created_at)) + '</p></div>' +
                '<button type="button" class="btn btn-secondary btn-sm shrink-0" data-user-chat="' + u.id + '" title="Open live chat thread"><i data-lucide="message-circle"></i>Contact</button>' +
                '<button type="button" class="btn btn-primary btn-sm shrink-0" data-approve-user="' + u.id + '" data-name="' + esc(u.name) + '"><i data-lucide="user-check"></i>Approve</button>' +
              '</div>').join('') + '</div>'
          : '<p class="px-4 py-3 text-[11.5px] text-zinc-500 dark:text-zinc-400">No accounts are waiting for approval right now.</p>') +
      '</section>'
    ) : '';

    const rows = users.length ? users.map((u) => {
      const self = u.id === me.id;
      const badges = AP.statusBadge(u.status) + (u.muted ? ' <span class="badge badge-warn">Muted</span>' : '') + (u.two_factor ? ' <span class="badge badge-info">2FA</span>' : '');
      return '<tr>' +
        '<td data-label="User"><div class="flex items-center gap-2.5"><span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-bold text-zinc-600 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700">' + esc(AP.initials(u.name)) + '</span><div class="min-w-0"><p class="break-anywhere text-[12px] font-semibold text-zinc-900 dark:text-zinc-100">' + esc(u.name) + (self ? ' <span class="badge">You</span>' : '') + '</p><p class="mono text-[10.5px] text-zinc-500 dark:text-zinc-400">' + (u.username ? '@' + esc(u.username) + ' · ' : '') + '#' + u.id + '</p></div></div></td>' +
        '<td data-label="Email"><p class="break-anywhere text-[11.5px]">' + esc(u.email) + '</p><p class="mt-0.5"><span class="badge ' + (u.provider === 'GOOGLE' ? 'badge-info' : '') + '">' + esc(u.provider === 'GOOGLE' ? 'Google' : 'Email') + '</span></p></td>' +
        '<td data-label="Role">' + AP.roleBadge(u.role) + '</td>' +
        '<td data-label="Balance"><span class="mono text-[12px] font-bold">' + esc(AP.money(u.balance_cents)) + '</span><p class="text-[10.5px] text-zinc-500 dark:text-zinc-400">' + (u.orders_count || 0) + ' orders &middot; ' + (u.deposits_count || 0) + ' deposits</p></td>' +
        '<td data-label="Status"><div class="flex flex-wrap items-center gap-1">' + badges + '</div><p class="mt-1 text-[10.5px] text-zinc-500 dark:text-zinc-400">Joined ' + esc(AP.fmtDate(u.created_at)) + '</p></td>' +
        '<td data-label="" class="stack-cell"><div class="flex flex-wrap items-center gap-1.5 sm:justify-end">' +
          (u.status === 'PENDING' ? '<button type="button" class="btn btn-primary btn-sm" data-approve-user="' + u.id + '" data-name="' + esc(u.name) + '"><i data-lucide="user-check"></i>Approve</button>' : '') +
          (u.role !== 'SUPER_ADMIN' ? '<button type="button" class="btn btn-secondary btn-sm" data-user-chat="' + u.id + '" title="Open live chat thread"><i data-lucide="message-circle"></i>Contact</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-user-edit="' + u.id + '"><i data-lucide="pencil"></i>Edit</button>' +
          (self ? '' : '<button type="button" class="btn btn-secondary btn-sm" data-user-mute="' + u.id + '" data-muted="' + (u.muted ? '1' : '0') + '" data-name="' + esc(u.name) + '"><i data-lucide="' + (u.muted ? 'volume-2' : 'volume-x') + '"></i>' + (u.muted ? 'Unmute' : 'Mute') + '</button>') +
          (self ? '' : (u.status === 'BANNED'
            ? '<button type="button" class="btn btn-secondary btn-sm" data-user-unban="' + u.id + '" data-name="' + esc(u.name) + '"><i data-lucide="shield-check"></i>Unban</button>'
            : '<button type="button" class="btn btn-accent btn-sm" data-user-ban="' + u.id + '" data-name="' + esc(u.name) + '"><i data-lucide="ban"></i>Ban</button>')) +
        '</div></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="6" data-label="" class="stack-cell">' + AP.admin.empty(hasFilters ? 'No users match these filters' : 'No users yet', hasFilters ? 'Try a different search or clear the filters.' : 'Registered accounts will appear here.', 'users') + '</td></tr>';

    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Users', 'Approve pending registrations, adjust roles and wallet balances, reset passwords, or mute and ban abusive accounts.') +
        pendingBanner +
        '<div class="grid grid-cols-2 gap-3 xl:grid-cols-4">' +
          AP.admin.stat('Total users', String(stats.total || 0), '<span class="mono font-semibold">' + (stats.active || 0) + '</span> active &middot; <span class="mono font-semibold">' + (stats.muted || 0) + '</span> muted', 'users', { tone: 'text-[#c81e1e]' }) +
          AP.admin.stat('Active', String(stats.active || 0), 'Can sign in, buy and deposit', 'user-check', { tone: 'text-emerald-600 dark:text-emerald-400' }) +
          AP.admin.stat('Pending approval', String(stats.pending || 0), 'Waiting for manual review', 'clock', { tone: 'text-amber-600 dark:text-amber-400' }) +
          AP.admin.stat('Banned', String(stats.banned || 0), 'Sessions revoked on ban', 'user-x', { tone: 'text-zinc-500' }) +
        '</div>' +
        '<form class="card p-3 sm:p-4" data-user-filters novalidate>' +
          '<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">' +
            '<div class="sm:col-span-4"><label class="label" for="us-search">Search</label><div class="relative"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="us-search" name="search" class="input pl-8" placeholder="Name, email or username…" value="' + esc(q.search || '') + '"></div></div>' +
            '<div class="sm:col-span-2"><label class="label" for="us-status">Status</label><select id="us-status" name="status" class="input"><option value="ALL"' + (selStatus === 'ALL' ? ' selected' : '') + '>All</option><option value="ACTIVE"' + (selStatus === 'ACTIVE' ? ' selected' : '') + '>Active</option><option value="PENDING"' + (selStatus === 'PENDING' ? ' selected' : '') + '>Pending</option><option value="BANNED"' + (selStatus === 'BANNED' ? ' selected' : '') + '>Banned</option></select></div>' +
            '<div class="sm:col-span-2"><label class="label" for="us-provider">Provider</label><select id="us-provider" name="provider" class="input"><option value="ALL"' + (selProvider === 'ALL' ? ' selected' : '') + '>All</option><option value="EMAIL"' + (selProvider === 'EMAIL' ? ' selected' : '') + '>Email</option><option value="GOOGLE"' + (selProvider === 'GOOGLE' ? ' selected' : '') + '>Google</option></select></div>' +
            '<div class="sm:col-span-2"><label class="label" for="us-role">Role</label><select id="us-role" name="role" class="input"><option value="ALL"' + (selRole === 'ALL' ? ' selected' : '') + '>All</option><option value="BUYER"' + (selRole === 'BUYER' ? ' selected' : '') + '>Buyer</option><option value="SUPER_ADMIN"' + (selRole === 'SUPER_ADMIN' ? ' selected' : '') + '>Super Admin</option></select></div>' +
            '<div class="flex items-end gap-2 sm:col-span-2"><button type="submit" class="btn btn-primary flex-1"><i data-lucide="filter"></i>Apply</button>' + (hasFilters ? '<button type="button" class="btn btn-secondary" data-clear-user-filters aria-label="Clear filters"><i data-lucide="rotate-ccw"></i></button>' : '') + '</div>' +
          '</div>' +
        '</form>' +
        '<section class="card overflow-hidden">' +
          '<div class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800"><div><h2 class="text-sm font-semibold">Accounts</h2><p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Pending registrations are listed first.</p></div>' + (pg && pg.total ? '<span class="badge">' + pg.total + ' total</span>' : '') + '</div>' +
          '<div class="overflow-x-auto"><table class="rtable"><thead><tr><th>User</th><th>Email</th><th>Role</th><th>Balance</th><th>Status</th><th class="text-right">Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          (pg && pg.total > 0 ? '<div class="border-t border-zinc-200 px-3 py-3 dark:border-zinc-800 sm:px-4">' + AP.pager(pg) + '</div>' : '') +
        '</section>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'users', title: 'Users', docTitle: 'Users — AccsPoint Admin', html,
      mount(main) {
        AP.refreshAdminSummary();
        const ff = main.querySelector('[data-user-filters]');
        function apply() {
          const fd = new FormData(ff);
          const st = String(fd.get('status') || 'ALL'), pv = String(fd.get('provider') || 'ALL'), rl = String(fd.get('role') || 'ALL');
          AP.setQuery({ search: String(fd.get('search') || '').trim() || null, status: st === 'ALL' ? null : st, provider: pv === 'ALL' ? null : pv, role: rl === 'ALL' ? null : rl });
        }
        ff.addEventListener('submit', (e) => { e.preventDefault(); apply(); });
        ['status', 'provider', 'role'].forEach((n) => ff.querySelector('[name="' + n + '"]').addEventListener('change', apply));
        main.querySelectorAll('[data-clear-user-filters]').forEach((b) => b.addEventListener('click', () => AP.setQuery({ search: null, status: null, provider: null, role: null })));
        const reload = () => AP.admin.reload();
        main.querySelectorAll('[data-approve-user]').forEach((b) => b.addEventListener('click', async () => {
          b.disabled = true;
          try {
            const res = await AP.api('/admin/users/' + b.getAttribute('data-approve-user') + '/approve', { method: 'POST', body: {} });
            AP.toast(res.message || 'User approved and notified.');
            await reload();
          } catch (e) { AP.toast(e.message || 'Could not approve user.', 'error'); b.disabled = false; }
        }));
        main.querySelectorAll('[data-user-chat]').forEach((b) => b.addEventListener('click', async () => {
          b.disabled = true;
          try {
            const res = await AP.api('/admin/users/' + b.getAttribute('data-user-chat') + '/chat-thread', { method: 'POST', body: {} });
            AP.navigate('/admin/support?thread=' + encodeURIComponent(res.key));
          } catch (e) { AP.toast(e.message || 'Could not open the chat thread.', 'error'); b.disabled = false; }
        }));
        main.querySelectorAll('[data-user-edit]').forEach((b) => b.addEventListener('click', () => {
          const u = users.find((x) => x.id === Number(b.getAttribute('data-user-edit')));
          if (u) openUserEditModal(u, reload);
        }));
        main.querySelectorAll('[data-user-mute]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-user-mute'), muted = b.getAttribute('data-muted') === '1', name = b.getAttribute('data-name');
          b.disabled = true;
          try {
            const res = await AP.api('/admin/users/' + id + '/mute', { method: 'POST', body: { muted: !muted } });
            AP.toast(res.message || (muted ? name + ' unmuted.' : name + ' muted.'));
            await reload();
          } catch (e) { AP.toast(e.message || 'Could not update user.', 'error'); b.disabled = false; }
        }));
        main.querySelectorAll('[data-user-ban]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-user-ban'), name = b.getAttribute('data-name');
          const reason = await AP.admin.askText({
            title: 'Ban ' + name + '?',
            message: 'Banning revokes all active sessions immediately and blocks sign-in. The account can be reinstated later with Unban.',
            label: 'Reason for the audit log', optional: true, value: '', placeholder: 'e.g. Fraudulent deposit claims', maxlength: 300, multiline: false,
            confirmText: 'Ban user', cancelText: 'Cancel', danger: true
          });
          if (reason === null) return;
          try {
            const res = await AP.api('/admin/users/' + id + '/ban', { method: 'POST', body: { banned: true, reason: reason } });
            AP.toast(res.message || (name + ' banned.'));
            await reload();
          } catch (e) { AP.toast(e.message || 'Could not ban user.', 'error'); }
        }));
        main.querySelectorAll('[data-user-unban]').forEach((b) => b.addEventListener('click', async () => {
          const id = b.getAttribute('data-user-unban'), name = b.getAttribute('data-name');
          const ok = await AP.confirm({ title: 'Unban ' + name + '?', message: 'The account becomes ACTIVE again and the user can sign in and use their wallet.', confirmText: 'Unban user', cancelText: 'Cancel' });
          if (!ok) return;
          try {
            const res = await AP.api('/admin/users/' + id + '/ban', { method: 'POST', body: { banned: false } });
            AP.toast(res.message || (name + ' has been unbanned.'));
            await reload();
          } catch (e) { AP.toast(e.message || 'Could not unban user.', 'error'); }
        }));
      }
    };
  }

  // ======================= SUPPORT CONSOLE =======================
  // Merged inbox: live chat threads (guest + registered) and legacy support tickets.
  const CANNED = [
    { key: '/hi', label: 'Greeting', text: "Hi {name},\n\nThanks for contacting AccsPoint support. I'm looking into this for you now and will get back to you shortly.\n\n" },
    { key: '/refund', label: 'Refund', text: "We're sorry about the trouble with your order. We can issue a full refund back to your AccsPoint wallet balance — just confirm and we'll process it right away.\n\n" },
    { key: '/tx', label: 'TX ID', text: "Thanks for reaching out about your deposit. Please paste the transaction ID (TXID / hash) and tell us which network you used so we can verify it on-chain.\n\n" },
    { key: '/keys', label: 'Where are my keys', text: 'Please open Dashboard → Purchases & Keys, click Copy Key next to the item, and paste it into the activation field of the official app.\n\n' },
    { key: '/warranty', label: 'Warranty', text: "Your order is covered by our warranty. Open Dashboard → Purchases & Keys and click Request replacement next to the key that isn't working — our team will swap it from stock.\n\n" },
    { key: '/deposit', label: 'Deposit review', text: "Your crypto deposit is under manual review. Once the transaction is confirmed on-chain, we'll credit your wallet balance — you'll get a notification.\n\n" },
    { key: '/closing', label: 'Closing', text: "Glad I could help! I'm marking this conversation as resolved — just reply here anytime if you need anything else.\n\n" }
  ];

  function supportCannedHtml() {
    return CANNED.map((c) => '<button type="button" class="inline-flex h-7 items-center gap-1 rounded-[4px] border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-[#c81e1e] dark:border-zinc-700 dark:bg-[#18181b] dark:text-zinc-300 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/30 dark:hover:text-rose-300" data-canned="' + esc(c.key) + '" title="Insert ' + esc(c.key) + '"><span class="mono text-[10px] font-bold opacity-70">' + esc(c.key) + '</span>' + esc(c.label) + '</button>').join('');
  }

  function supportChipsHtml(counts, selStatus) {
    const chips = [['ALL', 'All', counts.total || 0], ['OPEN', 'Open', counts.open || 0], ['PROCESSING', 'Processing', counts.processing || 0], ['RESOLVED', 'Resolved', counts.resolved || 0], ['CLOSED', 'Closed', counts.closed || 0]];
    return chips.map((c) => {
      const on = selStatus === c[0];
      return '<button type="button" class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[4px] border px-2.5 text-[11.5px] font-semibold transition-colors ' + (on ? 'border-transparent bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-700 dark:bg-[#18181b] dark:text-zinc-300 dark:hover:text-white') + '" data-support-status="' + c[0] + '"' + (on ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' + c[1] + '<span class="mono text-[10px] opacity-70">' + c[2] + '</span></button>';
    }).join('');
  }

  function supportCustomerLine(it) {
    if (it.kind === 'CHAT') {
      if (it.type === 'GUEST') {
        let s = 'Guest #' + (it.guest_code || 'G-0000') + ' · not logged in';
        if (it.guest_name) s += ' · ' + it.guest_name;
        if (it.guest_email) s += ' · ' + it.guest_email;
        return s;
      }
      return (it.user_name || 'Account') + (it.email ? ' · ' + it.email : '');
    }
    return (it.user_name || 'Guest') + (it.email ? ' · ' + it.email : '');
  }

  function supportItemHtml(it, activeKey) {
    const active = it.key === activeKey;
    const isChat = it.kind === 'CHAT';
    const typeBadge = it.type === 'GUEST' ? '<span class="badge badge-warn">GUEST</span>' : '<span class="badge badge-success">REGISTERED</span>';
    return '<button type="button" data-open-thread="' + esc(it.key) + '" class="block w-full border-b border-zinc-100 px-3 py-3 text-left transition-colors last:border-b-0 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900/50 ' + (active ? 'bg-rose-50/70 dark:bg-rose-950/20' : '') + '"' + (active ? ' aria-current="true"' : '') + '>' +
      '<div class="flex items-center justify-between gap-2"><span class="flex min-w-0 items-center gap-1.5"><i data-lucide="' + (isChat ? 'message-circle' : 'ticket') + '" class="h-3.5 w-3.5 shrink-0 text-zinc-400"></i><span class="mono truncate text-[11.5px] font-bold text-zinc-900 dark:text-zinc-100">' + esc(it.code) + '</span>' + typeBadge + '</span>' +
      '<span class="flex shrink-0 items-center gap-1">' + (it.unread_count > 0 ? '<span class="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#c81e1e] px-1 text-[10px] font-bold leading-none text-white" title="Unread customer messages">' + it.unread_count + '</span>' : '') + AP.statusBadge(it.status) + '</span></div>' +
      '<p class="mt-1 truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">' + esc(it.subject) + '</p>' +
      '<p class="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">' + esc(supportCustomerLine(it)) + '</p>' +
      '<p class="mt-1 line-clamp-2 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(it.last_message || 'No messages yet.') + '</p>' +
      '<p class="mt-1 flex items-center justify-between gap-2 text-[10px] text-zinc-400"><span>' + (isChat ? 'Live chat' : 'Ticket') + ' &middot; ' + esc(AP.timeAgo(it.last_message_at || it.created_at)) + '</span><span class="mono">' + (it.message_count || 0) + ' msg</span></p>' +
    '</button>';
  }

  function supportMsgHtml(m, kind, ticketType) {
    if (kind === 'CHAT') {
      if (m.sender_type === 'SYSTEM') {
        return '<div class="flex justify-center"><div class="max-w-[90%] rounded-[5px] border border-zinc-200 bg-white px-3 py-1.5 text-center dark:border-zinc-700 dark:bg-zinc-900"><p class="text-[11px] italic leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(m.body) + '</p><p class="mt-0.5 text-[10px] text-zinc-400">' + esc(m.sender_name || 'AccsPoint Support') + ' &middot; <span class="mono">' + esc(AP.fmtDate(m.created_at, { time: true })) + '</span></p></div></div>';
      }
      const admin = m.sender_type === 'ADMIN';
      const guest = m.sender_type === 'GUEST';
      return '<div class="flex ' + (admin ? 'justify-end' : 'justify-start') + '"><div class="max-w-[88%] sm:max-w-[78%]">' +
        '<p class="mb-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400 ' + (admin ? 'justify-end' : '') + '"><span class="font-semibold text-zinc-700 dark:text-zinc-200">' + esc(admin ? (m.sender_name || 'Support') : (m.sender_name || (guest ? 'Guest' : 'Customer'))) + '</span><span class="badge ' + (admin ? 'badge-dark' : (guest ? 'badge-warn' : 'badge-success')) + '">' + (admin ? 'SUPPORT' : (guest ? 'GUEST' : 'REGISTERED')) + '</span><span class="mono">' + esc(AP.fmtDate(m.created_at, { time: true })) + '</span></p>' +
        '<div class="whitespace-pre-wrap break-words rounded-[6px] px-3 py-2 text-[12.5px] leading-relaxed ' + (admin ? 'bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100') + '">' + esc(m.body) + '</div></div></div>';
    }
    const admin = m.role === 'ADMIN';
    return '<div class="flex ' + (admin ? 'justify-end' : 'justify-start') + '"><div class="max-w-[88%] sm:max-w-[78%]">' +
      '<p class="mb-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400 ' + (admin ? 'justify-end' : '') + '"><span class="font-semibold text-zinc-700 dark:text-zinc-200">' + esc(m.sender_name || (admin ? 'Support' : (ticketType === 'GUEST' ? 'Guest' : 'Customer'))) + '</span><span class="badge ' + (admin ? 'badge-dark' : (ticketType === 'GUEST' ? 'badge-warn' : 'badge-success')) + '">' + (admin ? 'SUPPORT' : (ticketType === 'GUEST' ? 'GUEST' : 'REGISTERED')) + '</span><span class="mono">' + esc(AP.fmtDate(m.created_at, { time: true })) + '</span></p>' +
      '<div class="whitespace-pre-wrap break-words rounded-[6px] px-3 py-2 text-[12.5px] leading-relaxed ' + (admin ? 'bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100') + '">' + esc(m.body) + '</div></div></div>';
  }

  async function supportView(ctx) {
    const q = Object.assign({}, ctx.query || {});
    const pick = (v, allowed) => { const u = String(v || '').toUpperCase(); return allowed.includes(u) ? u : 'ALL'; };
    const S = {
      q: { search: String(q.search || '').trim(), status: pick(q.status, ['OPEN', 'PROCESSING', 'RESOLVED', 'CLOSED']), type: pick(q.type, ['GUEST', 'REGISTERED']) },
      items: [], counts: {}, unreadTotal: 0, activeKey: '', detail: null, detailKind: '', detailError: '',
      sending: false, statusBusy: false, draft: '', seenSig: '', disposed: false, main: null
    };
    let initialKey = q.thread ? String(q.thread) : (q.ticket ? ('ticket:' + String(q.ticket)) : '');
    const params = new URLSearchParams();
    ['search', 'status', 'type'].forEach((k) => { if (q[k]) params.set(k, q[k]); });
    const [listRes, detailRes] = await Promise.all([
      AP.api('/admin/support/threads?' + params.toString()),
      initialKey ? AP.api('/admin/support/threads/' + encodeURIComponent(initialKey)).catch((e) => ({ __error: (e && e.message) || 'Could not load this conversation.' })) : Promise.resolve(null)
    ]);
    S.items = listRes.items || [];
    S.counts = listRes.counts || {};
    S.unreadTotal = listRes.unread_total || 0;
    if (detailRes) {
      if (detailRes.__error) { S.activeKey = initialKey; S.detailError = detailRes.__error; S.detailKind = initialKey.indexOf('chat:') === 0 ? 'CHAT' : 'TICKET'; }
      else applyDetail(detailRes);
    }

    function findItem(key) { return S.items.find((x) => x.key === key) || null; }
    function sigOf(it) { return it ? [it.kind, it.id, it.status, it.message_count || 0, it.last_message_at || '', it.unread_count || 0].join('|') : ''; }

    function syncUrl() {
      const url = new URL(location.href);
      url.searchParams.delete('ticket');
      const set = (k, v) => { if (v === null || v === undefined || v === '' || v === 'ALL') url.searchParams.delete(k); else url.searchParams.set(k, v); };
      set('search', S.q.search); set('status', S.q.status); set('type', S.q.type); set('thread', S.activeKey || null);
      history.replaceState({}, '', url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : ''));
    }

    function applyDetail(res) {
      if (res.kind === 'CHAT' && res.chat) { S.detailKind = 'CHAT'; S.detail = res.chat; S.activeKey = 'chat:' + res.chat.id; }
      else if (res.kind === 'TICKET' && res.ticket) { S.detailKind = 'TICKET'; S.detail = res.ticket; S.activeKey = 'ticket:' + res.ticket.id; }
      S.detailError = '';
      if (typeof res.unread_total === 'number') S.unreadTotal = res.unread_total;
    }

    function syncLocalItemFromDetail() {
      const it = findItem(S.activeKey);
      if (!it || !S.detail) return;
      const msgs = S.detail.messages || [];
      it.message_count = msgs.length;
      if (msgs.length) {
        const last = msgs[msgs.length - 1];
        it.last_message = String(last.body || '').slice(0, 140);
        it.last_sender_type = last.sender_type || '';
      }
      it.status = S.detail.status;
      it.unread_count = 0;
      if (S.detail.last_message_at) it.last_message_at = S.detail.last_message_at;
      else if (msgs.length) it.last_message_at = msgs[msgs.length - 1].created_at;
      S.seenSig = sigOf(it);
    }

    function customerFirstName() {
      if (!S.detail) return 'there';
      let name = '';
      if (S.detailKind === 'CHAT') name = S.detail.user_type === 'GUEST' ? (S.detail.guest_name || '') : (S.detail.display_name || '');
      else name = (S.detail.account && S.detail.account.name) || S.detail.user_name || '';
      return String(name).trim().split(/\s+/)[0] || 'there';
    }

    function buildConvoHtml() {
      if (!S.activeKey) {
        return '<div class="flex min-h-[420px] flex-col items-center justify-center px-6 py-12 text-center"><div class="icon-tile h-12 w-12"><i data-lucide="messages-square" class="h-5 w-5 text-zinc-400"></i></div><h2 class="mt-3 text-sm font-semibold">Pick a conversation to start replying</h2><p class="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">Live chats from guests and registered customers sit next to support tickets here. Opening a conversation marks customer messages as read.</p>' + (S.unreadTotal > 0 ? '<p class="mt-3"><span class="badge badge-danger">' + S.unreadTotal + ' conversation' + (S.unreadTotal === 1 ? '' : 's') + ' with unread messages</span></p>' : '') + '</div>';
      }
      if (S.detailError) {
        return '<div class="flex min-h-[420px] flex-col items-center justify-center px-6 py-12 text-center"><div class="icon-tile h-12 w-12"><i data-lucide="message-square-x" class="h-5 w-5 text-[#c81e1e]"></i></div><h2 class="mt-3 text-sm font-semibold">Conversation unavailable</h2><p class="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(S.detailError) + '</p><button type="button" class="btn btn-secondary mt-4" data-clear-thread><i data-lucide="arrow-left"></i>Back to inbox</button></div>';
      }
      if (!S.detail) return '<div class="flex min-h-[420px] items-center justify-center"><span class="spinner spinner-lg text-[#c81e1e]"></span></div>';

      if (S.detailKind === 'CHAT') {
        const t = S.detail;
        const msgs = t.messages || [];
        const guest = t.user_type === 'GUEST';
        const titleCode = guest ? ('Guest #' + (t.guest_code || 'G-0000')) : ('Account #' + t.user_id);
        const gName = t.guest_name || '', gEmail = t.guest_email || '';
        const acc = t.account || null;
        const acctStrip = guest
          ? '<div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-zinc-200 bg-zinc-50/70 px-4 py-2.5 text-[11px] dark:border-zinc-800 dark:bg-zinc-900/40">' +
              '<span class="badge badge-warn">GUEST</span>' +
              '<span class="font-semibold text-zinc-800 dark:text-zinc-100"><span class="mono">' + esc(titleCode) + '</span> &middot; not logged in</span>' +
              (gName ? '<span class="flex items-center gap-1 text-zinc-600 dark:text-zinc-300"><i data-lucide="user" class="h-3 w-3 text-zinc-400"></i>' + esc(gName) + '</span>' : '') +
              (gEmail ? '<span class="flex items-center gap-1 break-all text-zinc-600 dark:text-zinc-300"><i data-lucide="mail" class="h-3 w-3 text-zinc-400"></i>' + esc(gEmail) + '</span>' : '') +
              (!gName && !gEmail ? '<span class="text-zinc-400">No name or email provided</span>' : '') +
            '</div>'
          : '<div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-zinc-200 bg-zinc-50/70 px-4 py-2.5 text-[11px] dark:border-zinc-800 dark:bg-zinc-900/40">' +
              '<span class="badge badge-success">REGISTERED</span>' +
              (acc
                ? '<span class="flex items-center gap-1.5 font-semibold"><i data-lucide="user" class="h-3.5 w-3.5 text-zinc-400"></i>' + esc(acc.name) + '</span>' + AP.statusBadge(acc.status) + (acc.muted ? '<span class="badge badge-warn">Muted</span>' : '') + AP.roleBadge(acc.role) +
                  '<span class="break-anywhere text-zinc-500 dark:text-zinc-400">' + esc(acc.email) + '</span>' +
                  '<span class="text-zinc-500 dark:text-zinc-400">Wallet <span class="mono font-semibold text-zinc-800 dark:text-zinc-200">' + esc(AP.money(acc.balance_cents)) + '</span></span>' +
                  '<span class="text-zinc-500 dark:text-zinc-400">Joined ' + esc(AP.fmtDate(acc.created_at)) + '</span>' +
                  '<a href="/admin/users?search=' + encodeURIComponent(acc.email) + '" data-link class="ml-auto text-[11px] font-semibold text-[#c81e1e] hover:underline dark:text-rose-300">Open user</a>'
                : '<span class="font-semibold text-zinc-700 dark:text-zinc-200">' + esc(t.display_name || 'Registered customer') + '</span><span class="break-anywhere text-zinc-500 dark:text-zinc-400">' + esc(t.display_email || '') + '</span>') +
            '</div>';
        const msgsHtml = msgs.length ? msgs.map((m) => supportMsgHtml(m, 'CHAT', null)).join('') : '<p class="py-8 text-center text-xs text-zinc-500">No messages yet.</p>';
        const displayForTitle = guest ? (gName ? esc(gName) : 'Guest not logged in') : esc((acc && acc.name) || t.display_name || 'Registered customer');
        const placeholderName = guest ? titleCode : ((acc && acc.name) || t.display_name || 'customer');
        return '<div class="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">' +
            '<div class="min-w-0 flex-1">' +
              '<div class="flex flex-wrap items-center gap-1.5">' +
                '<button type="button" class="btn btn-ghost btn-xs lg:hidden" data-clear-thread><i data-lucide="arrow-left" class="h-3.5 w-3.5"></i>Inbox</button>' +
                '<span class="mono text-xs font-bold">' + esc(titleCode) + '</span>' + AP.statusBadge(t.status) + '<span class="badge ' + (guest ? 'badge-warn' : 'badge-success') + '">' + (guest ? 'GUEST' : 'REGISTERED') + '</span><span class="badge badge-dark"><i data-lucide="message-circle" class="h-3 w-3"></i>LIVE CHAT</span>' +
              '</div>' +
              '<h2 class="mt-1 break-anywhere text-sm font-semibold text-zinc-900 dark:text-zinc-100">Live chat &middot; ' + displayForTitle + '</h2>' +
            '</div>' +
            '<div class="flex flex-wrap items-center gap-1.5">' +
              (t.status === 'CLOSED'
                ? '<button type="button" class="btn btn-primary btn-sm" data-chat-status="OPEN"><i data-lucide="rotate-ccw"></i>Reopen Thread</button>'
                : '<button type="button" class="btn btn-secondary btn-sm" data-chat-status="CLOSED"><i data-lucide="check-check"></i>Close Thread</button>') +
            '</div>' +
          '</div>' + acctStrip +
          '<div class="flex-1 space-y-4 overflow-y-auto bg-zinc-50/40 p-4 dark:bg-zinc-950/30" data-support-messages>' + msgsHtml + '</div>' +
          '<div class="border-t border-zinc-200 dark:border-zinc-800">' +
            '<div class="flex flex-wrap items-center gap-1.5 px-3 pt-3"><span class="text-[10.5px] font-semibold uppercase tracking-wide text-zinc-400">Canned</span>' + supportCannedHtml() + '</div>' +
            '<form class="p-3 pt-2" data-reply-form novalidate>' +
              '<label class="sr-only" for="support-reply">Reply to ' + esc(titleCode) + '</label>' +
              '<textarea id="support-reply" name="reply" class="input" rows="3" maxlength="1000" placeholder="Write a reply to ' + esc(placeholderName) + '…" required></textarea>' +
              '<div data-reply-error class="alert alert-danger mt-2 hidden" role="alert"></div>' +
              '<div class="mt-2 flex flex-wrap items-center justify-between gap-2"><p class="text-[10.5px] text-zinc-500 dark:text-zinc-400">Replies appear instantly in the live chat widget and increment the customer unread badge.</p><button type="submit" class="btn btn-primary btn-sm" data-reply-send><i data-lucide="send"></i>Send reply</button></div>' +
            '</form>' +
          '</div>';
      }

      // Legacy support ticket
      const t = S.detail;
      const acct = t.account || null;
      const msgs = t.messages || [];
      const dispName = acct ? acct.name : (t.user_name || 'there');
      const statusBtns = ['OPEN', 'PROCESSING', 'RESOLVED', 'CLOSED'].map((s) => {
        const on = t.status === s;
        return '<button type="button" class="inline-flex h-7 items-center rounded-[4px] border px-2 text-[10.5px] font-semibold uppercase tracking-wide transition-colors ' + (on ? 'border-transparent bg-[#18181b] text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800') + '" data-ticket-status="' + s + '"' + (on ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' + s.charAt(0) + s.slice(1).toLowerCase() + '</button>';
      }).join('');
      const msgsHtml = msgs.length ? msgs.map((m) => supportMsgHtml(m, 'TICKET', t.type)).join('') : '<p class="py-8 text-center text-xs text-zinc-500">No messages on this ticket yet.</p>';
      const acctStrip = acct
        ? '<div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-zinc-200 bg-zinc-50/70 px-4 py-2.5 text-[11px] dark:border-zinc-800 dark:bg-zinc-900/40">' +
            '<span class="flex items-center gap-1.5 font-semibold"><i data-lucide="user" class="h-3.5 w-3.5 text-zinc-400"></i>' + esc(acct.name) + '</span>' + AP.statusBadge(acct.status) + (acct.muted ? '<span class="badge badge-warn">Muted</span>' : '') + AP.roleBadge(acct.role) +
            '<span class="break-anywhere text-zinc-500 dark:text-zinc-400">' + esc(acct.email) + '</span>' +
            '<span class="text-zinc-500 dark:text-zinc-400">Wallet <span class="mono font-semibold text-zinc-800 dark:text-zinc-200">' + esc(AP.money(acct.balance_cents)) + '</span></span>' +
            '<span class="text-zinc-500 dark:text-zinc-400">Joined ' + esc(AP.fmtDate(acct.created_at)) + '</span>' +
            '<a href="/admin/users?search=' + encodeURIComponent(acct.email) + '" data-link class="ml-auto text-[11px] font-semibold text-[#c81e1e] hover:underline dark:text-rose-300">Open user</a>' +
          '</div>'
        : '<div class="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-zinc-50/70 px-4 py-2.5 text-[11px] dark:border-zinc-800 dark:bg-zinc-900/40"><span class="badge badge-warn">GUEST</span><span class="break-anywhere text-zinc-500 dark:text-zinc-400">' + esc(t.email || 'No email on file') + '</span>' + (t.name ? '<span class="text-zinc-500 dark:text-zinc-400">' + esc(t.name) + '</span>' : '') + '</div>';
      return '<div class="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">' +
          '<div class="min-w-0 flex-1">' +
            '<div class="flex flex-wrap items-center gap-1.5">' +
              '<button type="button" class="btn btn-ghost btn-xs lg:hidden" data-clear-thread><i data-lucide="arrow-left" class="h-3.5 w-3.5"></i>Inbox</button>' +
              '<span class="mono text-xs font-bold">' + esc(t.ticket_code) + '</span>' + AP.statusBadge(t.status) + '<span class="badge ' + (t.type === 'GUEST' ? 'badge-warn' : 'badge-success') + '">' + (t.type === 'GUEST' ? 'GUEST' : 'REGISTERED') + '</span><span class="badge"><i data-lucide="ticket" class="h-3 w-3"></i>TICKET</span>' +
            '</div>' +
            '<h2 class="mt-1 break-anywhere text-sm font-semibold text-zinc-900 dark:text-zinc-100">' + esc(t.subject) + '</h2>' +
          '</div>' +
          '<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Ticket status">' + statusBtns + '</div>' +
        '</div>' + acctStrip +
        '<div class="flex-1 space-y-4 overflow-y-auto bg-zinc-50/40 p-4 dark:bg-zinc-950/30" data-support-messages>' + msgsHtml + '</div>' +
        '<div class="border-t border-zinc-200 dark:border-zinc-800">' +
          '<div class="flex flex-wrap items-center gap-1.5 px-3 pt-3"><span class="text-[10.5px] font-semibold uppercase tracking-wide text-zinc-400">Canned</span>' + supportCannedHtml() + '</div>' +
          '<form class="p-3 pt-2" data-reply-form novalidate>' +
            '<label class="sr-only" for="support-reply">Reply to ' + esc(t.ticket_code) + '</label>' +
            '<textarea id="support-reply" name="reply" class="input" rows="3" maxlength="4000" placeholder="Write a reply to ' + esc(dispName) + '…" required></textarea>' +
            '<div data-reply-error class="alert alert-danger mt-2 hidden" role="alert"></div>' +
            '<div class="mt-2 flex flex-wrap items-center justify-between gap-2"><p class="text-[10.5px] text-zinc-500 dark:text-zinc-400">Replies set the ticket to <span class="font-semibold">PROCESSING</span>' + (t.user_id ? ' and notify the customer.' : '. Guest tickets have no dashboard notification.') + '</p><button type="submit" class="btn btn-primary btn-sm" data-reply-send><i data-lucide="send"></i>Send reply</button></div>' +
          '</form>' +
        '</div>';
    }

    const selType = S.q.type;
    const html =
      '<div class="space-y-4 sm:space-y-5">' +
        AP.admin.head('Support Console', 'Live chat and support tickets in one inbox. Guest and registered conversations update in real time; opening a conversation marks customer messages as read.', '<a href="/admin/users" data-link class="btn btn-secondary"><i data-lucide="users"></i>Users</a>') +
        '<div class="grid grid-cols-1 gap-4 lg:grid-cols-12">' +
          '<section data-support-pane="list" class="card overflow-hidden lg:col-span-4 xl:col-span-4">' +
            '<div class="space-y-2.5 border-b border-zinc-200 p-3 dark:border-zinc-800">' +
              '<div class="flex items-center justify-between gap-2"><h2 class="flex items-center gap-1.5 text-sm font-semibold"><i data-lucide="inbox" class="h-4 w-4 text-[#c81e1e]"></i>Inbox<span data-inbox-unread class="' + (S.unreadTotal > 0 ? '' : 'hidden') + ' inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[3px] bg-[#c81e1e] px-1 text-[10px] font-bold leading-none text-white">' + S.unreadTotal + '</span></h2><span class="mono text-[10.5px] text-zinc-500 dark:text-zinc-400"><span data-inbox-total>' + (S.counts.total || 0) + '</span> total</span></div>' +
              '<div class="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar" role="group" aria-label="Filter by status" data-support-chips></div>' +
              '<form class="flex gap-1.5" data-support-search role="search"><label class="sr-only" for="sup-search">Search conversations</label><div class="relative min-w-0 flex-1"><i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"></i><input id="sup-search" name="search" class="input pl-8" placeholder="Guest #, name, email, ticket…" value="' + esc(q.search || '') + '"></div><select name="type" class="input w-[104px] shrink-0" aria-label="Conversation type"><option value="ALL"' + (selType === 'ALL' ? ' selected' : '') + '>All types</option><option value="REGISTERED"' + (selType === 'REGISTERED' ? ' selected' : '') + '>Registered</option><option value="GUEST"' + (selType === 'GUEST' ? ' selected' : '') + '>Guest</option></select><button type="submit" class="btn btn-secondary shrink-0" aria-label="Search conversations"><i data-lucide="filter"></i></button></form>' +
            '</div>' +
            '<div class="max-h-[560px] overflow-y-auto" data-support-list></div>' +
          '</section>' +
          '<section data-support-pane="convo" class="card hidden min-h-[460px] min-w-0 flex-col overflow-hidden lg:col-span-8 lg:flex" data-support-convo></section>' +
        '</div>' +
      '</div>';

    return {
      layout: 'admin', adminSection: 'support', title: 'Support Console', docTitle: 'Support Console — AccsPoint Admin', html,
      mount(main) {
        S.main = main;
        AP.refreshAdminSummary();
        const listEl = main.querySelector('[data-support-list]');
        const convoEl = main.querySelector('[data-support-convo]');
        const chipsEl = main.querySelector('[data-support-chips]');
        const searchForm = main.querySelector('[data-support-search]');
        const listPane = main.querySelector('[data-support-pane="list"]');
        const convoPane = main.querySelector('[data-support-pane="convo"]');

        function updatePanes() {
          const hasActive = !!S.activeKey;
          listPane.className = 'card overflow-hidden lg:col-span-4 xl:col-span-4' + (hasActive ? ' hidden lg:block' : '');
          convoPane.className = 'card min-h-[460px] min-w-0 flex-col overflow-hidden lg:col-span-8 ' + (hasActive ? 'flex' : 'hidden lg:flex');
        }
        function renderChips() { chipsEl.innerHTML = supportChipsHtml(S.counts, S.q.status); }
        function renderInboxCounts() {
          const un = main.querySelector('[data-inbox-unread]');
          if (un) { un.textContent = String(S.unreadTotal || 0); un.classList.toggle('hidden', !(S.unreadTotal > 0)); }
          const tot = main.querySelector('[data-inbox-total]');
          if (tot) tot.textContent = String(S.counts.total || 0);
        }
        function renderList() {
          listEl.innerHTML = S.items.length
            ? S.items.map((it) => supportItemHtml(it, S.activeKey)).join('')
            : '<div class="px-3">' + AP.admin.empty('No conversations match', 'Try clearing the search or filters.', 'messages-square') + '</div>';
          AP.icons();
        }
        function renderConvo(opts) {
          opts = opts || {};
          const prevMsgs = convoEl.querySelector('[data-support-messages]');
          const nearBottom = !prevMsgs || (prevMsgs.scrollHeight - prevMsgs.scrollTop - prevMsgs.clientHeight < 100);
          const active = document.activeElement;
          const hadFocus = !!(active && active.id === 'support-reply' && convoEl.contains(active));
          const selStart = hadFocus ? active.selectionStart : null;
          const selEnd = hadFocus ? active.selectionEnd : null;
          convoEl.innerHTML = buildConvoHtml();
          AP.icons();
          updatePanes();
          const msgsEl = convoEl.querySelector('[data-support-messages]');
          if (msgsEl && (opts.forceBottom || nearBottom)) msgsEl.scrollTop = msgsEl.scrollHeight;
          const ta = convoEl.querySelector('#support-reply');
          if (ta) {
            if (S.draft) ta.value = S.draft;
            if (hadFocus && !opts.noFocus) { try { ta.focus(); if (selStart !== null) { ta.selectionStart = selStart; ta.selectionEnd = selEnd; } } catch (_) {} }
          }
          if (opts.focusInput && ta) { try { ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length; } catch (_) {} }
        }
        function showReplyError(msg) {
          const el = convoEl.querySelector('[data-reply-error]');
          if (!el) return;
          if (!msg) { el.classList.add('hidden'); el.textContent = ''; return; }
          el.textContent = msg; el.classList.remove('hidden');
        }

        async function loadList() {
          const params = new URLSearchParams();
          if (S.q.search) params.set('search', S.q.search);
          if (S.q.status && S.q.status !== 'ALL') params.set('status', S.q.status);
          if (S.q.type && S.q.type !== 'ALL') params.set('type', S.q.type);
          try {
            const res = await AP.api('/admin/support/threads?' + params.toString(), { noAuthRedirect: true });
            if (S.disposed) return;
            const prevUnread = S.unreadTotal;
            S.items = res.items || [];
            S.counts = res.counts || {};
            S.unreadTotal = res.unread_total || 0;
            renderChips(); renderList(); renderInboxCounts();
            if (S.unreadTotal !== prevUnread) AP.refreshAdminSummary();
          } catch (_) {}
        }

        async function loadDetail(key, opts) {
          opts = opts || {};
          try {
            const res = await AP.api('/admin/support/threads/' + encodeURIComponent(key), { noAuthRedirect: true });
            if (S.disposed || S.activeKey !== key) return;
            const prevUnread = S.unreadTotal;
            applyDetail(res);
            syncLocalItemFromDetail();
            renderList(); renderInboxCounts(); renderConvo({ forceBottom: !opts.auto });
            if (S.unreadTotal !== prevUnread) AP.refreshAdminSummary();
          } catch (e) {
            if (S.disposed || S.activeKey !== key) return;
            S.detail = null; S.detailError = (e && e.message) || 'Could not load this conversation.';
            renderConvo();
          }
        }

        function selectThread(key) {
          S.activeKey = key || '';
          S.detail = null; S.detailError = ''; S.draft = ''; S.sending = false; S.seenSig = '';
          if (!key) { S.detailKind = ''; }
          else S.detailKind = key.indexOf('chat:') === 0 ? 'CHAT' : 'TICKET';
          syncUrl(); renderList(); renderConvo({ forceBottom: true });
          if (key) loadDetail(key, { select: true });
        }

        async function sendReply(form) {
          if (S.sending || !S.detail) return;
          const ta = form.querySelector('#support-reply');
          const btn = form.querySelector('[data-reply-send]');
          const msg = ta ? ta.value.trim() : '';
          if (!msg) { showReplyError('Write a reply first.'); if (ta) ta.focus(); return; }
          const max = S.detailKind === 'CHAT' ? 1000 : 4000;
          if (msg.length > max) { showReplyError('Messages can be at most ' + max + ' characters.'); if (ta) ta.focus(); return; }
          showReplyError('');
          S.sending = true;
          const old = btn ? btn.innerHTML : '';
          if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Sending'; }
          try {
            const res = S.detailKind === 'CHAT'
              ? await AP.api('/admin/support/chat/' + S.detail.id + '/messages', { method: 'POST', body: { message: msg } })
              : await AP.api('/admin/support/tickets/' + S.detail.id + '/messages', { method: 'POST', body: { message: msg } });
            S.sending = false; S.draft = '';
            if (S.detailKind === 'CHAT') S.detail = res.chat; else S.detail = res.ticket;
            if (typeof res.unread_total === 'number') S.unreadTotal = res.unread_total;
            syncLocalItemFromDetail();
            renderList(); renderInboxCounts(); renderConvo({ forceBottom: true, focusInput: true });
            AP.refreshAdminSummary();
            AP.toast(res.message || 'Reply sent.');
          } catch (err) {
            S.sending = false;
            if (btn) { btn.disabled = false; btn.innerHTML = old; AP.icons(); }
            showReplyError((err && err.message) || 'Could not send the reply.');
          }
        }

        async function setTicketStatus(status) {
          if (S.statusBusy || !S.detail || S.detailKind !== 'TICKET') return;
          S.statusBusy = true;
          try {
            const res = await AP.api('/admin/support/tickets/' + S.detail.id + '/status', { method: 'POST', body: { status: status } });
            S.detail = res.ticket; syncLocalItemFromDetail();
            renderList(); renderConvo();
            AP.refreshAdminSummary();
            AP.toast(res.message || 'Ticket status updated.');
          } catch (e) { AP.toast((e && e.message) || 'Could not update status.', 'error'); }
          finally { S.statusBusy = false; }
        }

        async function setChatStatus(status) {
          if (S.statusBusy || !S.detail || S.detailKind !== 'CHAT') return;
          S.statusBusy = true;
          try {
            const res = await AP.api('/admin/support/chat/' + S.detail.id + '/status', { method: 'POST', body: { status: status } });
            S.detail = res.chat;
            if (typeof res.unread_total === 'number') S.unreadTotal = res.unread_total;
            syncLocalItemFromDetail();
            renderList(); renderInboxCounts(); renderConvo();
            AP.refreshAdminSummary();
            AP.toast(res.message || 'Conversation updated.');
          } catch (e) { AP.toast((e && e.message) || 'Could not update conversation.', 'error'); }
          finally { S.statusBusy = false; }
        }

        // ---- events (delegated so polling re-renders never lose handlers) ----
        chipsEl.addEventListener('click', (e) => {
          const b = e.target.closest('[data-support-status]');
          if (!b) return;
          S.q.status = b.getAttribute('data-support-status');
          syncUrl(); renderChips(); loadList();
        });
        searchForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(searchForm);
          S.q.search = String(fd.get('search') || '').trim();
          const tp = String(fd.get('type') || 'ALL');
          S.q.type = ['GUEST', 'REGISTERED'].includes(tp) ? tp : 'ALL';
          syncUrl(); loadList();
        });
        searchForm.querySelector('[name="type"]').addEventListener('change', () => { if (searchForm.requestSubmit) searchForm.requestSubmit(); else searchForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); });
        listEl.addEventListener('click', (e) => {
          const b = e.target.closest('[data-open-thread]');
          if (b) selectThread(b.getAttribute('data-open-thread'));
        });
        convoEl.addEventListener('click', (e) => {
          const clear = e.target.closest('[data-clear-thread]');
          if (clear) { selectThread(''); return; }
          const can = e.target.closest('[data-canned]');
          if (can) {
            const c = CANNED.find((x) => x.key === can.getAttribute('data-canned'));
            const ta = convoEl.querySelector('#support-reply');
            if (!c || !ta) return;
            const text = c.text.replace('{name}', customerFirstName());
            const cur = ta.value;
            const sep = cur && !/\s$/.test(cur) ? '\n\n' : '';
            ta.value = cur + sep + text;
            S.draft = ta.value;
            ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length; ta.scrollTop = ta.scrollHeight;
            return;
          }
          const cst = e.target.closest('[data-chat-status]');
          if (cst) { setChatStatus(cst.getAttribute('data-chat-status')); return; }
          const tst = e.target.closest('[data-ticket-status]');
          if (tst) { if (!S.detail || tst.getAttribute('data-ticket-status') !== S.detail.status) setTicketStatus(tst.getAttribute('data-ticket-status')); return; }
        });
        convoEl.addEventListener('input', (e) => { if (e.target && e.target.id === 'support-reply') S.draft = e.target.value; });
        convoEl.addEventListener('submit', (e) => {
          if (e.target && e.target.matches && e.target.matches('[data-reply-form]')) { e.preventDefault(); sendReply(e.target); }
        });

        async function pollSupport() {
          if (S.disposed || document.hidden) return;
          const params = new URLSearchParams();
          if (S.q.search) params.set('search', S.q.search);
          if (S.q.status && S.q.status !== 'ALL') params.set('status', S.q.status);
          if (S.q.type && S.q.type !== 'ALL') params.set('type', S.q.type);
          try {
            const res = await AP.api('/admin/support/threads?' + params.toString(), { noAuthRedirect: true });
            if (S.disposed) return;
            const prevUnread = S.unreadTotal;
            S.items = res.items || [];
            S.counts = res.counts || {};
            S.unreadTotal = res.unread_total || 0;
            renderList(); renderInboxCounts(); renderChips();
            if (S.unreadTotal !== prevUnread) AP.refreshAdminSummary();
            if (S.activeKey) {
              const item = findItem(S.activeKey);
              if (item && sigOf(item) !== S.seenSig) await loadDetail(S.activeKey, { auto: true });
            }
          } catch (_) {}
        }

        // Initial paint
        syncUrl(); renderChips(); renderList(); updatePanes(); renderConvo({ forceBottom: true });
        const timer = setInterval(pollSupport, 4000);
        AP.onCleanup(() => { S.disposed = true; clearInterval(timer); });
      }
    };
  }

  AP.addRoute('/admin/users', usersView);
  AP.addRoute('/admin/support', supportView);
})();

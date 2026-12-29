/* AccsPoint layout: header, footer, public nav, top notice, community popup, support messenger. */
(function () {
  'use strict';
  const AP = window.AP;
  const esc = AP.esc;

  function isDark() { return document.documentElement.classList.contains('dark'); }
  AP.toggleTheme = function () {
    const dark = !isDark();
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('accs_theme', dark ? 'dark' : 'light'); } catch (_) {}
    document.querySelectorAll('[data-action="toggle-theme"]').forEach((b) => { b.innerHTML = '<i data-lucide="' + (dark ? 'sun' : 'moon') + '"></i>'; b.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode'); });
    AP.icons();
  };

  // Brand mark: real logo image at 2x for crisp rendering.
  AP.logoMark = function (cls) {
    return '<img src="/logo-64.png" alt="" width="32" height="32" class="shrink-0 rounded-[6px] ' + (cls || '') + '">';
  };
  AP.logo = function (size) {
    return '<a href="/" class="flex shrink-0 items-center gap-2" data-link aria-label="AccsPoint home">' + AP.logoMark(size === 'lg' ? 'h-8 w-8' : 'h-7 w-7') + '<span class="' + (size === 'lg' ? 'text-lg' : 'text-[15px]') + ' font-bold tracking-tight text-zinc-900 dark:text-zinc-100">Accs<span class="text-[#c81e1e]">Point</span></span></a>';
  };

  // Area switcher: real navigation for the areas the current visitor can actually use.
  // Guests only browse the storefront (public tabs are rendered below the header), signed-in
  // customers get Store + Dashboard, and admins additionally get Admin.
  function switcher(layout) {
    const user = AP.state.user;
    if (!user) return '';
    const admin = user.status === 'ACTIVE' && user.role === 'SUPER_ADMIN';
    const items = [
      { key: 'store', label: 'Store', href: '/', icon: 'store' },
      { key: 'dashboard', label: 'Dashboard', href: '/dashboard', icon: 'layout-dashboard' }
    ];
    if (admin) items.push({ key: 'admin', label: 'Admin', href: '/admin', icon: 'shield' });
    return items.map((it) => {
      const on = (it.key === 'store' && layout === 'public') || (it.key === 'dashboard' && layout === 'dashboard') || (it.key === 'admin' && layout === 'admin');
      return '<a href="' + it.href + '" data-link class="inline-flex h-7 items-center justify-center gap-1.5 rounded-[4px] px-3 text-xs font-semibold transition-colors ' + (on ? 'bg-white text-[#c81e1e] shadow-sm dark:bg-zinc-800 dark:text-rose-300' : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100') + '"' + (on ? ' aria-current="page"' : '') + '><i data-lucide="' + it.icon + '" class="hidden h-3.5 w-3.5 lg:block"></i>' + it.label + '</a>';
    }).join('');
  }

  function header(layout) {
    const user = AP.state.user;
    const pending = user && user.status === 'PENDING';
    const active = user && user.status === 'ACTIVE';
    const unread = AP.state.unread || 0;
    const right = [];
    right.push('<button type="button" class="btn btn-ghost btn-icon" data-action="toggle-theme" aria-label="' + (isDark() ? 'Switch to light mode' : 'Switch to dark mode') + '"><i data-lucide="' + (isDark() ? 'sun' : 'moon') + '"></i></button>');
    if (active) {
      if (user.role !== 'SUPER_ADMIN') right.push('<button type="button" class="btn btn-ghost btn-icon relative" data-open-chat aria-label="Support chat" title="Support chat"><i data-lucide="message-circle"></i><span data-chat-badge class="hidden absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#c81e1e] px-1 text-[9.5px] font-bold leading-none text-white">0</span></button>');
      right.push('<a href="/dashboard?tab=overview" data-link class="mono hidden items-center gap-1.5 rounded-[5px] border border-zinc-200 bg-zinc-50 px-2.5 h-8 text-[11.5px] font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800 sm:inline-flex" title="Wallet balance" aria-label="Wallet balance ' + esc(AP.money(user.balance_cents)) + '"><i data-lucide="wallet" class="h-3.5 w-3.5 text-[#c81e1e]"></i>' + esc(AP.money(user.balance_cents)) + '</a>');
      right.push('<div class="relative" data-notif-wrap><button type="button" class="btn btn-ghost btn-icon relative" data-action="toggle-notifications" aria-label="Notifications' + (unread ? ' (' + unread + ' unread)' : '') + '" aria-haspopup="true" aria-expanded="false"><i data-lucide="bell"></i><span data-unread-badge class="' + (unread ? '' : 'hidden') + ' absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-[3px] bg-[#c81e1e] px-1 text-[9.5px] font-bold leading-none text-white">' + (unread > 99 ? '99+' : unread) + '</span></button><div id="notif-panel" class="absolute right-0 top-[calc(100%+8px)] hidden w-[320px] max-w-[calc(100vw-24px)] overflow-hidden rounded-[6px] border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-[#18181b]" role="menu" aria-label="Notifications"></div></div>');
      right.push('<div class="relative" data-user-wrap><button type="button" class="inline-flex h-8 items-center gap-1.5 rounded-[5px] border border-zinc-200 bg-white pl-1 pr-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800" data-action="toggle-user-menu" aria-haspopup="true" aria-expanded="false" aria-label="Account menu"><span class="inline-flex h-6 w-6 items-center justify-center rounded-[4px] bg-[#18181b] text-[10px] font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">' + esc(AP.initials(user.name)) + '</span><i data-lucide="chevron-down" class="h-3.5 w-3.5 text-zinc-400"></i></button><div id="user-menu" class="absolute right-0 top-[calc(100%+8px)] hidden w-60 overflow-hidden rounded-[6px] border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-[#18181b]" role="menu">' +
        '<div class="border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800"><p class="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">' + esc(user.name) + '</p><p class="truncate text-[11px] text-zinc-500 dark:text-zinc-400">' + esc(user.email) + '</p></div>' +
        '<div class="p-1"><a href="/dashboard" data-link class="flex h-8 items-center gap-2 rounded-[4px] px-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800" role="menuitem"><i data-lucide="layout-dashboard" class="h-3.5 w-3.5"></i>Dashboard</a>' +
        (user.role === 'SUPER_ADMIN' ? '<a href="/admin" data-link class="flex h-8 items-center gap-2 rounded-[4px] px-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800" role="menuitem"><i data-lucide="shield" class="h-3.5 w-3.5"></i>Admin Panel</a>' : '') +
        '<button type="button" class="flex h-8 w-full items-center gap-2 rounded-[4px] px-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800" data-open-messenger role="menuitem"><i data-lucide="message-square-text" class="h-3.5 w-3.5"></i>Support Messenger</button>' +
        '<button type="button" class="flex h-8 w-full items-center gap-2 rounded-[4px] px-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40" data-action="logout" role="menuitem"><i data-lucide="log-out" class="h-3.5 w-3.5"></i>Sign out</button></div></div></div>');
    } else if (pending) {
      right.push('<button type="button" class="btn btn-ghost btn-icon relative" data-open-chat aria-label="Support chat" title="Support chat"><i data-lucide="message-circle"></i><span data-chat-badge class="hidden absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#c81e1e] px-1 text-[9.5px] font-bold leading-none text-white">0</span></button>');
      right.push('<a href="/pending-approval" data-link class="badge badge-warn hidden sm:inline-flex">Pending approval</a>');
      right.push('<button type="button" class="btn btn-secondary btn-sm" data-action="logout">Sign out</button>');
    } else {
      right.push('<button type="button" class="btn btn-ghost btn-icon relative hidden sm:inline-flex" data-open-chat aria-label="Support chat" title="Chat with support"><i data-lucide="message-circle"></i><span data-chat-badge class="hidden absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#c81e1e] px-1 text-[9.5px] font-bold leading-none text-white">0</span></button>');
      right.push('<a href="/login" data-link class="btn btn-secondary btn-sm">Login</a><a href="/register" data-link class="btn btn-primary btn-sm">Register</a>');
    }
    const sw = switcher(layout);
    return '<header class="sticky top-0 z-40 border-b border-zinc-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-[#09090b]/95">' +
      '<div class="mx-auto flex h-12 max-w-[1280px] items-center gap-2 px-3 sm:px-4">' +
        AP.logo() +
        '<div class="ml-1 hidden items-center gap-0.5 sm:flex"><button type="button" class="btn btn-ghost btn-icon h-7 w-7" data-action="back" aria-label="Go back"><i data-lucide="arrow-left" class="h-3.5 w-3.5"></i></button><button type="button" class="btn btn-ghost btn-icon h-7 w-7" data-action="forward" aria-label="Go forward"><i data-lucide="arrow-right" class="h-3.5 w-3.5"></i></button></div>' +
        (sw ? '<nav class="mx-auto hidden md:block" aria-label="Primary navigation"><div class="inline-flex items-center rounded-[5px] border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">' + sw + '</div></nav>' : '') +
        '<div class="ml-auto flex items-center gap-1 sm:gap-1.5">' + right.join('') + '</div>' +
      '</div>' +
      (sw ? '<nav class="border-t border-zinc-200 md:hidden dark:border-zinc-800" aria-label="Mobile primary navigation"><div class="grid auto-cols-fr grid-flow-col gap-1 p-1">' + sw + '</div></nav>' : '') +
    '</header>';
  }

  const PUBLIC_TABS = [
    { key: 'home', label: 'Marketplace', href: '/' },
    { key: 'deals', label: 'Special Deals', href: '/deals' },
    { key: 'blog', label: 'Blog', href: '/blog' },
    { key: 'about', label: 'About', href: '/about' },
    { key: 'contact', label: 'Contact', href: '/contact' }
  ];
  AP.renderPublicNav = function (active) {
    const cur = active === 'product' ? 'home' : active === 'blog-post' ? 'blog' : active === 'legal' ? '' : active;
    return '<nav class="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#09090b]" aria-label="Storefront sections"><div class="mx-auto flex max-w-[1280px] items-center gap-5 overflow-x-auto px-4 no-scrollbar sm:gap-7">' +
      PUBLIC_TABS.map((t) => '<a href="' + t.href + '" data-link class="nav-tab ' + (cur === t.key ? 'nav-tab-active' : '') + '"' + (cur === t.key ? ' aria-current="page"' : '') + '>' + t.label + '</a>').join('') +
      '<button type="button" class="nav-tab" data-open-chat aria-label="Open support chat"><i data-lucide="message-circle" class="h-3.5 w-3.5"></i>Support<span data-chat-badge class="hidden ml-0.5 inline-flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#c81e1e] px-1 text-[9.5px] font-bold leading-none text-white">0</span></button>' +
      '<a href="/dashboard?tab=overview" data-link class="nav-tab ml-auto hidden lg:inline-flex"><i data-lucide="wallet" class="h-3.5 w-3.5"></i>Wallet &amp; Assets</a>' +
    '</div></nav>';
  };

  function noticeSignature(n) { return [n.enabled ? 1 : 0, n.text || '', n.image_url || '', n.link_url || '', n.bg_color || ''].join('|'); }
  AP.renderTopNotice = function () {
    const cfg = AP.state.config; const n = cfg && cfg.notices && cfg.notices.top_bar;
    if (!n || !n.enabled) return '';
    try { if (sessionStorage.getItem('accs_topbar_dismissed') === noticeSignature(n)) return ''; } catch (_) {}
    const hasImage = !!n.image_url;
    const bg = /^#[0-9a-fA-F]{6}$/.test(n.bg_color || '') ? n.bg_color : '#c81e1e';
    const inner = hasImage
      ? '<img src="' + esc(n.image_url) + '" alt="' + esc(n.text || 'AccsPoint promotion') + '" class="block h-10 w-full object-cover sm:h-16 md:h-20">'
      : '<div class="flex min-h-[38px] items-center justify-center px-10 py-2 text-center text-[11.5px] font-medium leading-snug text-white sm:text-xs" style="background-color:' + esc(bg) + '"><span>' + esc(n.text || '') + '</span></div>';
    const link = n.link_url || '';
    const isExt = /^https?:\/\//i.test(link) || /^mailto:/i.test(link);
    const a = link ? '<a href="' + esc(link) + '"' + (isExt ? ' target="_blank" rel="noopener noreferrer"' : '') + ' class="block w-full" aria-label="' + esc((n.text || 'Promotional offer') + ' — open offer') + '">' + inner + '</a>' : inner;
    return '<div class="relative w-full overflow-hidden">' + a + '<button type="button" data-dismiss-topbar class="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[4px] bg-black/25 text-white hover:bg-black/40" aria-label="Dismiss notice"><i data-lucide="x" class="h-3.5 w-3.5"></i></button></div>';
  };
  AP.dismissTopNotice = function () {
    const n = AP.state.config && AP.state.config.notices && AP.state.config.notices.top_bar; if (!n) return;
    try { sessionStorage.setItem('accs_topbar_dismissed', noticeSignature(n)); } catch (_) {}
    const host = document.getElementById('top-notice-host'); if (host) host.innerHTML = '';
  };

  AP.footer = function () {
    const cfg = AP.state.config || {};
    const content = cfg.content || {};
    const footer = content.footer || {};
    const contact = content.contact || {};
    const brand = footer.brand_name || cfg.site_name || 'AccsPoint';
    const brandHtml = /Point$/.test(brand) && brand.length > 5
      ? esc(brand.slice(0, -5)) + '<span class="text-[#c81e1e]">Point</span>'
      : esc(brand);
    const logo = footer.logo || '/logo-64.png';
    const year = new Date().getFullYear();
    const fallbackCols = [
      { title: 'Marketplace', enabled: true, links: [{ label: 'All Products', url: '/', enabled: true }, { label: 'Special Deals', url: '/deals', enabled: true }, { label: 'Blog', url: '/blog', enabled: true }] },
      { title: 'Company', enabled: true, links: [{ label: 'About Us', url: '/about', enabled: true }, { label: 'Contact', url: '/contact', enabled: true }, { label: 'Terms of Service', url: '/terms', enabled: true }] },
      { title: 'Support', enabled: true, links: [{ label: 'Support Messenger', url: '#chat', enabled: true }, { label: 'My Dashboard', url: '/dashboard', enabled: true }] }
    ];
    const cols = (Array.isArray(footer.columns) && footer.columns.length ? footer.columns : fallbackCols).filter((c) => c && c.enabled !== false && c.title);
    const linkCls = 'text-xs text-zinc-400 transition-colors hover:text-white';
    function footerLink(l) {
      const url = String(l.url || '');
      const label = esc(l.label || '');
      if (url === '#chat') return '<button type="button" data-open-chat class="text-left ' + linkCls + '">' + label + '</button>';
      if (/^https?:\/\//i.test(url)) return '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" class="' + linkCls + '">' + label + '</a>';
      if (/^(mailto:|tel:)/i.test(url)) return '<a href="' + esc(url) + '" class="' + linkCls + '">' + label + '</a>';
      if (url.charAt(0) === '#') return '<a href="' + esc(url) + '" class="' + linkCls + '">' + label + '</a>';
      return '<a href="' + esc(url) + '" data-link class="' + linkCls + '">' + label + '</a>';
    }
    const colsHtml = cols.map((c) => '<div class="min-w-0"><h3 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">' + esc(c.title) + '</h3><ul class="mt-3 space-y-2">' +
      (Array.isArray(c.links) ? c.links : []).filter((l) => l && l.enabled !== false && l.label && l.url).map((l) => '<li>' + footerLink(l) + '</li>').join('') + '</ul></div>').join('');

    const socialItems = (Array.isArray(footer.socials) ? footer.socials : []).filter((s) => s && s.enabled !== false && s.url);
    const socialsHtml = socialItems.length ? '<div class="mt-4 flex flex-wrap items-center gap-2">' + socialItems.map((s) => {
      const icon = '<i data-lucide="' + esc(s.icon || 'globe') + '" class="h-3.5 w-3.5"></i>';
      const cls = 'inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-white';
      const label = esc(s.label || 'Link');
      const url = String(s.url || '');
      if (url === '#chat') return '<button type="button" data-open-chat class="' + cls + '" aria-label="' + label + '" title="' + label + '">' + icon + '</button>';
      const attrs = /^https?:\/\//i.test(url) ? ' target="_blank" rel="noopener noreferrer"' : (/^\/(?!\/)/.test(url) ? ' data-link' : '');
      return '<a href="' + esc(url) + '"' + attrs + ' class="' + cls + '" aria-label="' + label + '" title="' + label + '">' + icon + '</a>';
    }).join('') + '</div>' : '';

    const contactItems = [];
    if (contact.telegram_enabled !== false && contact.telegram) contactItems.push('<li><a href="' + esc(contact.telegram) + '" target="_blank" rel="noopener noreferrer" class="text-xs text-zinc-400 transition-colors hover:text-white">Telegram Support</a></li>');
    if (contact.email_enabled !== false && contact.email) contactItems.push('<li><a href="mailto:' + esc(contact.email) + '" class="break-anywhere text-xs text-zinc-400 transition-colors hover:text-white">' + esc(contact.email) + '</a></li>');
    if (contact.phone_enabled && contact.phone) contactItems.push('<li><a href="tel:' + esc(String(contact.phone).replace(/[^0-9+]/g, '')) + '" class="text-xs text-zinc-400 transition-colors hover:text-white">' + esc(contact.phone) + '</a></li>');
    if (contact.whatsapp_enabled && contact.whatsapp) {
      const wurl = /^https?:\/\//i.test(contact.whatsapp) ? contact.whatsapp : 'https://wa.me/' + String(contact.whatsapp).replace(/[^0-9]/g, '');
      contactItems.push('<li><a href="' + esc(wurl) + '" target="_blank" rel="noopener noreferrer" class="text-xs text-zinc-400 transition-colors hover:text-white">WhatsApp</a></li>');
    }
    if (contact.extra_enabled !== false && contact.extra_text) contactItems.push('<li><span class="text-xs text-zinc-500">' + esc(contact.extra_text).replace(/\n/g, '<br>') + '</span></li>');
    const contactHtml = contactItems.length ? '<div class="md:col-span-3"><h3 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">' + esc(contact.heading || 'Contact') + '</h3><ul class="mt-3 space-y-2">' + contactItems.join('') + '</ul></div>' : '';

    return '<footer class="mt-auto bg-zinc-950 text-zinc-400"><div class="mx-auto max-w-[1280px] px-4 py-10"><div class="grid gap-8 md:grid-cols-12">' +
      '<div class="md:col-span-4"><a href="/" class="inline-flex items-center gap-2" data-link aria-label="' + esc(brand) + ' home"><img src="' + esc(logo) + '" alt="" width="28" height="28" class="h-7 w-7 shrink-0 rounded-[6px]"><span class="text-[15px] font-bold tracking-tight text-white">' + brandHtml + '</span></a>' +
      ((footer.description_enabled !== false && footer.description) ? '<p class="mt-3 max-w-xs text-xs leading-relaxed text-zinc-400">' + esc(footer.description).replace(/\n/g, '<br>') + '</p>' : '') +
      socialsHtml + '</div>' +
      '<div class="' + (contactHtml ? 'md:col-span-5' : 'md:col-span-8') + '"><div class="grid grid-cols-2 gap-6 sm:grid-cols-3">' + colsHtml + '</div></div>' +
      contactHtml +
      '</div><div class="mt-8 flex flex-col justify-between gap-2 border-t border-zinc-900 pt-4 text-[11px] text-zinc-500 sm:flex-row"><p>&copy; ' + year + ' ' + esc(brand) + '. All rights reserved.</p><p>Instant digital delivery &middot; Crypto-only wallet top-ups &middot; 24/7 support</p></div></div></footer>';
  };
  function bareShell(html) {
    // Auth pages have no header bar: the card shows the brand mark, so only a floating dark-mode toggle stays visible.
    return '<div class="flex min-h-screen flex-col">' +
      '<button type="button" class="btn btn-ghost btn-icon fixed right-3 top-3 z-40 border border-zinc-200 bg-white/90 backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/90" data-action="toggle-theme" aria-label="Toggle dark mode"><i data-lucide="' + (isDark() ? 'sun' : 'moon') + '"></i></button>' +
      '<main id="main" class="flex-1">' + html + '</main>' +
      '<footer class="border-t border-zinc-200 py-4 text-center text-[11px] text-zinc-500 dark:border-zinc-800">&copy; ' + new Date().getFullYear() + ' AccsPoint &middot; Instant digital delivery</footer></div>';
  }

  function sidebarData() {
    const s = AP.state.adminSummary || {};
    const groups = [
      { title: 'MAIN', items: [ { key: 'overview', label: 'Overview', icon: 'layout-dashboard', href: '/admin' }, { key: 'reports', label: 'Reports', icon: 'bar-chart-3', href: '/admin/reports' } ] },
      { title: 'CATALOG', items: [ { key: 'orders', label: 'Orders', icon: 'shopping-cart', href: '/admin/orders' }, { key: 'deposits', label: 'Crypto Deposits & Wallets', icon: 'wallet', href: '/admin/deposits', badge: s.pending_deposits, badgeKey: 'pending_deposits' }, { key: 'products', label: 'Products & Keys', icon: 'package', href: '/admin/products', badge: s.low_stock, badgeKey: 'low_stock', title: 'Low stock alerts' }, { key: 'categories', label: 'Categories', icon: 'folder-tree', href: '/admin/categories' }, { key: 'coupons', label: 'Coupons', icon: 'ticket-percent', href: '/admin/coupons' }, { key: 'deals', label: 'Special Deals', icon: 'flame', href: '/admin/deals' } ] },
      { title: 'USERS & CONTENT', items: [ { key: 'users', label: 'Users', icon: 'users', href: '/admin/users', badge: s.pending_users, badgeKey: 'pending_users' }, { key: 'support', label: 'Support Console', icon: 'messages-square', href: '/admin/support', badge: s.unread_tickets, badgeKey: 'unread_tickets' }, { key: 'blog', label: 'Blog CMS', icon: 'newspaper', href: '/admin/blog' }, { key: 'pages', label: 'Pages', icon: 'layout-template', href: '/admin/pages' }, { key: 'notices', label: 'Notices & Popup', icon: 'megaphone', href: '/admin/notices' } ] },
      { title: 'SYSTEM', items: [ { key: 'audit', label: 'Audit Trail', icon: 'scroll-text', href: '/admin/audit' }, { key: 'settings', label: 'Settings', icon: 'settings', href: '/admin/settings' } ] }
    ];
    return groups;
  }
  function sidebarLinks(active, mobile) {
    const groups = sidebarData();
    if (mobile) {
      const items = groups.flatMap((g) => g.items);
      return '<div class="flex items-center gap-1 overflow-x-auto px-2 py-1.5 no-scrollbar">' + items.map((it) => {
        const on = active === it.key;
        return '<a href="' + it.href + '" data-link class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[4px] border px-2.5 text-[11.5px] font-semibold ' + (on ? 'border-rose-200/70 bg-rose-50 text-[#c81e1e] dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300' : 'border-transparent text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800') + '"><i data-lucide="' + it.icon + '" class="h-3.5 w-3.5"></i>' + it.label + (it.badgeKey ? '<span data-badge="' + it.badgeKey + '" class="' + (it.badge ? '' : 'hidden') + ' ml-0.5 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-[3px] bg-[#c81e1e] px-1 text-[10px] font-semibold leading-none text-white">' + (it.badge || 0) + '</span>' : '') + '</a>';
      }).join('') + '</div>';
    }
    return '<aside class="hidden w-56 shrink-0 flex-col overflow-y-auto border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#18181b] md:sticky md:top-12 md:flex md:h-[calc(100vh-3rem)]" aria-label="Admin navigation">' +
      '<div class="flex-1 px-2.5 py-3">' + groups.map((g) => '<div class="mb-4 last:mb-0"><p class="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-400 dark:text-zinc-500">' + g.title + '</p><div class="space-y-0.5">' + g.items.map((it) => {
        const on = active === it.key;
        return '<a href="' + it.href + '" data-link class="flex h-8 items-center gap-2 rounded-[4px] border px-2 text-[12px] font-medium transition-colors ' + (on ? 'border-rose-200/70 bg-rose-50 font-semibold text-[#c81e1e] dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300' : 'border-transparent text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100') + '"' + (on ? ' aria-current="page"' : '') + '><i data-lucide="' + it.icon + '" class="h-3.5 w-3.5 shrink-0"></i><span class="truncate">' + it.label + '</span>' + (it.badgeKey ? '<span data-badge="' + it.badgeKey + '" class="' + (it.badge ? '' : 'hidden') + ' ml-auto inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[3px] bg-[#c81e1e] px-1 text-[10px] font-semibold leading-none text-white">' + (it.badge || 0) + '</span>' : '') + '</a>';
      }).join('') + '</div></div>').join('') + '</div>' +
      '<div class="border-t border-zinc-200 p-3 dark:border-zinc-800"><p class="text-[10.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">Signed in as<br><span class="font-semibold text-zinc-700 dark:text-zinc-200">' + esc((AP.state.user && AP.state.user.email) || '') + '</span></p></div></aside>';
  }
  AP.renderSidebar = function (active) {
    // sidebar (desktop) + stacked mobile nav (rendered where the layout places it)
    return sidebarLinks(active, false);
  };
  AP.renderMobileAdminNav = function (active) { return sidebarLinks(active, true); };

  AP.renderLayout = function (view) {
    const app = document.getElementById('app');
    const layout = view.layout || 'public';
    AP.state.routeCtx = { layout, activeNav: view.activeNav || '', adminSection: view.adminSection || '', title: view.title || '' };
    let html = '';
    if (layout === 'bare') {
      html = bareShell(view.html || '');
    } else if (layout === 'admin') {
      const active = view.adminSection || 'overview';
      html = '<div class="flex min-h-screen flex-col">' + header('admin') +
        '<div class="mx-auto w-full max-w-[1440px] flex-1"><div class="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#18181b] md:hidden">' + sidebarLinks(active, true) + '</div>' +
        '<div class="flex w-full items-start">' + sidebarLinks(active, false) + '<main id="main" class="min-w-0 flex-1 p-4 pb-10 sm:p-6">' + (view.html || '') + '</main></div></div>' + AP.footer() + '</div>';
    } else {
      html = '<div class="flex min-h-screen flex-col">' + header(layout);
      if (layout === 'public' || layout === 'dashboard') {
        if (layout === 'public') html += '<div id="top-notice-host">' + AP.renderTopNotice() + '</div>' + AP.renderPublicNav(view.activeNav || '');
        html += '<main id="main" class="flex-1">' + (view.html || '') + '</main>';
      }
      html += AP.footer() + '</div>';
    }
    app.innerHTML = html;
    AP.icons();
    bindLayoutEvents();
    if (typeof AP.chatOnRoute === 'function') AP.chatOnRoute();
    // Apply custom per-view classes if provided
    const main = document.getElementById('main');
    if (typeof view.mount === 'function') {
      try {
        const r = view.mount(main, { query: AP._lastQuery || {}, path: location.pathname });
        if (r && typeof r.catch === 'function') r.catch((e) => console.error('mount failed', e));
      } catch (e) { console.error('mount failed', e); }
    }
    if (layout === 'public' || layout === 'dashboard') {
      setTimeout(() => { if (AP.maybeShowCommunityPopup) AP.maybeShowCommunityPopup(); }, 700);
    }
    return true;
  };

  // ---------- Header / global layout events ----------
  function closeMenus(except) {
    ['#user-menu', '#notif-panel'].forEach((sel) => {
      if (sel === except) return;
      const el = document.querySelector(sel); if (el) el.classList.add('hidden');
    });
    document.querySelectorAll('[data-action="toggle-user-menu"],[data-action="toggle-notifications"]').forEach((b) => { if (!except || !b.closest(except.slice(1))) b.setAttribute('aria-expanded', 'false'); });
  }
  AP.closeHeaderMenus = closeMenus;

  async function loadNotifications(panel) {
    if (!AP.state.user) return;
    panel.innerHTML = '<div class="px-3 py-4 text-center text-xs text-zinc-500"><span class="spinner mr-2 align-middle"></span>Loading notifications…</div>';
    try {
      const r = await AP.api('/user/notifications');
      AP.state.unread = r.unread_count || 0; AP.updateUnreadBadges();
      const list = r.notifications || [];
      panel.innerHTML = '<div class="flex items-center justify-between border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800"><span class="text-xs font-semibold">Notifications</span><button type="button" class="text-[11px] font-semibold text-[#c81e1e] hover:underline disabled:opacity-50" data-notif-read-all ' + (AP.state.unread ? '' : 'disabled') + '>Mark all read</button></div>' +
        (list.length ? '<div class="max-h-[340px] overflow-y-auto">' + list.map((n) => '<button type="button" data-notif-id="' + n.id + '" data-notif-link="' + esc(n.link || '') + '" class="block w-full border-b border-zinc-100 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/60 ' + (n.is_read ? '' : 'bg-rose-50/40 dark:bg-rose-950/20') + '"><div class="flex items-start gap-2"><span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-[1px] ' + (n.is_read ? 'bg-transparent' : 'bg-[#c81e1e]') + '"></span><div class="min-w-0 flex-1"><p class="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">' + esc(n.title) + '</p><p class="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">' + esc(n.body) + '</p><p class="mt-1 text-[10.5px] text-zinc-400">' + esc(AP.timeAgo(n.created_at)) + '</p></div></div></button>').join('') + '</div>'
          : '<div class="px-3 py-8 text-center text-xs text-zinc-500">No notifications yet.</div>') +
        '<div class="border-t border-zinc-200 px-3 py-2 text-center dark:border-zinc-800"><a href="/dashboard?tab=overview" data-link class="text-[11px] font-semibold text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white">Open dashboard</a></div>';
      const readAll = panel.querySelector('[data-notif-read-all]');
      if (readAll) readAll.addEventListener('click', async () => {
        try { await AP.api('/user/notifications/read-all', { method: 'POST' }); AP.refreshUnread(); loadNotifications(panel); AP.emit('notifications-read'); } catch (e) { AP.toast(e.message, 'error'); }
      });
      panel.querySelectorAll('[data-notif-id]').forEach((b) => b.addEventListener('click', async () => {
        const id = b.getAttribute('data-notif-id'); const link = b.getAttribute('data-notif-link');
        try { await AP.api('/user/notifications/' + id + '/read', { method: 'POST' }); } catch (_) {}
        AP.refreshUnread(); AP.emit('notifications-read');
        panel.classList.add('hidden');
        if (link) AP.navigate(link); else loadNotifications(panel);
      }));
    } catch (e) {
      panel.innerHTML = '<div class="px-3 py-4 text-xs text-rose-600">' + esc(e.message) + '</div>';
    }
  }

  function bindLayoutEvents() {
    const root = document.getElementById('app');
    root.querySelectorAll('[data-action="toggle-theme"]').forEach((b) => b.addEventListener('click', AP.toggleTheme));
    root.querySelectorAll('[data-action="back"]').forEach((b) => b.addEventListener('click', () => history.back()));
    root.querySelectorAll('[data-action="forward"]').forEach((b) => b.addEventListener('click', () => history.forward()));
    root.querySelectorAll('[data-action="logout"]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await AP.api('/auth/logout', { method: 'POST' }); } catch (_) {}
      AP.state.user = null; AP.state.pending = false; AP.state.unread = 0;
      if (AP.chatAuthChanged) AP.chatAuthChanged();
      AP.toast('Signed out.', 'info');
      AP.navigate('/');
    }));
    root.querySelectorAll('[data-open-messenger],[data-open-chat]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); closeMenus(); if (AP.openChat) AP.openChat(); }));
    const userBtn = root.querySelector('[data-action="toggle-user-menu"]');
    const userMenu = root.querySelector('#user-menu');
    if (userBtn && userMenu) userBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const opening = userMenu.classList.contains('hidden');
      closeMenus(); if (opening) { userMenu.classList.remove('hidden'); userBtn.setAttribute('aria-expanded', 'true'); }
    });
    const notifBtn = root.querySelector('[data-action="toggle-notifications"]');
    const notifPanel = root.querySelector('#notif-panel');
    if (notifBtn && notifPanel) notifBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const opening = notifPanel.classList.contains('hidden');
      closeMenus(); if (opening) { notifPanel.classList.remove('hidden'); notifBtn.setAttribute('aria-expanded', 'true'); loadNotifications(notifPanel); }
    });
    [userMenu, notifPanel].forEach((p) => { if (p) p.addEventListener('click', (e) => e.stopPropagation()); });
  }

  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('[data-dismiss-topbar]')) { AP.dismissTopNotice(); return; }
    if (!e.target.closest || !e.target.closest('#user-menu, #notif-panel, [data-user-wrap], [data-notif-wrap]')) closeMenus();
  });

  // ---------- Community popup ----------
  let popupTimer = null;
  function popupSignature(n) { return [n.title || '', n.message || '', n.button_text || '', n.link_url || '', n.image_url || ''].join('|'); }
  AP.maybeShowCommunityPopup = function () {
    const cfg = AP.state.config; const n = cfg && cfg.notices && cfg.notices.community_popup;
    if (!n || !n.enabled) return;
    if (AP.state.routeCtx.layout !== 'public') return;
    const sig = popupSignature(n);
    try { if (sessionStorage.getItem('accs_popup_seen') === sig) return; } catch (_) {}
    if (document.getElementById('community-popup')) return;
    clearTimeout(popupTimer);
    popupTimer = setTimeout(() => {
      if (AP._modals.length) return;
      if (AP.state.routeCtx.layout !== 'public' || !AP.state.config || !AP.state.config.notices.community_popup || !AP.state.config.notices.community_popup.enabled) return;
      const cur = AP.state.config.notices.community_popup;
      if (popupSignature(cur) !== sig) return;
      if (document.getElementById('community-popup')) return;
      try { sessionStorage.setItem('accs_popup_seen', sig); } catch (_) {}
      const wrap = document.createElement('div');
      wrap.id = 'community-popup';
      wrap.className = 'fixed inset-0 z-[105] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px] animate-fade-in';
      const btn = cur.button_text || '';
      const link = cur.link_url || '';
      const ext = /^https?:\/\//i.test(link);
      wrap.innerHTML = '<div class="relative w-full max-w-md rounded-[6px] border border-zinc-200 bg-white p-5 shadow-xl animate-slide-up dark:border-zinc-700 dark:bg-[#18181b]" role="dialog" aria-modal="true" aria-labelledby="community-popup-title" tabindex="-1">' +
        '<button type="button" class="btn btn-ghost btn-icon absolute right-2.5 top-2.5" data-popup-close aria-label="Close popup"><i data-lucide="x"></i></button>' +
        (cur.image_url ? '<img src="' + esc(cur.image_url) + '" alt="" class="mb-4 h-36 w-full rounded-[5px] border border-zinc-200 object-cover dark:border-zinc-700">' : '<div class="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-[6px] bg-rose-50 text-[#c81e1e] dark:bg-rose-950/40 dark:text-rose-300"><i data-lucide="users" class="h-5 w-5"></i></div>') +
        '<h2 id="community-popup-title" class="pr-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">' + esc(cur.title) + '</h2>' +
        '<p class="mt-2 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">' + esc(cur.message) + '</p>' +
        '<div class="mt-5 flex flex-col gap-2">' + (btn ? (link ? '<a href="' + esc(link) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '') + ' class="btn btn-primary btn-lg w-full" data-popup-link>' + esc(btn) + '</a>' : '<button type="button" class="btn btn-primary btn-lg w-full" data-popup-cta>' + esc(btn) + '</button>') : '') +
        '<button type="button" class="btn btn-ghost w-full" data-popup-close>Maybe later</button></div></div>';
      document.body.appendChild(wrap);
      AP.icons();
      const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      document.addEventListener('keydown', onKey);
      wrap.querySelectorAll('[data-popup-close]').forEach((b) => b.addEventListener('click', close));
      const cta = wrap.querySelector('[data-popup-cta]'); if (cta) cta.addEventListener('click', close);
      wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
      wrap.querySelector('[data-popup-link]')?.addEventListener('click', () => { close(); });
      setTimeout(() => { const dlg = wrap.querySelector('[role="dialog"]'); if (dlg) dlg.focus(); }, 30);
    }, 850);
  };

  // ---------- Direct Contact / Support Messenger → live chat ----------
  AP.openDirectContact = function () { if (AP.openChat) AP.openChat(); };
  AP.openMessenger = function () { if (AP.openChat) AP.openChat(); };
})();

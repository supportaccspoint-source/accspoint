/* AccsPoint app boot: session + config bootstrap, route fallback, background pollers. */
(function () {
  'use strict';
  const AP = window.AP;

  // Dynamic product routes (/<category>/<slug>, /<category>/<subcategory>/<slug>) are registered last
  // so they can never shadow static pages such as /about, /deals or /admin/*.
  if (typeof AP.addProductRoutes === 'function') AP.addProductRoutes();
  AP.addRoute('*', AP.notFoundView);

  function isAdminContext() {
    const u = AP.state.user;
    return !!(u && u.status === 'ACTIVE' && u.role === 'SUPER_ADMIN' && location.pathname.indexOf('/admin') === 0);
  }

  function refreshAdminBadges() {
    if (isAdminContext() && typeof AP.refreshAdminSummary === 'function') AP.refreshAdminSummary();
  }

  function refreshLiveBits() {
    if (typeof AP.loadConfig === 'function') AP.loadConfig(true);
    const u = AP.state.user;
    if (u && u.status === 'ACTIVE' && typeof AP.refreshUnread === 'function') AP.refreshUnread();
    refreshAdminBadges();
  }

  function startPollers() {
    // Storefront notices / branding / tracking config — every 20s.
    setInterval(() => { if (!document.hidden) AP.loadConfig(true); }, 20000);
    // Unread notification count — every 30s.
    setInterval(() => {
      if (document.hidden) return;
      const u = AP.state.user;
      if (u && u.status === 'ACTIVE' && typeof AP.refreshUnread === 'function') AP.refreshUnread();
    }, 30000);
    // Admin sidebar count badges — every 30s while inside /admin.
    setInterval(() => { if (!document.hidden) refreshAdminBadges(); }, 30000);
    // Catch up immediately when a background tab becomes visible again.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshLiveBits(); });
  }

  async function boot() {
    // Load public config + the current session in parallel. Never let either block the first paint.
    try {
      await Promise.all([
        AP.loadConfig ? AP.loadConfig(true) : Promise.resolve(),
        AP.refreshUser ? AP.refreshUser() : Promise.resolve()
      ]);
    } catch (e) { console.warn('Boot preload failed', e); }
    try { await AP.renderRoute(); } catch (e) { console.error('Initial render failed', e); }
    startPollers();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();

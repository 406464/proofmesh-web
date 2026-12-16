/* Pre-paint bootstrap, kept external so a strict CSP (script-src 'self') keeps
 * working. Classic script in <head>: runs before first paint. Applies the saved
 * theme (light unless the visitor chose dark) and initializes the optional
 * runtime config hook; deployments may override this file (e.g. proxy
 * injection of window.__PROOFMESH_CONFIG__).
 */
try {
  if (document.cookie.split('; ').includes('proofmesh_theme=dark')) {
    document.documentElement.dataset.theme = 'dark';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0b0e0a');
  }
} catch (_) {
  /* Browser privacy settings can disable cookies. */
}
/* Optional pre-injected runtime config; the app probes /api/web/bootstrap. */
window.__PROOFMESH_CONFIG__ = window.__PROOFMESH_CONFIG__ || {};

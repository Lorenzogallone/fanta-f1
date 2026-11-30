/**
 * @file swUpdate.js
 * @description Reload after a deploy without losing work.
 * The service worker activates new versions at once (skipWaiting + clientsClaim
 * in sw.js). Reloading right away could wipe a half-filled lineup, so the
 * reload waits until the user leaves the pages where they edit something.
 */

/** Pages with forms whose input would be lost by a reload */
const EDITING_PATHS = [/^\/lineup\b/, /^\/schiera\b/, /^\/formations\//, /^\/admin\b/, /^\/profil(e|o)\b/];

/** Minimum gap between two reloads after a failed chunk load (avoids loops) */
const CHUNK_RELOAD_GAP_MS = 10_000;

/**
 * @param {string} pathname
 * @returns {boolean} True on a page where the user may be editing
 */
export function isEditingPath(pathname) {
  return EDITING_PATHS.some((re) => re.test(pathname));
}

/**
 * Installs the deferred reload. Call once, before rendering.
 */
export function installSwUpdateReload() {
  if (!("serviceWorker" in navigator)) return;

  // First install has no previous controller: nothing to update, don't reload the splash
  const hadController = Boolean(navigator.serviceWorker.controller);
  let pending = false;
  let reloading = false;

  const reload = () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  };
  const reloadIfSafe = () => {
    if (pending && !isEditingPath(window.location.pathname)) reload();
  };

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;
    pending = true;
    reloadIfSafe();
  });

  // Route changes: React Router uses pushState/replaceState, back/forward fire popstate
  for (const method of ["pushState", "replaceState"]) {
    const original = window.history[method];
    window.history[method] = function (...args) {
      const result = original.apply(this, args);
      reloadIfSafe();
      return result;
    };
  }
  window.addEventListener("popstate", reloadIfSafe);

  // A lazy chunk of the old version is gone after the update: reload (at most
  // once every few seconds) instead of showing a broken page
  window.addEventListener("vite:preloadError", (event) => {
    let last = 0;
    try { last = Number(sessionStorage.getItem("fanta-f1-chunk-reload")) || 0; } catch { /* ignore */ }
    if (Date.now() - last < CHUNK_RELOAD_GAP_MS) return; // let the error surface
    try { sessionStorage.setItem("fanta-f1-chunk-reload", String(Date.now())); } catch { /* ignore */ }
    event.preventDefault();
    reload();
  });
}

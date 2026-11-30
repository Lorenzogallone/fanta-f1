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

/** Minimum gap between two update checks when the app comes back to the foreground */
export const UPDATE_CHECK_GAP_MS = 10 * 60 * 1000;

/**
 * Throttle for the foreground update check.
 * @param {number} now - Current time (ms)
 * @param {number} lastCheck - Time of the previous check (ms), 0 if none
 * @param {number} [gap] - Minimum gap (ms)
 * @returns {boolean} True when a new check is due
 */
export function isUpdateCheckDue(now, lastCheck, gap = UPDATE_CHECK_GAP_MS) {
  return !lastCheck || now - lastCheck >= gap;
}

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

  // An installed PWA (iOS above all) can stay in the background for days and
  // only checks for a new service worker on a full launch. Ask for one when the
  // app comes back to the foreground, at most every few minutes. A new version
  // then takes over through controllerchange and the deferred reload above.
  let lastUpdateCheck = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    if (!isUpdateCheckDue(now, lastUpdateCheck)) return;
    lastUpdateCheck = now;
    navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => { /* offline or no registration: try again next time */ });
  });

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

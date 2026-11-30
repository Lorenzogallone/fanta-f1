/**
 * @file pwaInstall.js
 * @description Helpers for the "install the app" banner (InstallPwaBanner.jsx).
 */

/** localStorage key: time (ms) the banner was last closed. Older builds stored "true". */
export const PWA_DISMISS_KEY = "fanta-f1-pwa-dismissed";

/** After a dismissal the banner comes back after this long */
export const PWA_DISMISS_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * iPhone, iPod or iPad, in any browser. iPadOS 13+ reports a Mac user agent:
 * it is told apart from a real Mac by its touch screen.
 * @param {{userAgent?: string, platform?: string, maxTouchPoints?: number}} nav
 * @returns {boolean}
 */
export function isIosDevice(nav) {
  const ua = (nav?.userAgent || "").toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return true;
  // From the user agent, not navigator.platform: an Android user agent can come
  // with platform "MacIntel" (desktop browser emulating a phone)
  return /macintosh/.test(ua) && (nav?.maxTouchPoints || 0) > 1;
}

/**
 * On iOS every browser can add to the Home Screen (Safari; Chrome and Firefox
 * since iOS 16.4) through the share menu, so the banner shows the same steps.
 * In-app browsers (Instagram, Facebook...) can't: no banner there.
 * @param {{userAgent?: string, platform?: string, maxTouchPoints?: number}} nav
 * @returns {boolean}
 */
export function canShowIosInstallHint(nav) {
  if (!isIosDevice(nav)) return false;
  const ua = (nav?.userAgent || "").toLowerCase();
  return !/fban|fbav|instagram|line\/|gsa\//.test(ua);
}

/**
 * Reads the stored dismissal.
 * @param {string|null} value - Raw localStorage value
 * @param {number} now - Current time (ms)
 * @returns {{hidden: boolean, migrate: boolean}} hidden: don't show now;
 *   migrate: the old permanent "true" should be rewritten as a timestamp
 */
export function readDismissal(value, now) {
  if (!value) return { hidden: false, migrate: false };
  // Old builds hid the banner forever: restart the 30 days from now
  if (value === "true") return { hidden: true, migrate: true };
  const at = Number(value);
  if (!Number.isFinite(at)) return { hidden: false, migrate: false };
  return { hidden: now - at < PWA_DISMISS_DAYS * DAY_MS, migrate: false };
}

/**
 * @file viewTransition.js
 * @description Section transitions with the View Transitions API.
 *
 * The router is a declarative <BrowserRouter>, whose own `viewTransition` prop
 * needs a data router. So in-app link clicks are caught in the capture phase,
 * held back, and replayed inside document.startViewTransition(): the browser
 * snapshots the old page, the original click navigates as usual, and the
 * transition waits until PageTransition (App.jsx) has committed the new route
 * (settlePageTransition). Browsers without the API, reduced motion, back/forward
 * and programmatic navigations keep the CSS enter animation.
 * Between tabs speed streaks fly across (spawnStreak), and a tap on the bars
 * during a transition is replayed instead of lost (installViewTransitions).
 */

const REDUCED = "(prefers-reduced-motion: reduce)";
/** Longest the page may stay frozen waiting for the new route (lazy chunk on a slow network) */
const MAX_WAIT_MS = 1200;

/** Bottom tab order: decides which way a page slides */
export const TAB_ORDER = [
  ["/", "/leaderboard", "/classifica"],
  ["/history", "/storico"],
  ["/lineup", "/schiera", "/formations"],
  ["/results", "/risultati"],
  ["/participant", "/partecipante", "/profile", "/profilo"],
];

export const tabIndex = (pathname) =>
  TAB_ORDER.findIndex((paths) => paths.some((p) => (p === "/" ? pathname === "/" : pathname.startsWith(p))));

/** "forward" / "back" between tabs, "deeper" for any other page */
export function navDirection(fromPath, toPath) {
  const from = tabIndex(fromPath);
  const to = tabIndex(toPath);
  if (from === -1 || to === -1 || from === to) return "deeper";
  return to > from ? "forward" : "back";
}

let pending = null; // resolves the running transition's update callback
let running = false;
let current = null; // the running ViewTransition

/** True while a view transition drives the page change (the CSS enter animation is skipped) */
export const isViewTransitionRunning = () => running;

/** Called by PageTransition once the new route is in the DOM */
export function settlePageTransition() {
  if (pending) {
    pending();
    pending = null;
  }
}

/**
 * iPhone / iPad (every browser there is WebKit): view transitions glitch with
 * these layers, so they get the plain CSS enter animation (App.jsx PageTransition).
 */
const IOS_WEBKIT =
  typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("-webkit-touch-callout", "none");

const supported = () =>
  typeof document !== "undefined" &&
  typeof document.startViewTransition === "function" &&
  !IOS_WEBKIT &&
  document.documentElement.dataset.fxNoVt == null && // dev motion panel: try the fallback path
  !window.matchMedia(REDUCED).matches;

const streaksOn = () => !window.matchMedia(REDUCED).matches;

/**
 * Speed streak that sweeps along the top bar between two tabs.
 * - Inside a view transition the element only exists in the new state: its
 *   snapshot ("streak" layer, below the bars) is what moves (motion.css).
 * - Without the API (`live`) the element animates itself.
 * Removed when done, so it never sits in the page.
 * @param {"forward"|"back"} dir
 * @param {boolean} live - animate the element itself (fallback path)
 * @returns {Function} remover
 */
export function spawnStreak(dir, live) {
  if (!streaksOn() || (dir !== "forward" && dir !== "back")) return () => {};
  const el = document.createElement("div");
  el.className = `fx-streak is-${dir}${live ? " is-live" : ""}`;
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = "<i></i>";
  // Just under the top bar, whatever its height (phone / desktop)
  const bar = document.querySelector(".navbar-modern");
  if (bar) el.style.setProperty("--fx-streak-top", `${Math.round(bar.getBoundingClientRect().bottom)}px`);
  document.body.appendChild(el);
  const remove = () => el.remove();
  if (live) setTimeout(remove, 600);
  return remove;
}

/** Elements that carry the shared "race" morph into the race weekend page */
const RACE_SOURCES = ".home-hero.is-link, .res-list-row, .res-race-link";

/**
 * Runs `navigate` inside a view transition, or straight away where unsupported.
 * @param {Function} navigate - performs the navigation (a replayed click)
 * @param {string} toPath - destination pathname
 * @param {Element} [source] - clicked element, morphs into the race hero when it is a race link
 */
export function transitionTo(navigate, toPath, source) {
  if (!supported()) {
    navigate();
    return;
  }
  const root = document.documentElement;
  root.dataset.navDir = navDirection(window.location.pathname, toPath);

  const morph = source && toPath.startsWith("/race/") ? source.closest(RACE_SOURCES) : null;
  if (morph) morph.style.viewTransitionName = "race-hero";

  running = true;
  let removeStreak = () => {};
  let vt;
  try {
    vt = document.startViewTransition(
      () =>
        new Promise((resolve) => {
          pending = resolve;
          if (morph) morph.style.viewTransitionName = "";
          removeStreak = spawnStreak(root.dataset.navDir, false);
          navigate();
          setTimeout(resolve, MAX_WAIT_MS);
        })
    );
  } catch {
    running = false;
    if (morph) morph.style.viewTransitionName = "";
    navigate();
    return;
  }
  current = vt;
  vt.ready.catch(() => {}); // rejects when skipped (a replayed tap): nothing to do
  vt.finished.finally(() => {
    if (current === vt) current = null;
    running = false;
    removeStreak();
    delete root.dataset.navDir;
  });
}

/**
 * Same-origin in-app link that React Router will handle with a push
 * @param {MouseEvent} e
 * @returns {HTMLAnchorElement|null}
 */
function routedAnchor(e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = e.target.closest?.("a[href]");
  if (!a || a.target || a.hasAttribute("download") || a.dataset.noTransition != null) return null;
  // A button or field inside the link handles its own click
  const inner = e.target.closest("button, input, select, textarea, label");
  if (inner && a.contains(inner)) return null;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  if (url.pathname === window.location.pathname) return null; // same page or hash link: no route change
  return a;
}

let replaying = false;

/**
 * Installs the click interception. Returns the cleanup.
 * Covers <Link>s and the Home "next race" card (a clickable div).
 */
export function installViewTransitions() {
  if (typeof document === "undefined" || typeof document.startViewTransition !== "function") return () => {};

  const onClick = (e) => {
    if (replaying || !supported()) return;
    let el = routedAnchor(e);
    let toPath = el ? new URL(el.href, window.location.href).pathname : null;
    if (!el && e.button === 0) {
      const hero = e.target.closest?.(".home-hero.is-link");
      if (hero && !e.target.closest("a, button")) {
        el = hero;
        toPath = "/race/";
      }
    }
    if (!el) return;

    // Hold the click back and replay it once the old page is captured
    e.preventDefault();
    e.stopPropagation();
    transitionTo(
      () => {
        replaying = true;
        try {
          el.click();
        } finally {
          replaying = false;
        }
      },
      toPath,
      el
    );
  };

  // While a transition runs the browser sends every tap to <html> (the page is
  // only a picture). A tap on the bars, which never move, ends the transition
  // and is replayed on what is under the finger, so a quick second tab switch works.
  const BAR_TARGETS = ".bottom-tabbar a, .bottom-tabbar button, .navbar-modern a, .navbar-modern button";
  const onPointerUp = (e) => {
    const vt = current;
    if (!vt || e.target !== document.documentElement) return;
    const { clientX: x, clientY: y } = e;
    vt.skipTransition();
    vt.finished.finally(() =>
      requestAnimationFrame(() => document.elementFromPoint(x, y)?.closest(BAR_TARGETS)?.click())
    );
  };

  document.addEventListener("click", onClick, true);
  document.addEventListener("pointerup", onPointerUp, true);
  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("pointerup", onPointerUp, true);
  };
}

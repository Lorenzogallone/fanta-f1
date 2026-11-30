/**
 * @file moments.js
 * @description Which full-screen moments (components/Celebration.jsx) are on screen.
 * Other animations wait for them: the leaderboard reveal plays once the moment
 * is closed (otherwise it would run unseen under it), the guided tour starts after.
 */

import { useEffect, useSyncExternalStore } from "react";

export const MOMENTS_IDLE_EVENT = "fantaf1:moments-idle";

let openCount = 0;
const listeners = new Set();

const notify = () => listeners.forEach((fn) => fn());

/** True while at least one moment is on screen */
export const isMomentOpen = () => openCount > 0;

/** Registers a moment for as long as `open` is true */
export function useMomentRegistration(open) {
  useEffect(() => {
    if (!open) return undefined;
    openCount += 1;
    notify();
    return () => {
      openCount -= 1;
      notify();
      if (openCount === 0) window.dispatchEvent(new Event(MOMENTS_IDLE_EVENT));
    };
  }, [open]);
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** @returns {boolean} true when no moment is on screen */
export const useMomentsIdle = () => useSyncExternalStore(subscribe, () => openCount === 0, () => true);

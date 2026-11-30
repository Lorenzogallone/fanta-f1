/**
 * @file useOnlineStatus.js
 * Tracks the browser's online/offline state (navigator.onLine + window events).
 */
import { useSyncExternalStore } from "react";

const subscribe = (onChange) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

const getSnapshot = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);
const getServerSnapshot = () => true;

/**
 * @returns {boolean} false while the device is offline
 */
export function useOnlineStatus() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

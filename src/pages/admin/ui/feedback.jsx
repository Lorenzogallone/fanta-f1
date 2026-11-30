/**
 * @file feedback.jsx
 * @description The one admin feedback pattern: spinner in the button while the
 * action runs (see useAdminAction / BusyButton), then a toast. Success goes away
 * after 3 s; an error stays until tapped and carries the message.
 * Colours come from ThemedToaster (App.jsx), so both themes are covered.
 */

import { useCallback, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useLanguage } from "../../../hooks/useLanguage";
import { error as logError } from "../../../utils/logger";

/** @param {string} message */
export const notifySuccess = (message) =>
  toast.success(message, { duration: 3000, position: "top-center" });

/**
 * Error toast that stays until the admin taps it.
 * @param {string} message
 */
export const notifyError = (message) =>
  toast.error(
    (tt) => (
      <button type="button" className="admin-toast-msg" onClick={() => toast.dismiss(tt.id)}>
        {message}
      </button>
    ),
    { duration: Infinity, position: "top-center" }
  );

/**
 * Runs admin actions with one busy key at a time.
 * `run(key, fn, { success, error })`: busy=key while fn runs, then a success
 * toast (string or fn(result)) or an error toast «<error>: <message>».
 * Resolves to { ok, value } so callers can close a sheet only on success.
 * @returns {{ busy: string|null, run: Function }}
 */
export function useAdminAction() {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(null);
  // Guards against a second tap while the first write is still running
  const running = useRef(false);

  const run = useCallback(
    async (key, fn, { success, error: errorText } = {}) => {
      if (running.current) return { ok: false };
      running.current = true;
      setBusy(key);
      try {
        const value = await fn();
        const text = typeof success === "function" ? success(value) : success;
        if (text) notifySuccess(text);
        return { ok: true, value };
      } catch (err) {
        logError(err);
        notifyError(`${errorText || t("common.error")}: ${err?.message || err}`);
        return { ok: false, error: err };
      } finally {
        running.current = false;
        setBusy(null);
      }
    },
    [t]
  );

  return { busy, run };
}

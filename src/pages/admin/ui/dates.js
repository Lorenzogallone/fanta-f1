/**
 * @file dates.js
 * @description Admin dates in the active language (not a hardcoded it-IT) and
 * the user's time zone.
 */

import { useCallback } from "react";
import { useLanguage } from "../../../hooks/useLanguage";
import { useTimezone } from "../../../hooks/useTimezone";

/**
 * Date formatters in the active language and the user's time zone.
 * @returns {{ locale: string, date: Function, dateTime: Function, short: Function }}
 */
export function useAdminDates() {
  const { currentLanguage } = useLanguage();
  const { timezone } = useTimezone();
  const locale = currentLanguage === "en" ? "en-GB" : "it-IT";
  const toDate = (v) => {
    if (!v) return null;
    if (typeof v.toDate === "function") return v.toDate();
    if (typeof v.seconds === "number") return new Date(v.seconds * 1000);
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const fmt = useCallback(
    (opts) => (v) => {
      const d = toDate(v);
      return d ? d.toLocaleString(locale, { ...opts, timeZone: timezone }) : "—";
    },
    [locale, timezone]
  );
  return {
    locale,
    /** «12 mar» */
    short: fmt({ day: "2-digit", month: "short" }),
    /** «12/03/2026» */
    date: fmt({ day: "2-digit", month: "2-digit", year: "numeric" }),
    /** «gio 12 mar 2026, 15:00» */
    dateTime: fmt({ weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }),
  };
}

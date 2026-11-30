/**
 * @file useTimezone.js
 * @description Hook for user timezone preference.
 * Priority: Firestore (users/{uid}.timezone) > localStorage > "Europe/Rome"
 * Saves to both Firestore and localStorage on change.
 * Falls back to localStorage-only for unauthenticated users.
 */

import { useState, useEffect, useCallback } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "./useAuth";

const STORAGE_KEY = "fanta-f1-timezone";
const DEFAULT_TZ = "Europe/Rome";

/**
 * Common timezone options.
 * Each entry: { value: IANA timezone, label: Italian name, labelEn: English name, flag }
 */
export const TIMEZONE_OPTIONS = [
  { value: "Europe/Rome", label: "Roma (CET)", labelEn: "Rome (CET)", flag: "🇮🇹" },
  { value: "Europe/London", label: "Londra (GMT)", labelEn: "London (GMT)", flag: "🇬🇧" },
  { value: "Europe/Paris", label: "Parigi (CET)", labelEn: "Paris (CET)", flag: "🇫🇷" },
  { value: "Europe/Berlin", label: "Berlino (CET)", labelEn: "Berlin (CET)", flag: "🇩🇪" },
  { value: "Europe/Madrid", label: "Madrid (CET)", labelEn: "Madrid (CET)", flag: "🇪🇸" },
  { value: "Europe/Zurich", label: "Zurigo (CET)", labelEn: "Zurich (CET)", flag: "🇨🇭" },
  { value: "Europe/Amsterdam", label: "Amsterdam (CET)", labelEn: "Amsterdam (CET)", flag: "🇳🇱" },
  { value: "Europe/Brussels", label: "Bruxelles (CET)", labelEn: "Brussels (CET)", flag: "🇧🇪" },
  { value: "Europe/Vienna", label: "Vienna (CET)", labelEn: "Vienna (CET)", flag: "🇦🇹" },
  { value: "Europe/Athens", label: "Atene (EET)", labelEn: "Athens (EET)", flag: "🇬🇷" },
  { value: "Europe/Lisbon", label: "Lisbona (WET)", labelEn: "Lisbon (WET)", flag: "🇵🇹" },
  { value: "America/New_York", label: "New York (EST)", labelEn: "New York (EST)", flag: "🇺🇸" },
  { value: "America/Chicago", label: "Chicago (CST)", labelEn: "Chicago (CST)", flag: "🇺🇸" },
  { value: "America/Denver", label: "Denver (MST)", labelEn: "Denver (MST)", flag: "🇺🇸" },
  { value: "America/Los_Angeles", label: "Los Angeles (PST)", labelEn: "Los Angeles (PST)", flag: "🇺🇸" },
  { value: "America/Sao_Paulo", label: "San Paolo (BRT)", labelEn: "São Paulo (BRT)", flag: "🇧🇷" },
  { value: "Asia/Dubai", label: "Dubai (GST)", labelEn: "Dubai (GST)", flag: "🇦🇪" },
  { value: "Asia/Tokyo", label: "Tokyo (JST)", labelEn: "Tokyo (JST)", flag: "🇯🇵" },
  { value: "Asia/Shanghai", label: "Shanghai (CST)", labelEn: "Shanghai (CST)", flag: "🇨🇳" },
  { value: "Asia/Singapore", label: "Singapore (SGT)", labelEn: "Singapore (SGT)", flag: "🇸🇬" },
  { value: "Asia/Kolkata", label: "India (IST)", labelEn: "India (IST)", flag: "🇮🇳" },
  { value: "Australia/Sydney", label: "Sydney (AEST)", labelEn: "Sydney (AEST)", flag: "🇦🇺" },
  { value: "Pacific/Auckland", label: "Auckland (NZST)", labelEn: "Auckland (NZST)", flag: "🇳🇿" },
];

/**
 * Timezone name in the active language, e.g. "Roma (CET)" / "Rome (CET)".
 * @param {string} value - IANA timezone
 * @param {string} lang - "it" | "en"
 * @param {Object} [opts]
 * @param {boolean} [opts.city] - City only, without the abbreviation
 * @returns {string}
 */
export function timezoneLabel(value, lang, { city = false } = {}) {
  const opt = TIMEZONE_OPTIONS.find((o) => o.value === value);
  const label = opt ? (lang === "en" ? opt.labelEn : opt.label) : String(value || "").split("/").pop().replace(/_/g, " ");
  return city ? label.replace(/\s*\(.*\)$/, "") : label;
}

function getLocalTz() {
  try {
    return localStorage.getItem(STORAGE_KEY) || DEFAULT_TZ;
  } catch {
    return DEFAULT_TZ;
  }
}

/**
 * Hook for timezone preference.
 * @returns {{ timezone: string, setTimezone: (tz: string) => void }}
 */
export function useTimezone() {
  const { user, userProfile, updateUserProfile } = useAuth();

  // Initialise from localStorage so the first render already has a value
  const [timezone, setTimezoneState] = useState(getLocalTz);

  // When the Firestore profile loads, sync its timezone to local state
  useEffect(() => {
    if (userProfile?.timezone) {
      setTimezoneState(userProfile.timezone);
      try { localStorage.setItem(STORAGE_KEY, userProfile.timezone); } catch { /* ignore */ }
    }
  }, [userProfile?.timezone]);

  /**
   * Change timezone, persist to Firestore (if logged in) and localStorage.
   */
  const setTimezone = useCallback(async (tz) => {
    setTimezoneState(tz);
    try { localStorage.setItem(STORAGE_KEY, tz); } catch { /* ignore */ }

    if (user?.uid) {
      try {
        await updateDoc(doc(db, "users", user.uid), { timezone: tz });
        updateUserProfile({ timezone: tz });
      } catch { /* non-critical */ }
    }
  }, [user, updateUserProfile]);

  return { timezone, setTimezone };
}

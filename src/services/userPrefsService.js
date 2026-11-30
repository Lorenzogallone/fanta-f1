/**
 * @file userPrefsService.js
 * @description Preferences the server needs to address push notifications:
 * users/{uid}.language ("it" | "en") and users/{uid}.notificationPrefs
 * { lineupReminders, raceCalculated, finalStandings }. A missing field means
 * Italian / enabled (functions/reminders.js reads them the same way).
 */
import { doc, updateDoc } from "firebase/firestore";
import { db } from "./firebase";
import { warn } from "../utils/logger";

/** Notification types the user can switch off */
export const NOTIFICATION_TYPES = ["lineupReminders", "raceCalculated", "finalStandings"];

/** Languages the server can write notifications in */
const SERVER_LANGUAGES = ["it", "en"];

/**
 * Notification prefs with defaults applied (missing = enabled).
 * @param {Object|null} profile - users/{uid} data
 * @returns {{ lineupReminders: boolean, raceCalculated: boolean, finalStandings: boolean }}
 */
export function getNotificationPrefs(profile) {
  const saved = profile?.notificationPrefs || {};
  return Object.fromEntries(NOTIFICATION_TYPES.map((k) => [k, saved[k] !== false]));
}

/**
 * Saves one notification type switch.
 * @param {string} uid
 * @param {string} type - One of NOTIFICATION_TYPES
 * @param {boolean} value
 */
export async function saveNotificationPref(uid, type, value) {
  if (!NOTIFICATION_TYPES.includes(type)) throw new Error(`Unknown notification type: ${type}`);
  await updateDoc(doc(db, "users", uid), { [`notificationPrefs.${type}`]: value });
}

/**
 * Saves the app language on the profile so notifications use it.
 * Fails silently: the language still works locally.
 * @param {string} uid
 * @param {string} language
 */
export async function saveLanguage(uid, language) {
  if (!uid || !SERVER_LANGUAGES.includes(language)) return;
  try {
    await updateDoc(doc(db, "users", uid), { language });
  } catch (err) {
    warn("[prefs] language not saved:", err?.code || err);
  }
}

/**
 * Profiles saved before the language field existed: store the language chosen
 * on this device, if it is not the default (missing already means Italian).
 * @param {string} uid
 * @param {Object} profile - users/{uid} data
 */
export function backfillLanguage(uid, profile) {
  if (!profile || profile.language) return;
  let local = null;
  try {
    local = localStorage.getItem("fanta-f1-language");
  } catch {
    return;
  }
  if (local && local !== "it") saveLanguage(uid, local);
}

/**
 * @file championshipDeadline.js
 * @description Championship picks deadline. Reused across ChampionshipForm,
 * ParticipantDetail, Statistics and the admin pages.
 *
 * Effective deadline = config/championship.deadlineOverride (admin) or else
 * config/championship.deadlineAuto (mid-season race start). deadlineAuto is
 * stored by the admin panel and by the weekly sync because Firestore rules
 * enforce the deadline from it (rules can't scan the calendar). If it's not
 * stored yet the deadline is computed from the calendar for display only.
 */
import { collection, query, orderBy, getDocs, doc, getDoc, setDoc, deleteField, serverTimestamp, Timestamp } from "firebase/firestore";
import { db } from "../services/firebase";
import {
  CHAMPIONSHIP_CONFIG_DOC,
  computeMidSeasonDeadline,
  effectiveDeadline,
} from "../../functions/shared/championshipDeadline.mjs";

const configRef = () => doc(db, CHAMPIONSHIP_CONFIG_DOC.collection, CHAMPIONSHIP_CONFIG_DOC.id);

/**
 * Calculate the auto deadline from the mid-season race (no override check).
 * @param {Array<Object>} [races] - Races already loaded (else read from Firestore)
 * @returns {Promise<number|null>} Deadline timestamp in ms, or null if unable to determine
 */
export async function getChampionshipDeadlineAutoMs(races) {
  try {
    const list = races || (await getDocs(query(collection(db, "races"), orderBy("round", "asc"))))
      .docs.map((d) => ({ id: d.id, ...d.data() }));
    return computeMidSeasonDeadline(list)?.getTime() ?? null;
  } catch {
    return null;
  }
}

/**
 * Get the effective championship deadline in milliseconds.
 * @returns {Promise<number|null>} Deadline timestamp in ms, or null if unable to determine
 */
export async function getChampionshipDeadlineMs() {
  try {
    const configSnap = await getDoc(configRef());
    const stored = effectiveDeadline(configSnap.exists() ? configSnap.data() : null);
    if (stored) return stored.getTime();
    return getChampionshipDeadlineAutoMs();
  } catch {
    return null;
  }
}

/**
 * Admin only: stores config/championship.deadlineAuto (the value enforced by
 * Firestore rules) when it differs from the calendar's mid-season race.
 * @param {Array<Object>} [races] - Races already loaded (else read from Firestore)
 * @returns {Promise<boolean>} True if the stored value changed
 */
export async function syncChampionshipDeadlineAuto(races) {
  const autoMs = await getChampionshipDeadlineAutoMs(races);
  const snap = await getDoc(configRef());
  const storedMs = snap.exists() ? snap.data().deadlineAuto?.toMillis?.() ?? null : null;
  if (storedMs === autoMs) return false;
  await setDoc(configRef(), {
    deadlineAuto: autoMs != null ? Timestamp.fromMillis(autoMs) : deleteField(),
    deadlineAutoUpdatedAt: serverTimestamp(),
  }, { merge: true });
  return true;
}

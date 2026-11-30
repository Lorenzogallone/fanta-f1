/**
 * @file Championship picks deadline (pure, no I/O), shared by the web app and
 * the Cloud Functions.
 *
 * Effective deadline = `config/championship.deadlineOverride` (set by the
 * admin) or else `config/championship.deadlineAuto`: the start of the
 * mid-season race, computed here and stored by the admin page / weekly sync
 * so that Firestore rules can enforce it (rules can't scan the calendar).
 */

export const CHAMPIONSHIP_CONFIG_DOC = { collection: "config", id: "championship" };

/**
 * Converts a Firestore Timestamp / Date / millis to a Date
 * @param {*} v
 * @returns {Date|null}
 */
function asDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v.toDate === "function") return v.toDate();
  if (typeof v === "number") return new Date(v);
  return null;
}

/**
 * Mid-season race start (the race at position ceil(n/2) of the calendar
 * sorted by `round`, robust to gaps in rounds)
 * @param {Array<Object>} races - Races with `round` and `raceUTC`
 * @returns {Date|null}
 */
export function computeMidSeasonDeadline(races) {
  if (!Array.isArray(races) || races.length === 0) return null;
  const sorted = [...races].sort((a, b) => (Number(a.round) || 0) - (Number(b.round) || 0));
  return asDate(sorted[Math.ceil(sorted.length / 2) - 1]?.raceUTC);
}

/**
 * Index (0-based) of the mid-season race in a calendar of `count` races
 * @param {number} count
 * @returns {number}
 */
export function midSeasonIndex(count) {
  return Math.ceil(count / 2) - 1;
}

/**
 * Whether a newly computed deadlineAuto should be written over the stored one.
 * - A stored deadline that has passed is frozen: adding races later (or next
 *   season's races) must never reopen the picks. Cleared only at a new season.
 * - With nothing stored, a computed deadline already in the past is not
 *   stored (missing already means closed): after a reset that clears the
 *   field while last season's races are still around, it must not get frozen
 *   to last season's date.
 * - Otherwise it's written when it changed.
 * @param {*} stored - Stored deadlineAuto (Timestamp/Date/null)
 * @param {Date|null} computed - Newly computed deadline
 * @param {Date} [now]
 * @returns {boolean}
 */
export function shouldStoreDeadlineAuto(stored, computed, now = new Date()) {
  const s = asDate(stored);
  if (s && s.getTime() <= now.getTime()) return false;
  if (!s && (!computed || computed.getTime() <= now.getTime())) return false;
  return (s?.getTime() ?? null) !== (computed?.getTime() ?? null);
}

/**
 * Effective deadline from the config document
 * @param {Object|null|undefined} config - config/championship data
 * @returns {Date|null}
 */
export function effectiveDeadline(config) {
  return asDate(config?.deadlineOverride) || asDate(config?.deadlineAuto);
}

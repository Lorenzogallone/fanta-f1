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
 * Whether the stored deadlineAuto may be replaced by a newly computed one.
 * Once the stored deadline has passed it is frozen: adding races later (or
 * next season's races) must never reopen the picks. It is cleared only when
 * a new season starts.
 * @param {*} stored - Stored deadlineAuto (Timestamp/Date/null)
 * @param {Date} [now]
 * @returns {boolean}
 */
export function canUpdateDeadlineAuto(stored, now = new Date()) {
  const d = asDate(stored);
  return !d || d.getTime() > now.getTime();
}

/**
 * Effective deadline from the config document
 * @param {Object|null|undefined} config - config/championship data
 * @returns {Date|null}
 */
export function effectiveDeadline(config) {
  return asDate(config?.deadlineOverride) || asDate(config?.deadlineAuto);
}

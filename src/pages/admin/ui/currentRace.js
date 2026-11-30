/**
 * @file currentRace.js
 * @description Which race the «Gara corrente» card opens on.
 */

/**
 * First race already started and not calculated (the one the Home banner
 * points to), else the last calculated one, else the first.
 * @param {Array<Object>} list - non-cancelled races sorted by date (raceUTC Timestamp)
 * @param {number} [now=Date.now()]
 * @returns {Object|null}
 */
export function pickCurrentRace(list, now = Date.now()) {
  if (!list.length) return null;
  const toCalc = list.find((r) => !r.officialResults && r.raceUTC.seconds * 1000 <= now);
  if (toCalc) return toCalc;
  const calculated = list.filter((r) => r.officialResults);
  return calculated[calculated.length - 1] || list[0];
}

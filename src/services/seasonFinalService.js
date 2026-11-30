/**
 * @file seasonFinalService.js
 * @description End of season: definitive F1 standings, prizes and the frozen
 * fanta ranking, stored in `seasons/{year}`.
 *
 * Flow: the admin saves a draft (status "draft", readable by admins only),
 * then publishes it. Publishing runs the existing championship calculation
 * (top 3 drivers/constructors of the standings, scoring unchanged), freezes
 * the fanta ranking into the doc, marks the season "published" and sets
 * `config/season.status = "finalPublished"`. Every step can be re-run: the
 * championship calculation applies only deltas, and the notification sent for
 * the publish is deduplicated server-side.
 */

import {
  doc, getDoc, getDocs, collection, setDoc, updateDoc, writeBatch, serverTimestamp, Timestamp,
} from "firebase/firestore";
import { db } from "./firebase";
import { calculateChampionshipPoints } from "./championshipPointsCalculator";
import { saveRankingSnapshot } from "./rankingSnapshot";

/** Season used when `config/season` is missing (shared contract with Phase 0) */
export const DEFAULT_SEASON = 2026;

/**
 * Reads `config/season`, falling back to season 2026 / status "active".
 * @returns {Promise<{currentSeason: number, status: string}>}
 */
export async function readSeasonConfig() {
  try {
    const snap = await getDoc(doc(db, "config", "season"));
    const data = snap.exists() ? snap.data() : {};
    return {
      currentSeason: Number(data.currentSeason) || DEFAULT_SEASON,
      status: data.status === "finalPublished" ? "finalPublished" : "active",
    };
  } catch {
    return { currentSeason: DEFAULT_SEASON, status: "active" };
  }
}

/**
 * Reads `seasons/{year}`. A missing doc returns null; players get
 * permission-denied on a draft, which also means "not published" (null).
 * @param {number} year
 * @returns {Promise<Object|null>}
 */
export async function readSeason(year) {
  try {
    const snap = await getDoc(doc(db, "seasons", String(year)));
    return snap.exists() ? { year, ...snap.data() } : null;
  } catch (err) {
    if (err?.code === "permission-denied") return null;
    throw err;
  }
}

/**
 * Normalises a prize input: empty → null, otherwise a non-negative number.
 * @param {*} v
 * @returns {number|null}
 */
export function toPrize(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Checks a standings list: no blanks, no duplicates, at least 3 entries and
 * the top 3 must be valid names (players' picks are compared by exact name).
 * @param {string[]} list
 * @param {Set<string>} validNames
 * @returns {string|null} Error key (translation) or null when valid
 */
export function validateStandings(list, validNames) {
  const names = list.filter(Boolean);
  if (names.length !== list.length) return "finalStandings.errBlank";
  if (names.length < 3) return "finalStandings.errTooShort";
  if (new Set(names).size !== names.length) return "finalStandings.errDuplicate";
  if (validNames && names.slice(0, 3).some((n) => !validNames.has(n))) return "finalStandings.errUnknown";
  return null;
}

/**
 * Saves the standings and prizes. A published season stays published (the
 * changes reach the points only on the next "Publish"); otherwise it is a draft.
 * @param {number} year
 * @param {{drivers: string[], constructors: string[], prizes: {first, second, third}}} data
 * @returns {Promise<void>}
 */
export async function saveSeasonDraft(year, { drivers, constructors, prizes }) {
  const ref = doc(db, "seasons", String(year));
  const snap = await getDoc(ref);
  const published = snap.exists() && snap.data().status === "published";
  // Lock the players' championship picks (enforced by firestore.rules)
  await lockChampionshipPicks(year);
  await setDoc(ref, {
    year,
    status: published ? "published" : "draft",
    driverStandings: drivers,
    constructorStandings: constructors,
    prizes: {
      first: toPrize(prizes?.first),
      second: toPrize(prizes?.second),
      third: toPrize(prizes?.third),
    },
    // standings saved after a publish are not yet applied to the points
    pendingChanges: published,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

/**
 * Freezes the players' championship picks for this season: from now on
 * firestore.rules rejects changes to championshipPiloti/Costruttori.
 * @param {number} year
 */
export async function lockChampionshipPicks(year) {
  await setDoc(doc(db, "config", "championship"), { picksLockedSeason: year }, { merge: true });
}

/**
 * Updates only the prizes (allowed at any time, does not touch the points).
 * @param {number} year
 * @param {{first, second, third}} prizes
 */
export async function savePrizes(year, prizes) {
  await updateDoc(doc(db, "seasons", String(year)), {
    prizes: {
      first: toPrize(prizes?.first),
      second: toPrize(prizes?.second),
      third: toPrize(prizes?.third),
    },
    updatedAt: serverTimestamp(),
  });
}

/**
 * Competition-style positions (1, 2, 2, 4), same logic as the leaderboard and
 * the ranking snapshots.
 * @param {Array<{userId, name, points}>} rows - sorted by points desc
 * @returns {Array<{userId, name, points, position}>}
 */
export function freezeRanking(rows) {
  const sorted = [...rows].sort((a, b) => b.points - a.points);
  let pos = 1;
  return sorted.map((r, i) => {
    if (i > 0 && r.points < sorted[i - 1].points) pos = i + 1;
    return { userId: r.userId, name: r.name || "", points: r.points, position: pos };
  });
}

/**
 * Publishes the saved standings. Idempotent and safe to re-run:
 * 1. championship points from the top 3 (delta-based: a re-run changes nothing);
 * 2. the fanta ranking is read back and frozen into `seasons/{year}`;
 * 3. one batch marks the season published and `config/season.status`;
 * 4. a "championship" ranking snapshot, which triggers the push notification
 *    (sent once per season, deduplicated by the Cloud Function).
 * @param {number} year
 * @returns {Promise<{fantaRanking: Array}>}
 */
export async function publishSeason(year) {
  const ref = doc(db, "seasons", String(year));
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("Season draft not found");
  const season = snap.data();
  const drivers = season.driverStandings || [];
  const constructors = season.constructorStandings || [];
  if (validateStandings(drivers) || validateStandings(constructors)) {
    throw new Error("Incomplete standings");
  }

  await lockChampionshipPicks(year);

  // 1. Existing championship scoring, unchanged (also saves championship/results)
  await calculateChampionshipPoints({
    P1: drivers[0], P2: drivers[1], P3: drivers[2],
    C1: constructors[0], C2: constructors[1], C3: constructors[2],
    savedAt: Timestamp.now(),
  });

  // 2. Freeze the fanta ranking
  const rankingSnap = await getDocs(collection(db, "ranking"));
  const fantaRanking = freezeRanking(rankingSnap.docs.map((d) => ({
    userId: d.id,
    name: d.data().name,
    points: d.data().puntiTotali ?? 0,
  })));

  // 3. Season + config in one batch (config merged: Phase 0 owns its other fields)
  const configRef = doc(db, "config", "season");
  const configSnap = await getDoc(configRef);
  const batch = writeBatch(db);
  batch.set(ref, {
    status: "published",
    fantaRanking,
    pendingChanges: false,
    ...(season.publishedAt ? {} : { publishedAt: serverTimestamp() }),
    lastPublishedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }, { merge: true });
  batch.set(configRef, {
    ...(configSnap.exists() && configSnap.data().currentSeason ? {} : { currentSeason: year }),
    status: "finalPublished",
  }, { merge: true });
  await batch.commit();

  // 4. Snapshot last: it fires the "final standings" notification
  await saveRankingSnapshot("championship", null, { season: year, final: true });

  return { fantaRanking };
}

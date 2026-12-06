/**
 * @file championshipReview.js
 * @description End-of-season championship review (Schiera › Campionato once
 * the final standings are published): each player's picks against the
 * official top 3 (`championship/results`), points pick by pick, the saved
 * total checked against the rules, and the players ranked by championship
 * points. Pure (no Firestore), pinned by __tests__/championshipReview.test.js.
 */
import { POINTS } from "../constants/racing";
import { scoreChampionship } from "../services/scoring";

/**
 * Short driver name for narrow rows: «Andrea Kimi Antonelli» → «Antonelli»,
 * «Carlos Sainz Jr.» → «Sainz Jr.» (the full name goes in the title).
 * @param {string} name
 * @returns {string}
 */
export function surname(name) {
  const parts = String(name || "").trim().split(/\s+/);
  if (parts.length < 2) return name;
  const suffix = /^(jr|sr)\.?$/i.test(parts[parts.length - 1]);
  return parts.slice(suffix ? -2 : -1).join(" ");
}

/**
 * @param {Object|null|undefined} r - `championship/results`
 * @returns {boolean} The top 3 drivers and constructors are all there
 */
export function hasChampionshipResults(r) {
  return Boolean(r && r.P1 && r.P2 && r.P3 && r.C1 && r.C2 && r.C3);
}

/**
 * Final position by name: the official top 3 (what the points use) win over
 * the F1 standings from the API, which give the position of everyone else.
 * @param {string[]} official - top 3 names, in order
 * @param {Array<{position: string|number}>} [standings] - API standings
 * @param {string} key - name field of a standings row ("driver" | "constructor")
 * @returns {Map<string, number>}
 */
export function finalPositions(official, standings, key) {
  const map = new Map();
  (standings || []).forEach((row, i) => {
    if (row?.[key]) map.set(row[key], Number(row.position) || i + 1);
  });
  official.forEach((name, i) => {
    if (name) map.set(name, i + 1);
  });
  return map;
}

/**
 * The three picks of one group with hit, points and final position.
 * @param {string[]} picks
 * @param {string[]} official
 * @param {Map<string, number>} positions
 * @returns {Array<{slot: number, name: ?string, hit: boolean, pts: number, finalPos: ?number}>}
 */
function detailPicks(picks, official, positions) {
  return [0, 1, 2].map((i) => {
    const name = picks[i] || null;
    const hit = Boolean(name) && name === official[i];
    return {
      slot: i + 1,
      name,
      hit,
      pts: hit ? POINTS.MAIN[i + 1] : 0,
      finalPos: name ? positions.get(name) ?? null : null,
    };
  });
}

/**
 * Every player's championship result, ranked by the saved points (what is
 * in their total), with positions shared on ties (1, 2, 2, 4).
 * @param {Array<Object>} ranking - ranking docs ({ id, name, championshipPiloti, championshipCostruttori, championshipPts })
 * @param {Object} results - { P1, P2, P3, C1, C2, C3 }
 * @param {{drivers?: Array, constructors?: Array}} [standings] - F1 standings (API), optional
 * @returns {{rows: Array<Object>, mismatches: number, officialDrivers: string[], officialConstructors: string[]}}
 */
export function buildChampionshipReview(ranking, results, standings = {}) {
  const officialDrivers = [results.P1, results.P2, results.P3];
  const officialConstructors = [results.C1, results.C2, results.C3];
  const driverPos = finalPositions(officialDrivers, standings?.drivers, "driver");
  const teamPos = finalPositions(officialConstructors, standings?.constructors, "constructor");

  const rows = (ranking || []).map((r) => {
    const piloti = Array.isArray(r.championshipPiloti) ? r.championshipPiloti : [];
    const costruttori = Array.isArray(r.championshipCostruttori) ? r.championshipCostruttori : [];
    const score = scoreChampionship(piloti, costruttori, results);
    const drivers = detailPicks(piloti, officialDrivers, driverPos);
    const constructors = detailPicks(costruttori, officialConstructors, teamPos);
    // championshipPts is what the publish added to the total (missing = nothing added)
    const stored = typeof r.championshipPts === "number" ? r.championshipPts : 0;
    return {
      userId: r.id,
      name: r.name || r.id,
      hasLineup: piloti.length > 0 || costruttori.length > 0,
      drivers,
      constructors,
      hits: [...drivers, ...constructors].filter((p) => p.hit).length,
      pilotiPts: score.pilotiPts,
      costruttoriPts: score.costruttoriPts,
      driversPerfect: score.pilotiPts === 30,
      constructorsPerfect: score.costruttoriPts === 30,
      jollyBonus: score.jollyBonus,
      computed: score.total,
      total: stored,
      mismatch: stored !== score.total,
    };
  });

  rows.sort((a, b) =>
    b.total - a.total
    || Number(b.hasLineup) - Number(a.hasLineup)
    || String(a.name).localeCompare(String(b.name), "it"));

  let pos = 1;
  rows.forEach((row, i) => {
    if (i > 0 && row.total < rows[i - 1].total) pos = i + 1;
    row.position = pos;
  });

  return {
    rows,
    mismatches: rows.filter((r) => r.mismatch).length,
    officialDrivers,
    officialConstructors,
  };
}

/**
 * Does the official top 3 match the F1 standings from the API?
 * @param {Object} results - { P1, P2, P3, C1, C2, C3 }
 * @param {{drivers?: Array, constructors?: Array}|null|undefined} standings
 * @returns {boolean|null} null when the API standings are not available
 */
export function matchesStandings(results, standings) {
  const d = (standings?.drivers || []).slice(0, 3).map((r) => r.driver);
  const c = (standings?.constructors || []).slice(0, 3).map((r) => r.constructor);
  if (d.length < 3 || c.length < 3) return null;
  return d.every((n, i) => n === results[`P${i + 1}`])
    && c.every((n, i) => n === results[`C${i + 1}`]);
}

/**
 * @file scoring.js
 * @description Pure scoring rules (no Firestore). Used by pointsCalculator,
 * championshipPointsCalculator and the History page, and pinned by
 * src/services/__tests__/scoring.test.js. Rules: README.md "Scoring System".
 */
import { POINTS } from "../constants/racing";

/**
 * Points of one race lineup, as saved by pointsCalculator.
 * @param {Object} s - Submission (mainP1..3, mainJolly, mainJolly2, sprintP1..3,
 *   sprintJolly, isLate, latePenalty, isLateSprint, latePenaltySprint)
 * @param {Object} official - { P1, P2, P3, SP1, SP2, SP3 }
 * @param {Object} opts
 * @param {boolean} opts.sprintPresent - Sprint results exist and the sprint is not cancelled
 * @param {boolean} opts.doublePoints - Last race of the season
 * @returns {{ mainPts: number, sprintPts: number, perfectPodium: boolean }}
 */
export function scoreRaceSubmission(s, official, { sprintPresent, doublePoints }) {
  const { P1, P2, P3, SP1, SP2, SP3 } = official;

  // MAIN race
  let mainPts;
  let perfectPodium = false;
  if (!s.mainP1) {
    mainPts = POINTS.PENALTY_EMPTY_LIST;
  } else {
    // Base points (position matches only, without jolly)
    let basePts = 0;
    if (s.mainP1 === P1) basePts += POINTS.MAIN[1];
    if (s.mainP2 === P2) basePts += POINTS.MAIN[2];
    if (s.mainP3 === P3) basePts += POINTS.MAIN[3];

    // Perfect podium (29 base points) → becomes 30 + an extra jolly
    if (basePts === 29) {
      basePts += 1;
      perfectPodium = true;
    }

    mainPts = basePts;
    const podio = [P1, P2, P3];
    if (s.mainJolly  && podio.includes(s.mainJolly )) mainPts += POINTS.BONUS_JOLLY_MAIN;
    if (s.mainJolly2 && podio.includes(s.mainJolly2)) mainPts += POINTS.BONUS_JOLLY_MAIN;
  }

  // Late submission penalty for the main race lineup
  if (s.isLate && s.latePenalty) {
    mainPts += s.latePenalty; // -3
  }

  // SPRINT
  let sprintPts = 0;
  if (sprintPresent) {
    if (!s.sprintP1) {
      sprintPts = POINTS.PENALTY_EMPTY_LIST;
    } else {
      if (s.sprintP1 === SP1) sprintPts += POINTS.SPRINT[1];
      if (s.sprintP2 === SP2) sprintPts += POINTS.SPRINT[2];
      if (s.sprintP3 === SP3) sprintPts += POINTS.SPRINT[3];

      const sprintPodio = [SP1, SP2, SP3];
      if (s.sprintJolly && sprintPodio.includes(s.sprintJolly))
        sprintPts += POINTS.BONUS_JOLLY_SPRINT;
    }

    // Late submission penalty for the sprint lineup (sprint points only)
    if (s.isLateSprint && s.latePenaltySprint) {
      sprintPts += s.latePenaltySprint; // -3
    }
  }

  // Double points for the last race (penalties included)
  if (doublePoints) {
    mainPts   *= 2;
    sprintPts *= 2;
  }

  return { mainPts, sprintPts, perfectPodium };
}

/**
 * Points of a player with no lineup for the race.
 * @param {Object} opts
 * @param {boolean} opts.sprintPresent
 * @param {boolean} opts.doublePoints
 * @returns {{ mainPts: number, sprintPts: number }}
 */
export function scoreMissingSubmission({ sprintPresent, doublePoints }) {
  const factor = doublePoints ? 2 : 1;
  return {
    mainPts: POINTS.PENALTY_EMPTY_LIST * factor,
    sprintPts: sprintPresent ? POINTS.PENALTY_EMPTY_LIST * factor : 0,
  };
}

/**
 * Championship points for one player's picks.
 * @param {string[]} pilotiPicks - [D1, D2, D3]
 * @param {string[]} costruttoriPicks - [C1, C2, C3]
 * @param {Object} results - { P1, P2, P3, C1, C2, C3 }
 * @returns {{ pilotiPts: number, costruttoriPts: number, total: number, jollyBonus: number }}
 */
export function scoreChampionship(pilotiPicks, costruttoriPicks, results) {
  const { P1, P2, P3, C1, C2, C3 } = results;

  let pilotiPts = 0;
  if (pilotiPicks[0] === P1) pilotiPts += POINTS.MAIN[1];
  if (pilotiPicks[1] === P2) pilotiPts += POINTS.MAIN[2];
  if (pilotiPicks[2] === P3) pilotiPts += POINTS.MAIN[3];

  let costruttoriPts = 0;
  if (costruttoriPicks[0] === C1) costruttoriPts += POINTS.MAIN[1];
  if (costruttoriPicks[1] === C2) costruttoriPts += POINTS.MAIN[2];
  if (costruttoriPicks[2] === C3) costruttoriPts += POINTS.MAIN[3];

  // Perfect prediction (29 points) → becomes 30 + an extra jolly
  let jollyBonus = 0;
  if (pilotiPts === 29) {
    pilotiPts += 1;
    jollyBonus += 1;
  }
  if (costruttoriPts === 29) {
    costruttoriPts += 1;
    jollyBonus += 1;
  }

  return { pilotiPts, costruttoriPts, total: pilotiPts + costruttoriPts, jollyBonus };
}

/**
 * Pins the scoring rules (README.md "Scoring System") as implemented today.
 * - scoreRaceSubmission / scoreMissingSubmission: what pointsCalculator saves
 * - computeScores (utils/raceScores): what the race cards display
 * - scoreChampionship: championship calculator and History page
 * Note: the code awards 12/10/7 (so a perfect podium is 29 → 30).
 */
import { describe, it, expect } from "vitest";
import { POINTS } from "../../constants/racing";
import {
  scoreRaceSubmission,
  scoreMissingSubmission,
  scoreChampionship,
} from "../scoring";
import { computeScores } from "../../utils/raceScores";

const official = {
  P1: "VER", P2: "NOR", P3: "LEC",
  SP1: "PIA", SP2: "HAM", SP3: "RUS",
};
const NO_SPRINT = { sprintPresent: false, doublePoints: false };
const SPRINT = { sprintPresent: true, doublePoints: false };
const DOUBLE = { sprintPresent: false, doublePoints: true };
const DOUBLE_SPRINT = { sprintPresent: true, doublePoints: true };

const lineup = (over = {}) => ({
  mainP1: "VER", mainP2: "NOR", mainP3: "LEC", mainJolly: "ALO",
  ...over,
});

describe("point constants", () => {
  it("main race 12/10/7, sprint 8/6/4, jolly 5/2, empty -3, late -3", () => {
    expect(POINTS.MAIN).toEqual({ 1: 12, 2: 10, 3: 7 });
    expect(POINTS.SPRINT).toEqual({ 1: 8, 2: 6, 3: 4 });
    expect(POINTS.BONUS_JOLLY_MAIN).toBe(5);
    expect(POINTS.BONUS_JOLLY_SPRINT).toBe(2);
    expect(POINTS.PENALTY_EMPTY_LIST).toBe(-3);
  });
});

describe("main race", () => {
  it("scores each exact position", () => {
    expect(scoreRaceSubmission(lineup({ mainP2: "X", mainP3: "Y" }), official, NO_SPRINT).mainPts).toBe(12);
    expect(scoreRaceSubmission(lineup({ mainP1: "X", mainP3: "Y" }), official, NO_SPRINT).mainPts).toBe(10);
    expect(scoreRaceSubmission(lineup({ mainP1: "X", mainP2: "Y" }), official, NO_SPRINT).mainPts).toBe(7);
  });

  it("gives nothing for a podium driver in the wrong position", () => {
    const s = lineup({ mainP1: "NOR", mainP2: "LEC", mainP3: "VER" });
    expect(scoreRaceSubmission(s, official, NO_SPRINT).mainPts).toBe(0);
  });

  it("29 → 30 on a perfect podium, flagged for the extra jolly", () => {
    const r = scoreRaceSubmission(lineup(), official, NO_SPRINT);
    expect(r).toEqual({ mainPts: 30, sprintPts: 0, perfectPodium: true });
  });

  it("no 29 → 30 on a partial podium", () => {
    const r = scoreRaceSubmission(lineup({ mainP3: "X" }), official, NO_SPRINT);
    expect(r.mainPts).toBe(22);
    expect(r.perfectPodium).toBe(false);
  });

  it("jolly: +5 if on the podium in any position", () => {
    const s = lineup({ mainP1: "X", mainP2: "Y", mainP3: "Z", mainJolly: "LEC" });
    expect(scoreRaceSubmission(s, official, NO_SPRINT).mainPts).toBe(5);
  });

  it("jolly off the podium gives nothing", () => {
    const s = lineup({ mainP1: "X", mainP2: "Y", mainP3: "Z", mainJolly: "ALO" });
    expect(scoreRaceSubmission(s, official, NO_SPRINT).mainPts).toBe(0);
  });

  it("second jolly adds another +5, on top of 30", () => {
    const s = lineup({ mainJolly: "VER", mainJolly2: "NOR" });
    expect(scoreRaceSubmission(s, official, NO_SPRINT).mainPts).toBe(40);
  });

  it("empty lineup scores -3", () => {
    expect(scoreRaceSubmission({}, official, NO_SPRINT).mainPts).toBe(-3);
  });

  it("late penalty is added to the main score", () => {
    const s = lineup({ isLate: true, latePenalty: -3 });
    expect(scoreRaceSubmission(s, official, NO_SPRINT).mainPts).toBe(27);
  });

  it("late flag without a penalty value changes nothing", () => {
    const s = lineup({ isLate: true });
    expect(scoreRaceSubmission(s, official, NO_SPRINT).mainPts).toBe(30);
  });

  it("late penalty does not touch the sprint", () => {
    const s = lineup({ isLate: true, latePenalty: -3, sprintP1: "PIA" });
    expect(scoreRaceSubmission(s, official, SPRINT).sprintPts).toBe(8);
  });
});

describe("sprint", () => {
  it("scores 8/6/4 and the sprint jolly +2", () => {
    const s = lineup({ sprintP1: "PIA", sprintP2: "HAM", sprintP3: "RUS", sprintJolly: "PIA" });
    expect(scoreRaceSubmission(s, official, SPRINT).sprintPts).toBe(20);
  });

  it("has no 29 → 30 rule and no extra jolly", () => {
    const s = lineup({ mainP1: "X", sprintP1: "PIA", sprintP2: "HAM", sprintP3: "RUS" });
    const r = scoreRaceSubmission(s, official, SPRINT);
    expect(r.sprintPts).toBe(18);
    expect(r.perfectPodium).toBe(false);
  });

  it("empty sprint lineup scores -3 only when the sprint counts", () => {
    expect(scoreRaceSubmission(lineup(), official, SPRINT).sprintPts).toBe(-3);
    expect(scoreRaceSubmission(lineup(), official, NO_SPRINT).sprintPts).toBe(0);
  });

  it("sprint late penalty only hits the sprint", () => {
    const s = lineup({ sprintP1: "PIA", isLateSprint: true, latePenaltySprint: -3 });
    const r = scoreRaceSubmission(s, official, SPRINT);
    expect(r.sprintPts).toBe(5);
    expect(r.mainPts).toBe(30);
  });

  it("ignores sprint picks when the sprint does not count", () => {
    const s = lineup({ sprintP1: "PIA", isLateSprint: true, latePenaltySprint: -3 });
    expect(scoreRaceSubmission(s, official, NO_SPRINT).sprintPts).toBe(0);
  });
});

describe("double points (last race)", () => {
  it("doubles everything, 29 → 30 included", () => {
    const s = lineup({ mainJolly: "VER" });
    expect(scoreRaceSubmission(s, official, DOUBLE).mainPts).toBe(70);
  });

  it("doubles the late and empty-lineup penalties too", () => {
    expect(scoreRaceSubmission(lineup({ isLate: true, latePenalty: -3 }), official, DOUBLE).mainPts).toBe(54);
    expect(scoreRaceSubmission({}, official, DOUBLE_SPRINT)).toEqual({
      mainPts: -6, sprintPts: -6, perfectPodium: false,
    });
  });
});

describe("missing lineup", () => {
  it("-3 main, -3 sprint only if the sprint counts, doubled in the last race", () => {
    expect(scoreMissingSubmission(NO_SPRINT)).toEqual({ mainPts: -3, sprintPts: 0 });
    expect(scoreMissingSubmission(SPRINT)).toEqual({ mainPts: -3, sprintPts: -3 });
    expect(scoreMissingSubmission(DOUBLE)).toEqual({ mainPts: -6, sprintPts: 0 });
    expect(scoreMissingSubmission(DOUBLE_SPRINT)).toEqual({ mainPts: -6, sprintPts: -6 });
  });
});

describe("championship", () => {
  const results = { P1: "VER", P2: "NOR", P3: "LEC", C1: "RBR", C2: "MCL", C3: "FER" };

  it("12/10/7 per drivers and constructors", () => {
    expect(scoreChampionship(["VER", "X", "Y"], ["X", "MCL", "Y"], results)).toEqual({
      pilotiPts: 12, costruttoriPts: 10, total: 22, jollyBonus: 0,
    });
  });

  it("29 → 30 and one extra jolly per perfect list", () => {
    expect(scoreChampionship(["VER", "NOR", "LEC"], ["RBR", "MCL", "FER"], results)).toEqual({
      pilotiPts: 30, costruttoriPts: 30, total: 60, jollyBonus: 2,
    });
    expect(scoreChampionship(["VER", "NOR", "LEC"], ["MCL", "RBR", "FER"], results)).toEqual({
      pilotiPts: 30, costruttoriPts: 7, total: 37, jollyBonus: 1,
    });
  });

  it("no jolly and no doubling for championship points", () => {
    expect(scoreChampionship(["NOR", "VER", "X"], [], results).total).toBe(0);
  });

  // Edge case kept as-is: the calculator refuses incomplete results, but the
  // History page also shows points for partial results, where a missing pick
  // matches a missing result (undefined === undefined).
  it("partial results: missing picks match missing results (current behaviour)", () => {
    const partial = { P1: "VER", P2: "NOR", P3: "LEC" };
    expect(scoreChampionship(["X", "Y", "Z"], [], partial).costruttoriPts).toBe(30);
  });
});

describe("display (computeScores) matches the saved points", () => {
  const drivers = ["VER", "NOR", "LEC", "ALO", null];
  const sprintDrivers = ["PIA", "HAM", "RUS", "ALO", null];
  const pick = (arr, i) => arr[i % arr.length];

  // Deterministic sweep over many lineups and race settings
  const cases = [];
  let n = 0;
  for (const doublePoints of [false, true])
    for (const sprintPresent of [false, true])
      for (let i = 0; i < 400; i++) {
        n = (n * 1103515245 + 12345) % 2147483648;
        const r = (k) => Math.floor(n / 7 ** k) % 97;
        const s = {
          mainP1: pick(drivers, r(0)), mainP2: pick(drivers, r(1)), mainP3: pick(drivers, r(2)),
          mainJolly: pick(drivers, r(3)), mainJolly2: r(4) % 3 === 0 ? pick(drivers, r(5)) : undefined,
          sprintP1: pick(sprintDrivers, r(6)), sprintP2: pick(sprintDrivers, r(7)),
          sprintP3: pick(sprintDrivers, r(8)), sprintJolly: pick(sprintDrivers, r(9)),
          ...(r(10) % 4 === 0 ? { isLate: true, latePenalty: -3 } : {}),
          ...(r(11) % 4 === 0 ? { isLateSprint: true, latePenaltySprint: -3 } : {}),
        };
        // An empty first pick means an empty lineup
        if (!s.mainP1) { delete s.mainP2; delete s.mainP3; }
        if (!s.sprintP1) { delete s.sprintP2; delete s.sprintP3; }
        cases.push({ s, doublePoints, sprintPresent });
      }

  it.each(cases.map((c, i) => [i, c]))("case %i", (_i, { s, doublePoints, sprintPresent }) => {
    const saved = scoreRaceSubmission(s, official, { sprintPresent, doublePoints });
    const shown = computeScores(s, official, doublePoints ? 2 : 1, sprintPresent);
    expect(shown.mainTotal).toBe(saved.mainPts);
    expect(shown.sprintTotal ?? 0).toBe(saved.sprintPts);
    expect(shown.total).toBe(saved.mainPts + saved.sprintPts);
  });

  it("the sweep covers perfect podiums, empty lineups and late penalties", () => {
    const all = cases.map((c) => scoreRaceSubmission(c.s, official, c));
    expect(all.some((r) => r.perfectPodium)).toBe(true);
    expect(cases.some((c) => !c.s.mainP1)).toBe(true);
    expect(cases.some((c) => c.s.isLate && c.s.mainP1)).toBe(true);
  });

  it("stored points win over the computed ones", () => {
    const s = lineup({ pointsEarned: 99, pointsEarnedSprint: 7 });
    expect(computeScores(s, official, 1, true)).toMatchObject({ mainTotal: 99, sprintTotal: 7, total: 106 });
  });
});

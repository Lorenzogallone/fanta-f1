import { describe, it, expect } from "vitest";
import {
  hasChampionshipResults,
  finalPositions,
  buildChampionshipReview,
  matchesStandings,
} from "../championshipReview";

const results = { P1: "Norris", P2: "Verstappen", P3: "Piastri", C1: "McLaren", C2: "Mercedes", C3: "Red Bull" };
const standings = {
  drivers: [
    { position: "1", driver: "Norris" },
    { position: "2", driver: "Verstappen" },
    { position: "3", driver: "Piastri" },
    { position: "4", driver: "Russell" },
    { position: "6", driver: "Hamilton" },
  ],
  constructors: [
    { position: "1", constructor: "McLaren" },
    { position: "2", constructor: "Mercedes" },
    { position: "3", constructor: "Red Bull" },
    { position: "4", constructor: "Ferrari" },
  ],
};

const player = (id, piloti, costruttori, championshipPts) => ({
  id, name: id, championshipPiloti: piloti, championshipCostruttori: costruttori, championshipPts,
});

describe("hasChampionshipResults", () => {
  it("needs all six names", () => {
    expect(hasChampionshipResults(results)).toBe(true);
    expect(hasChampionshipResults({ ...results, C3: "" })).toBe(false);
    expect(hasChampionshipResults(null)).toBe(false);
  });
});

describe("finalPositions", () => {
  it("takes the API positions, the official top 3 win", () => {
    const map = finalPositions(["Norris", "Piastri", "Verstappen"], standings.drivers, "driver");
    expect(map.get("Norris")).toBe(1);
    expect(map.get("Piastri")).toBe(2);
    expect(map.get("Verstappen")).toBe(3);
    expect(map.get("Hamilton")).toBe(6);
    expect(map.get("Nobody")).toBeUndefined();
  });

  it("works without API standings", () => {
    const map = finalPositions(["A", "B", "C"], undefined, "driver");
    expect([...map.entries()]).toEqual([["A", 1], ["B", 2], ["C", 3]]);
  });
});

describe("buildChampionshipReview", () => {
  const ranking = [
    player("raf", ["Norris", "Hamilton", "Piastri"], ["McLaren", "Ferrari", "Red Bull"], 38),
    player("stio", ["Norris", "Verstappen", "Piastri"], ["Mercedes", "McLaren", "Red Bull"], 37),
    player("ghost", [], [], 0),
    player("anna", ["Russell", "Hamilton", "Norris"], ["Ferrari", "Mercedes", "McLaren"], 10),
  ];
  const review = buildChampionshipReview(ranking, results, standings);
  const row = (id) => review.rows.find((r) => r.userId === id);

  it("scores pick by pick with the final position", () => {
    expect(row("raf").drivers).toEqual([
      { slot: 1, name: "Norris", hit: true, pts: 12, finalPos: 1 },
      { slot: 2, name: "Hamilton", hit: false, pts: 0, finalPos: 6 },
      { slot: 3, name: "Piastri", hit: true, pts: 7, finalPos: 3 },
    ]);
    expect(row("raf").pilotiPts).toBe(19);
    expect(row("raf").costruttoriPts).toBe(19);
    expect(row("raf").hits).toBe(4);
  });

  it("perfect podium: 29 → 30 and one jolly", () => {
    const r = row("stio");
    expect(r.driversPerfect).toBe(true);
    expect(r.pilotiPts).toBe(30);
    expect(r.constructorsPerfect).toBe(false);
    expect(r.costruttoriPts).toBe(7);
    expect(r.jollyBonus).toBe(1);
    expect(r.computed).toBe(37);
    expect(r.mismatch).toBe(false);
  });

  it("ranks by the saved points, ties share the position, no lineup last", () => {
    expect(review.rows.map((r) => [r.userId, r.position])).toEqual([
      ["raf", 1], ["stio", 2], ["anna", 3], ["ghost", 4],
    ]);
    expect(row("ghost").hasLineup).toBe(false);
    expect(row("ghost").drivers.every((p) => p.name === null && !p.hit)).toBe(true);
  });

  it("flags a saved total that differs from the rules", () => {
    expect(row("anna").computed).toBe(10);
    expect(review.mismatches).toBe(0);
    const off = buildChampionshipReview([player("x", ["Norris", "A", "B"], ["C", "D", "E"], 20)], results);
    expect(off.rows[0]).toMatchObject({ total: 20, computed: 12, mismatch: true });
    expect(off.mismatches).toBe(1);
  });

  it("a missing saved total counts as zero", () => {
    const r = buildChampionshipReview([{ id: "new", name: "New" }], results).rows[0];
    expect(r).toMatchObject({ total: 0, computed: 0, mismatch: false, hasLineup: false });
  });

  it("ties: 1, 1, 3", () => {
    const tied = buildChampionshipReview([
      player("a", [], [], 12), player("b", [], [], 12), player("c", [], [], 7),
    ], results);
    expect(tied.rows.map((r) => r.position)).toEqual([1, 1, 3]);
  });
});

describe("matchesStandings", () => {
  it("compares the official top 3 with the API", () => {
    expect(matchesStandings(results, standings)).toBe(true);
    expect(matchesStandings({ ...results, P2: "Piastri", P3: "Verstappen" }, standings)).toBe(false);
    expect(matchesStandings(results, null)).toBeNull();
    expect(matchesStandings(results, { drivers: standings.drivers, constructors: [] })).toBeNull();
  });
});

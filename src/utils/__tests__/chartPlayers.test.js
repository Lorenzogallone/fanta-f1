import { describe, it, expect } from "vitest";
import { pickChartPlayers } from "../chartPlayers";

const ranking = Array.from({ length: 8 }, (_, i) => ({ userId: `u${i + 1}`, position: i + 1 }));
const ids = (r) => r.players.map((p) => p.userId);

describe("pickChartPlayers", () => {
  it("keeps the top 5 when the user is already in it (no duplicate)", () => {
    const r = pickChartPlayers(ranking, 5, "u3");
    expect(ids(r)).toEqual(["u1", "u2", "u3", "u4", "u5"]);
    expect(r.withMe).toBe(false);
  });
  it("shows the top 4 plus the user when they are lower", () => {
    const r = pickChartPlayers(ranking, 5, "u7");
    expect(ids(r)).toEqual(["u1", "u2", "u3", "u4", "u7"]);
    expect(r.withMe).toBe(true);
  });
  it("draws everyone when the limit covers the ranking", () => {
    expect(ids(pickChartPlayers(ranking, 10, "u8"))).toHaveLength(8);
  });
  it("falls back to the top when the user is not ranked", () => {
    expect(ids(pickChartPlayers(ranking, 5, "ghost"))).toEqual(["u1", "u2", "u3", "u4", "u5"]);
    expect(ids(pickChartPlayers(ranking, 5, undefined))).toEqual(["u1", "u2", "u3", "u4", "u5"]);
  });
});

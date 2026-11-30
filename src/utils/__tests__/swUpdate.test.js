import { describe, it, expect } from "vitest";
import { isEditingPath, isUpdateCheckDue, UPDATE_CHECK_GAP_MS } from "../swUpdate";

describe("isEditingPath", () => {
  it("defers the reload on pages with forms", () => {
    for (const p of ["/lineup", "/schiera", "/formations/races", "/formations/championship", "/admin", "/profile", "/profilo"]) {
      expect(isEditingPath(p)).toBe(true);
    }
  });
  it("reloads right away elsewhere", () => {
    for (const p of ["/", "/leaderboard", "/history", "/results", "/statistics", "/race/abc", "/lineupx", "/participant/1"]) {
      expect(isEditingPath(p)).toBe(false);
    }
  });
});

describe("isUpdateCheckDue", () => {
  it("checks on the first return to the foreground", () => {
    expect(isUpdateCheckDue(1_000, 0)).toBe(true);
  });
  it("waits for the gap between two checks", () => {
    const last = 5_000_000;
    expect(isUpdateCheckDue(last + 60_000, last)).toBe(false);
    expect(isUpdateCheckDue(last + UPDATE_CHECK_GAP_MS - 1, last)).toBe(false);
    expect(isUpdateCheckDue(last + UPDATE_CHECK_GAP_MS, last)).toBe(true);
  });
});

import { describe, it, expect } from "vitest";
import { isEditingPath } from "../swUpdate";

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

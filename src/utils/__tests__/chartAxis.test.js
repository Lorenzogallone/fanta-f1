import { describe, it, expect } from "vitest";
import { niceAxis } from "../chartAxis";

describe("niceAxis", () => {
  it("rounds to a step that keeps the ticks few", () => {
    const a = niceAxis([-3, 10, 131]);
    expect(a.domain[0]).toBeLessThanOrEqual(-3);
    expect(a.domain[1]).toBeGreaterThanOrEqual(131);
    expect(a.ticks.length).toBeLessThanOrEqual(6);
    expect(a.ticks).toContain(0);
  });

  it("starts near the lowest value instead of 0", () => {
    const a = niceAxis([90, 100, 131]);
    expect(a.domain).toEqual([90, 140]);
    expect(a.ticks).toEqual([90, 100, 110, 120, 130, 140]);
  });

  it("handles a flat series and missing values", () => {
    expect(niceAxis([5, 5, null, undefined]).ticks.length).toBeGreaterThanOrEqual(2);
    expect(niceAxis([])).toBeNull();
  });
});

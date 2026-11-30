import { describe, it, expect } from "vitest";
import { niceAxis, positionTicks } from "../chartAxis";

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

  it("stops a small step under a slightly negative minimum", () => {
    const a = niceAxis([-3, 10, 131]);
    expect(a.domain[0]).toBe(-10);
    expect(a.ticks[0]).toBe(0);
  });
});

describe("positionTicks", () => {
  it("labels every position up to 10", () => {
    expect(positionTicks(8)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(positionTicks(1)).toEqual([1]);
  });

  it("spaces evenly above 10 and always ends on the last position", () => {
    const t = positionTicks(15);
    expect(t[0]).toBe(1);
    expect(t[t.length - 1]).toBe(15);
    expect(t.length).toBeLessThanOrEqual(7);
    for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeGreaterThanOrEqual(2);
  });
});

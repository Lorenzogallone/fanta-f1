import { describe, it, expect } from "vitest";
import { interpolate } from "../interpolate";

describe("interpolate", () => {
  it("replaces 0 (not shown as the raw placeholder)", () => {
    expect(interpolate("{{count}} su {{total}}", { count: 0, total: 8 })).toBe("0 su 8");
  });
  it("replaces strings and numbers", () => {
    expect(interpolate("Elimina {{name}}", { name: "Marco" })).toBe("Elimina Marco");
  });
  it("keeps a placeholder whose param is missing", () => {
    expect(interpolate("{{a}} {{b}}", { a: 1 })).toBe("1 {{b}}");
  });
});

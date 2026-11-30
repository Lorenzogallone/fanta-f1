import { describe, it, expect } from "vitest";
import { ordinal } from "../ordinal";

describe("ordinal", () => {
  it("uses the degree sign in Italian", () => {
    expect(ordinal(6, "it")).toBe("6°");
    expect(ordinal(1, "it")).toBe("1°");
  });

  it("uses English suffixes in English", () => {
    expect(ordinal(1, "en")).toBe("1st");
    expect(ordinal(2, "en")).toBe("2nd");
    expect(ordinal(3, "en")).toBe("3rd");
    expect(ordinal(4, "en")).toBe("4th");
    expect(ordinal(11, "en")).toBe("11th");
    expect(ordinal(12, "en")).toBe("12th");
    expect(ordinal(13, "en")).toBe("13th");
    expect(ordinal(21, "en")).toBe("21st");
    expect(ordinal(22, "en")).toBe("22nd");
    expect(ordinal(111, "en")).toBe("111th");
  });

  it("returns an empty string without a position", () => {
    expect(ordinal(null, "en")).toBe("");
    expect(ordinal(undefined, "it")).toBe("");
  });
});

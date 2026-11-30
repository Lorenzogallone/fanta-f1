import { describe, it, expect } from "vitest";
import { buildParticipantUpdate } from "./participantUpdate";

const initial = { jolly: 2, usedLateSubmission: false };

describe("buildParticipantUpdate", () => {
  it("a rename writes only the name", () => {
    expect(buildParticipantUpdate(initial, { name: "Marco", jolly: "2", usedLateSubmission: false })).toEqual({ name: "Marco" });
  });
  it("never writes puntiTotali", () => {
    const u = buildParticipantUpdate(initial, { name: "M", jolly: 5, usedLateSubmission: true, puntiTotali: 99 });
    expect(u).not.toHaveProperty("puntiTotali");
  });
  it("writes jolly only when changed", () => {
    expect(buildParticipantUpdate(initial, { name: "M", jolly: "3", usedLateSubmission: false })).toEqual({ name: "M", jolly: 3 });
  });
  it("writes the late flag only when changed", () => {
    expect(buildParticipantUpdate(initial, { name: "M", jolly: 2, usedLateSubmission: true })).toEqual({ name: "M", usedLateSubmission: true });
  });
  it("treats empty jolly as 0", () => {
    expect(buildParticipantUpdate({ jolly: 0, usedLateSubmission: false }, { name: "M", jolly: "", usedLateSubmission: false })).toEqual({ name: "M" });
  });
});

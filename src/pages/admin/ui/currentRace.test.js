import { describe, it, expect } from "vitest";
import { pickCurrentRace } from "./currentRace";

const race = (id, day, officialResults = null) => ({ id, raceUTC: { seconds: day * 86400 }, officialResults });
const now = 10 * 86400 * 1000;

describe("pickCurrentRace", () => {
  it("opens on the first started race without results", () => {
    const list = [race("r1", 1, {}), race("r2", 5), race("r3", 9), race("r4", 20)];
    expect(pickCurrentRace(list, now).id).toBe("r2");
  });
  it("falls back to the last calculated race, not R1", () => {
    const list = [race("r1", 1, {}), race("r2", 5, {}), race("r3", 20)];
    expect(pickCurrentRace(list, now).id).toBe("r2");
  });
  it("uses the first race before the season starts", () => {
    expect(pickCurrentRace([race("r1", 20), race("r2", 30)], now).id).toBe("r1");
  });
  it("returns null without races", () => {
    expect(pickCurrentRace([], now)).toBeNull();
  });
});

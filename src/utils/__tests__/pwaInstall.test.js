import { describe, it, expect } from "vitest";
import { isIosDevice, canShowIosInstallHint, readDismissal, PWA_DISMISS_DAYS } from "../pwaInstall";

const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1";
const IPHONE_FIREFOX = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15";
const IPHONE_INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0";
const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

describe("isIosDevice", () => {
  it("detects iPhone in Safari, Chrome and Firefox", () => {
    for (const userAgent of [IPHONE_SAFARI, IPHONE_CHROME, IPHONE_FIREFOX]) {
      expect(isIosDevice({ userAgent, platform: "iPhone", maxTouchPoints: 5 })).toBe(true);
    }
  });
  it("detects iPadOS behind a desktop Mac user agent", () => {
    expect(isIosDevice({ userAgent: MAC_SAFARI, platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
  });
  it("leaves out a real Mac and Android", () => {
    expect(isIosDevice({ userAgent: MAC_SAFARI, platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
    expect(isIosDevice({ userAgent: ANDROID, platform: "Linux armv8l", maxTouchPoints: 5 })).toBe(false);
    // Android user agent with a Mac platform (desktop browser emulating a phone)
    expect(isIosDevice({ userAgent: ANDROID, platform: "MacIntel", maxTouchPoints: 5 })).toBe(false);
  });
});

describe("canShowIosInstallHint", () => {
  it("shows in iOS browsers but not in in-app browsers", () => {
    expect(canShowIosInstallHint({ userAgent: IPHONE_CHROME, maxTouchPoints: 5 })).toBe(true);
    expect(canShowIosInstallHint({ userAgent: IPHONE_INSTAGRAM, maxTouchPoints: 5 })).toBe(false);
  });
});

describe("readDismissal", () => {
  const now = Date.UTC(2026, 11, 1);
  const day = 24 * 60 * 60 * 1000;
  it("shows the banner when never dismissed", () => {
    expect(readDismissal(null, now)).toEqual({ hidden: false, migrate: false });
  });
  it("turns the old permanent dismissal into a fresh 30 days", () => {
    expect(readDismissal("true", now)).toEqual({ hidden: true, migrate: true });
  });
  it("hides for 30 days, then offers again", () => {
    expect(readDismissal(String(now - 5 * day), now).hidden).toBe(true);
    expect(readDismissal(String(now - PWA_DISMISS_DAYS * day), now).hidden).toBe(false);
  });
  it("ignores a broken value", () => {
    expect(readDismissal("garbage", now).hidden).toBe(false);
  });
});

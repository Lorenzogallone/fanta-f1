/**
 * Lineup reminder targeting and send-once dedupe.
 * The Firestore part runs only against the emulator: npm run test:emulator
 */
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import reminders from "./reminders.js";

const {
  submittedUidsFrom, pendingRecipients, tokensOf, safeTimezone, wants, lineupTargets, byLanguage,
  loadRecipients, loadSubmittedUids, claimNotification, sendOnce,
} = reminders;

const user = (uid, extra = {}) => ({ uid, timezone: "Europe/Rome", tokens: [`t-${uid}`], ...extra });

describe("who still needs a reminder", () => {
  const subs = [
    { id: "a", data: { mainP1: "VER", sprintP1: "PIA" } },
    { id: "b", data: { mainP1: "VER" } },
    { id: "c", data: { sprintP1: "PIA" } },
    { id: "d", data: { mainP1: null } },
  ];

  it("main: submitted means mainP1 is set", () => {
    expect([...submittedUidsFrom(subs, "main")].sort()).toEqual(["a", "b"]);
  });

  it("sprint: submitted means sprintP1 is set", () => {
    expect([...submittedUidsFrom(subs, "sprint")].sort()).toEqual(["a", "c"]);
  });

  it("drops the users who submitted", () => {
    const all = ["a", "b", "c", "d", "e"].map((u) => user(u));
    const pending = pendingRecipients(all, submittedUidsFrom(subs, "main"));
    expect(pending.map((r) => r.uid)).toEqual(["c", "d", "e"]);
  });

  it("honours notificationPrefs.lineupReminders (missing = enabled)", () => {
    const all = [
      user("a"),
      user("b", { prefs: { lineupReminders: false } }),
      user("c", { prefs: { raceCalculated: false } }),
      user("d", { prefs: { lineupReminders: true } }),
    ];
    expect(wants(all[0], "lineupReminders")).toBe(true);
    expect(lineupTargets(all, new Set(["d"])).map((r) => r.uid)).toEqual(["a", "c"]);
  });

  it("groups by language", () => {
    const groups = byLanguage([user("a", { language: "it" }), user("b", { language: "en" }), user("c", { language: "it" })]);
    expect([...groups.keys()]).toEqual(["it", "en"]);
    expect(groups.get("it").map((r) => r.uid)).toEqual(["a", "c"]);
  });

  it("falls back to Europe/Rome for an invalid timezone", () => {
    expect(safeTimezone("Asia/Tokyo")).toBe("Asia/Tokyo");
    for (const bad of [undefined, "", "Bad/Zone", 5, {}]) expect(safeTimezone(bad)).toBe("Europe/Rome");
  });

  it("dedupes tokens shared between users", () => {
    expect(tokensOf([user("a", { tokens: ["x", "y"] }), user("b", { tokens: ["y"] })])).toEqual(["x", "y"]);
  });
});

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;

describe.skipIf(!EMULATOR)("Firestore (emulator)", () => {
  let db;

  beforeAll(async () => {
    const { initializeApp, getApps } = await import("firebase-admin/app");
    const { getFirestore } = await import("firebase-admin/firestore");
    const app = getApps()[0] || initializeApp({ projectId: "demo-fanta" });
    db = getFirestore(app);
  });

  beforeEach(async () => {
    await fetch(`http://${EMULATOR}/emulator/v1/projects/demo-fanta/databases/(default)/documents`, { method: "DELETE" });
  });

  it("loads only users with tokens, and the submitted uids per session", async () => {
    await db.doc("users/a").set({ fcmTokens: ["ta"], timezone: "Asia/Tokyo", language: "en", notificationPrefs: { lineupReminders: false } });
    await db.doc("users/b").set({ fcmTokens: ["tb", "tb"] });
    await db.doc("users/c").set({ nickname: "no tokens" });
    await db.doc("races/r1/submissions/a").set({ mainP1: "VER" });
    await db.doc("races/r1/submissions/b").set({ sprintP1: "PIA" });

    const recipients = await loadRecipients(db);
    expect(recipients).toEqual([
      { uid: "a", timezone: "Asia/Tokyo", language: "en", prefs: { lineupReminders: false }, tokens: ["ta"] },
      { uid: "b", timezone: "Europe/Rome", language: "it", prefs: {}, tokens: ["tb"] },
    ]);

    const main = pendingRecipients(recipients, await loadSubmittedUids(db, "r1", "main"));
    const sprint = pendingRecipients(recipients, await loadSubmittedUids(db, "r1", "sprint"));
    expect(main.map((r) => r.uid)).toEqual(["b"]);
    expect(sprint.map((r) => r.uid)).toEqual(["a"]);
  });

  it("two concurrent runs send exactly once", async () => {
    let sends = 0;
    const send = async () => { sends += 1; };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => sendOnce(db, "2026_r1_quali_5min", { raceId: "r1" }, send))
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(sends).toBe(1);
    expect((await db.doc("notificationsSent/2026_r1_quali_5min").get()).data().raceId).toBe("r1");
  });

  it("a failed send releases the claim so the next run retries", async () => {
    await expect(sendOnce(db, "2026_r1_quali_1h_UTC+01:00", {}, async () => {
      throw new Error("FCM down");
    })).rejects.toThrow("FCM down");
    expect((await db.doc("notificationsSent/2026_r1_quali_1h_UTC+01:00").get()).exists).toBe(false);
    expect(await claimNotification(db, "2026_r1_quali_1h_UTC+01:00", {})).toBe(true);
  });

  it("a legacy id counts as sent and is migrated", async () => {
    await db.doc("notificationsSent/r1_quali_1h").set({ raceId: "r1" });
    expect(await claimNotification(db, "2026_r1_quali_1h", {})).toBe(false);
    expect((await db.doc("notificationsSent/r1_quali_1h").get()).exists).toBe(false);
    expect((await db.doc("notificationsSent/2026_r1_quali_1h").get()).data().migratedFrom).toBe("r1_quali_1h");
  });

  it("a legacy id from an earlier season does not block next season's notification", async () => {
    await db.doc("notificationsSent/r2_quali_1h").set({ raceId: "r2" });
    await db.doc("notificationsSent/championship_evening_UTC+01:00").set({});
    expect(await claimNotification(db, "2027_r2_quali_1h", {})).toBe(true);
    expect(await claimNotification(db, "2027_championship_evening_UTC+01:00", {})).toBe(true);
    expect((await db.doc("notificationsSent/r2_quali_1h").get()).exists).toBe(false);
    expect((await db.doc("notificationsSent/2027_r2_quali_1h").get()).exists).toBe(true);
    expect(await claimNotification(db, "2027_r2_quali_1h", {})).toBe(false);
  });
});

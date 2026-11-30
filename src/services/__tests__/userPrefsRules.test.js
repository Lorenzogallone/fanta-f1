/**
 * firestore.rules for users/{uid}.language and notificationPrefs.
 * Runs only against the emulator (FIRESTORE_EMULATOR_HOST), with the repo rules loaded.
 */
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { initializeApp } from "firebase/app";
import {
  getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc,
} from "firebase/firestore";

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = "demo-fanta";

/** Firestore client signed in as uid (unsigned emulator token) */
function clientAs(uid) {
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake" }, `rules-${uid}-${Math.random()}`);
  const db = getFirestore(app);
  const [host, port] = EMULATOR.split(":");
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { user_id: uid } });
  return db;
}

describe.skipIf(!EMULATOR)("users rules: language and notificationPrefs", () => {
  let me;
  let other;

  beforeAll(() => {
    me = clientAs("u1");
    other = clientAs("u2");
  });

  beforeEach(async () => {
    await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
    await setDoc(doc(me, "users", "u1"), { nickname: "u1", fcmTokens: [] });
  });

  it("owner can set language it/en and each notification switch", async () => {
    await updateDoc(doc(me, "users", "u1"), { language: "en" });
    await updateDoc(doc(me, "users", "u1"), { "notificationPrefs.lineupReminders": false });
    await updateDoc(doc(me, "users", "u1"), { "notificationPrefs.raceCalculated": true, "notificationPrefs.finalStandings": false });
  });

  it("profiles without the fields keep working (old clients)", async () => {
    await updateDoc(doc(me, "users", "u1"), { timezone: "Europe/London" });
  });

  it("rejects an unknown language, unknown pref keys and non-boolean values", async () => {
    await expect(updateDoc(doc(me, "users", "u1"), { language: "fr" })).rejects.toThrow();
    await expect(updateDoc(doc(me, "users", "u1"), { "notificationPrefs.spam": true })).rejects.toThrow();
    await expect(updateDoc(doc(me, "users", "u1"), { "notificationPrefs.lineupReminders": "no" })).rejects.toThrow();
    await expect(updateDoc(doc(me, "users", "u1"), { notificationPrefs: "off" })).rejects.toThrow();
  });

  it("another user cannot change them", async () => {
    await expect(updateDoc(doc(other, "users", "u1"), { language: "en" })).rejects.toThrow();
  });
});

/**
 * firestore.rules for races/{raceId}/submissions/{uid}: a player saves a
 * lineup only while the race's window is open, spends and refunds the double
 * joker through the ranking ledger, and nothing after the deadline.
 * Runs only against the emulator (FIRESTORE_EMULATOR_HOST).
 */
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { initializeApp } from "firebase/app";
import {
  getFirestore, connectFirestoreEmulator, doc, setDoc, writeBatch, Timestamp, increment, deleteField,
} from "firebase/firestore";

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = "demo-fanta";
const DAY = 86400000;

function clientAs(uid, claims = {}) {
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake" }, `subs-${uid}-${Math.random()}`);
  const db = getFirestore(app);
  const [host, port] = EMULATOR.split(":");
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { user_id: uid, ...claims } });
  return db;
}

const PICKS = { userId: "u1", user: "u1", mainP1: "A", mainP2: "B", mainP3: "C", mainJolly: "D" };

describe.skipIf(!EMULATOR)("submission rules: window, double joker ledger", () => {
  let me;
  let admin;

  beforeAll(() => {
    me = clientAs("u1");
    admin = clientAs("adm", { admin: true });
  });

  beforeEach(async () => {
    await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
    await setDoc(doc(admin, "races", "open"), { qualiUTC: Timestamp.fromMillis(Date.now() + DAY) });
    await setDoc(doc(admin, "races", "closed"), { qualiUTC: Timestamp.fromMillis(Date.now() - DAY) });
    await setDoc(doc(admin, "ranking", "u1"), { name: "u1", jolly: 1, puntiTotali: 0, pointsByRace: {} });
  });

  it("saves a lineup before the deadline, not after", async () => {
    await setDoc(doc(me, "races", "open", "submissions", "u1"), { ...PICKS, submittedAt: Timestamp.now() });
    await expect(setDoc(doc(me, "races", "closed", "submissions", "u1"), PICKS)).rejects.toThrow();
  });

  it("spends a jolly on the double joker and gets it back by removing it", async () => {
    const sub = doc(me, "races", "open", "submissions", "u1");
    const rank = doc(me, "ranking", "u1");
    await setDoc(sub, PICKS);
    const spend = writeBatch(me);
    spend.set(sub, { mainJolly2: "E" }, { merge: true });
    spend.update(rank, { jolly: increment(-1), "jolly2Races.open": true, jollyRaceId: "open" });
    await spend.commit();
    const refund = writeBatch(me);
    refund.set(sub, { mainJolly2: deleteField() }, { merge: true });
    refund.update(rank, { jolly: increment(1), "jolly2Races.open": deleteField(), jollyRaceId: "open" });
    await refund.commit();
  });

  it("no refund from a lineup that never had the double joker", async () => {
    await setDoc(doc(admin, "ranking", "u1"), { name: "u1", jolly: 0, jolly2Races: { open: true } }, { merge: true });
    const b = writeBatch(me);
    b.set(doc(me, "races", "open", "submissions", "u1"), PICKS);
    b.update(doc(me, "ranking", "u1"), { jolly: increment(1), "jolly2Races.open": deleteField(), jollyRaceId: "open" });
    await expect(b.commit()).rejects.toThrow();
  });
});

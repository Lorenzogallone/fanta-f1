/**
 * firestore.rules for the championship picks on ranking/{uid}: they are
 * writable by the owner only before the deadline (config/championship
 * deadlineOverride or deadlineAuto) and while the final standings have not
 * locked them (picksLockedSeason == config/season.currentSeason).
 * Runs only against the emulator (FIRESTORE_EMULATOR_HOST), with the repo rules loaded.
 */
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { initializeApp } from "firebase/app";
import {
  getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, Timestamp,
} from "firebase/firestore";

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = "demo-fanta";
const PICKS = {
  championshipPiloti: ["A", "B", "C"],
  championshipCostruttori: ["X", "Y", "Z"],
};
const NEW_RANKING = {
  name: "u1",
  puntiTotali: 0,
  jolly: 0,
  pointsByRace: {},
  usedLateSubmission: false,
  championshipPiloti: [],
  championshipCostruttori: [],
};
const inDays = (n) => Timestamp.fromMillis(Date.now() + n * 86400000);

/** Firestore client signed in as uid (unsigned emulator token) */
function clientAs(uid, claims = {}) {
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake" }, `picks-${uid}-${Math.random()}`);
  const db = getFirestore(app);
  const [host, port] = EMULATOR.split(":");
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { user_id: uid, ...claims } });
  return db;
}

describe.skipIf(!EMULATOR)("ranking rules: championship picks deadline and lock", () => {
  let me;
  let admin;

  beforeAll(() => {
    me = clientAs("u1");
    admin = clientAs("adm", { admin: true });
  });

  beforeEach(async () => {
    await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  });

  it("a new player can always join with empty picks, even with no config (after a season reset)", async () => {
    await setDoc(doc(me, "ranking", "u1"), NEW_RANKING);
  });

  it("a new player cannot forge jolly ledger fields", async () => {
    await expect(setDoc(doc(me, "ranking", "u1"), { ...NEW_RANKING, jolly2Races: { r1: true } })).rejects.toThrow();
  });

  it("no deadline stored = picks closed", async () => {
    await setDoc(doc(me, "ranking", "u1"), NEW_RANKING);
    await expect(updateDoc(doc(me, "ranking", "u1"), PICKS)).rejects.toThrow();
    await expect(setDoc(doc(clientAs("u2"), "ranking", "u2"), { ...NEW_RANKING, ...PICKS })).rejects.toThrow();
  });

  it("picks are open before the deadline and closed after it", async () => {
    await setDoc(doc(me, "ranking", "u1"), NEW_RANKING);
    await setDoc(doc(admin, "config", "championship"), { deadlineAuto: inDays(5) });
    await updateDoc(doc(me, "ranking", "u1"), PICKS);
    await setDoc(doc(admin, "config", "championship"), { deadlineAuto: inDays(-5) });
    await expect(updateDoc(doc(me, "ranking", "u1"), { championshipPiloti: ["C", "B", "A"] })).rejects.toThrow();
  });

  it("the admin override wins over the automatic deadline", async () => {
    await setDoc(doc(me, "ranking", "u1"), NEW_RANKING);
    await setDoc(doc(admin, "config", "championship"), { deadlineAuto: inDays(-5), deadlineOverride: inDays(5) });
    await updateDoc(doc(me, "ranking", "u1"), PICKS);
  });

  it("final standings lock the picks even before the deadline; a new season unlocks them", async () => {
    await setDoc(doc(me, "ranking", "u1"), NEW_RANKING);
    await setDoc(doc(admin, "config", "championship"), { deadlineAuto: inDays(5), picksLockedSeason: 2026 });
    await expect(updateDoc(doc(me, "ranking", "u1"), PICKS)).rejects.toThrow();
    await setDoc(doc(admin, "config", "season"), { currentSeason: 2027, status: "active" });
    await updateDoc(doc(me, "ranking", "u1"), PICKS);
  });

  it("the admin can always edit picks", async () => {
    await setDoc(doc(me, "ranking", "u1"), NEW_RANKING);
    await updateDoc(doc(admin, "ranking", "u1"), PICKS);
  });
});

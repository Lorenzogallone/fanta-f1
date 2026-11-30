/**
 * New season flow (services/seasonArchive.js) against the emulator, with the
 * repo rules loaded: archive → verify → clear → switch, each step interrupted
 * once and resumed, then what players can do in the new season.
 * Runs only with FIRESTORE_EMULATOR_HOST (npm run test:emulator).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { initializeApp } from "firebase/app";
import {
  getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, getDocs, updateDoc, collection,
  writeBatch, Timestamp,
} from "firebase/firestore";
import {
  checkPreconditions, copyAndVerify, clearAndSwitch, listArchivedSeasons, checkSeasonSetup,
} from "../seasonArchive";

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = "demo-fanta";
const DAY = 86400000;

/** Firestore client signed in as uid (unsigned emulator token) */
function clientAs(uid, claims = {}) {
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake" }, `season-${uid}-${Math.random()}`);
  const db = getFirestore(app);
  const [host, port] = EMULATOR.split(":");
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { user_id: uid, ...claims } });
  return db;
}

const PLAYERS = ["p1", "p2", "p3", "p4"];
const RACES = 6;

/** A finished 2026 season: 6 calculated races, 4 players, final standings published */
async function seedSeason(admin) {
  const b = writeBatch(admin);
  b.set(doc(admin, "config", "season"), { currentSeason: 2026, status: "finalPublished" });
  b.set(doc(admin, "config", "championship"), {
    deadlineAuto: Timestamp.fromMillis(Date.now() - 90 * DAY), picksLockedSeason: 2026,
  });
  b.set(doc(admin, "championship", "results"), { P1: "A", P2: "B", P3: "C", C1: "X", C2: "Y", C3: "Z" });
  b.set(doc(admin, "drivers", "a"), { name: "A" });
  b.set(doc(admin, "teams", "x"), { name: "X" });
  for (let i = 1; i <= RACES; i++) {
    const id = `r0${i}-gp`;
    const t = Date.now() - (RACES - i + 10) * DAY;
    b.set(doc(admin, "races", id), {
      name: `GP ${i}`, round: i, officialRound: i, pointsCalculated: true,
      raceUTC: Timestamp.fromMillis(t), qualiUTC: Timestamp.fromMillis(t - DAY),
    });
    PLAYERS.forEach((p, k) => b.set(doc(admin, "races", id, "submissions", p), {
      user: p, mainP1: "A", mainP2: "B", mainP3: "C", pointsEarned: k + i, ...(i === 2 && p === "p2" ? { mainJolly2: "D" } : {}),
    }));
  }
  PLAYERS.forEach((p, k) => {
    b.set(doc(admin, "ranking", p), {
      name: p, puntiTotali: 100 - k, jolly: 1, usedLateSubmission: k === 0, pointsByRace: { "r01-gp": k },
      championshipPiloti: ["A", "B", "C"], championshipCostruttori: ["X", "Y", "Z"], championshipPts: 30,
      ...(p === "p2" ? { jolly2Races: { "r02-gp": true }, championshipJollyAwarded: 1 } : {}),
    });
  });
  b.set(doc(admin, "rankingHistory", "s1"), { type: "race", raceId: "r06-gp" });
  b.set(doc(admin, "seasons", "2026"), {
    year: 2026, status: "published", pendingChanges: false,
    driverStandings: ["A", "B", "C"], constructorStandings: ["X", "Y", "Z"],
    prizes: { first: 100, second: 50, third: null },
    fantaRanking: PLAYERS.map((p, k) => ({ userId: p, name: p, points: 100 - k, position: k + 1 })),
  });
  await b.commit();
  // users docs are created by their owner only
  await Promise.all(PLAYERS.map((p) => setDoc(doc(clientAs(p), "users", p), { nickname: p, email: `${p}@test.it` })));
}

/** onProgress that throws after `n` committed chunks of the given step */
const stopAfter = (step, n) => {
  let seen = 0;
  return (p) => {
    if (p.step === step && p.done > 0 && ++seen >= n) throw new Error("simulated interruption");
  };
};

describe.skipIf(!EMULATOR)("new season: archive, verify, clear, switch", () => {
  let admin;
  let player;

  beforeAll(async () => {
    await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
    admin = clientAs("adm", { admin: true });
    player = clientAs("p2");
    await seedSeason(admin);
  });

  it("refuses to archive while the final standings are not published", async () => {
    await updateDoc(doc(admin, "seasons", "2026"), { pendingChanges: true });
    expect((await checkPreconditions(admin)).standingsPublished).toBe(false);
    await expect(copyAndVerify(admin)).rejects.toThrow(/not published/);
    await updateDoc(doc(admin, "seasons", "2026"), { pendingChanges: false });
  });

  it("a player cannot write the archive", async () => {
    await expect(setDoc(doc(player, "seasons", "2026", "meta", "archive"), { phase: "done" })).rejects.toThrow();
  });

  it("archive: interrupted, clear refused, then resumed and verified", async () => {
    await expect(copyAndVerify(admin, { chunk: 5, onProgress: stopAfter("copy", 2) })).rejects.toThrow("simulated");
    await expect(clearAndSwitch(admin)).rejects.toThrow(/not verified/);
    const res = await copyAndVerify(admin, { chunk: 5 });
    expect(res.ok).toBe(true);
    expect(res.written).toBeGreaterThan(0);
    expect(res.report.races.archive).toBe(RACES);
    expect(res.report.submissions.archive).toBe(RACES * PLAYERS.length);
  });

  it("after the deadline a player can't touch a lineup, nor plant one under a missing race", async () => {
    const mine = doc(player, "races", "r06-gp", "submissions", "p2");
    await expect(updateDoc(mine, { user: "renamed", submittedAt: Timestamp.now() })).rejects.toThrow();
    await expect(setDoc(doc(player, "races", "r99-gone", "submissions", "p2"), { userId: "p2", user: "x" })).rejects.toThrow();
  });

  it("clear: interrupted (players frozen meanwhile), copy locked, resume completes and switches to 2027", async () => {
    // while the clear runs, players can't write their ranking nor create one
    const frozen = [];
    const probe = async (p) => {
      if (p.step !== "clear" || frozen.length) return;
      frozen.push(await updateDoc(doc(player, "ranking", "p2"), { name: "x" }).then(() => "allowed", () => "denied"));
      frozen.push(await setDoc(doc(clientAs("p8"), "ranking", "p8"), {
        name: "p8", puntiTotali: 0, jolly: 0, usedLateSubmission: false, pointsByRace: {},
        championshipPiloti: [], championshipCostruttori: [], championshipPts: 0,
      }).then(() => "allowed", () => "denied"));
    };
    const interrupt = stopAfter("clear", 2);
    await expect(clearAndSwitch(admin, { chunk: 5, onProgress: async (p) => { await probe(p); interrupt(p); } }))
      .rejects.toThrow("simulated");
    expect(frozen).toEqual(["denied", "denied"]);
    // a failed run releases the freeze; the season is not switched yet
    expect((await getDoc(doc(admin, "config", "season"))).data()).toMatchObject({ currentSeason: 2026, switching: false });
    // copy is locked once clearing started
    await expect(copyAndVerify(admin)).rejects.toThrow(/clearing already started/);
    const res = await clearAndSwitch(admin, { chunk: 5 });
    expect(res.ok).toBe(true);
    expect(res.nextSeason).toBe(2027);
    expect((await getDoc(doc(admin, "config", "season"))).data()).toMatchObject({ currentSeason: 2027, status: "active", switching: false });
    await updateDoc(doc(player, "ranking", "p2"), { name: "p2" }); // unfrozen
  });

  it("live data is empty for 2027, the archive keeps 2026", async () => {
    expect((await getDocs(collection(admin, "races"))).size).toBe(0);
    expect((await getDocs(collection(admin, "rankingHistory"))).size).toBe(0);
    expect((await getDoc(doc(admin, "config", "championship"))).exists()).toBe(false);
    const p2 = (await getDoc(doc(admin, "ranking", "p2"))).data();
    expect(p2).toMatchObject({ name: "p2", puntiTotali: 0, jolly: 0, championshipPts: 0, pointsByRace: {} });
    expect(p2.jolly2Races).toBeUndefined();
    const archived = (await getDoc(doc(player, "seasons", "2026", "ranking", "p2"))).data();
    expect(archived).toMatchObject({ puntiTotali: 99, jolly2Races: { "r02-gp": true } });
    expect((await getDocs(collection(player, "seasons", "2026", "races"))).size).toBe(RACES);
    expect((await getDocs(collection(player, "seasons", "2026", "races", "r02-gp", "submissions"))).size).toBe(PLAYERS.length);
    expect(await listArchivedSeasons(player)).toEqual([2026]);
    expect((await getDoc(doc(player, "seasons", "2026"))).data().status).toBe("published");
  });

  it("2027: a new player can sign up, picks stay closed until a deadline exists", async () => {
    const newbie = clientAs("p9");
    const fresh = {
      name: "p9", puntiTotali: 0, jolly: 0, usedLateSubmission: false, pointsByRace: {},
      championshipPiloti: [], championshipCostruttori: [], championshipPts: 0,
    };
    await setDoc(doc(newbie, "ranking", "p9"), fresh);
    const picks = { championshipPiloti: ["A", "B", "C"], championshipCostruttori: ["X", "Y", "Z"] };
    await expect(updateDoc(doc(newbie, "ranking", "p9"), picks)).rejects.toThrow();
    // calendar sync stores deadlineAuto for the new calendar (admin client)
    await setDoc(doc(admin, "config", "championship"), { deadlineAuto: Timestamp.fromMillis(Date.now() + 60 * DAY) });
    await updateDoc(doc(newbie, "ranking", "p9"), picks);
    await updateDoc(doc(player, "ranking", "p2"), picks); // the 2026 lock no longer applies
    const setup = await checkSeasonSetup(admin);
    expect(setup).toMatchObject({ races: 0, participants: PLAYERS.length + 1 });
    expect(setup.picksDeadline).toBeGreaterThan(Date.now());
  });
});

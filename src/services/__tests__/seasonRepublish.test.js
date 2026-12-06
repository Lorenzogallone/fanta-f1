/**
 * Correcting the final standings after a wrong podium (Admin › Campionato ›
 * «Ricalcola», i.e. publishSeason run again): points and jolly move by the
 * difference only, the frozen fanta ranking follows, a re-run with the same
 * podium changes nothing, and the «final standings» push goes out once.
 * Runs only against the emulator (npm run test:emulator), with the repo rules.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { doc, setDoc, getDoc, getDocs, collection, Timestamp } from "firebase/firestore";
import { db } from "../firebase";
import { saveSeasonDraft, publishSeason } from "../seasonFinalService";

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = "demo-fanta";
const YEAR = 2026;

// The services' db, signed in as an admin on the emulator (rules enforced)
vi.mock("../firebase", async () => {
  const { initializeApp } = await import("firebase/app");
  const { getFirestore, connectFirestoreEmulator } = await import("firebase/firestore");
  const app = initializeApp({ projectId: "demo-fanta", apiKey: "fake" }, "season-republish-admin");
  const firestore = getFirestore(app);
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (host) {
    const [h, p] = host.split(":");
    connectFirestoreEmulator(firestore, h, Number(p), { mockUserToken: { user_id: "adm", admin: true } });
  }
  return { db: firestore };
});

const PRIZES = { first: 50, second: 30, third: 10 };
const player = (name, puntiTotali, piloti, costruttori) => ({
  name, puntiTotali, jolly: 0, pointsByRace: {}, usedLateSubmission: false,
  championshipPiloti: piloti, championshipCostruttori: costruttori, championshipPts: 0,
});

async function publish(drivers, constructors) {
  await saveSeasonDraft(YEAR, { drivers, constructors, prizes: PRIZES });
  await publishSeason(YEAR);
}

const read = async (uid) => (await getDoc(doc(db, "ranking", uid))).data();

/** Admin SDK on the emulator (no rules): seeds users/ and runs the Cloud Function handler */
async function adminDb() {
  const { initializeApp, getApps } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const app = getApps().find((a) => a.name === "republish-fn") || initializeApp({ projectId: PROJECT }, "republish-fn");
  return getFirestore(app);
}

describe.skipIf(!EMULATOR)("final standings: correcting a wrong podium", () => {
  beforeEach(async () => {
    await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
    await setDoc(doc(db, "config", "season"), { currentSeason: YEAR, status: "active" });
    await setDoc(doc(db, "ranking", "u1"), player("Uno", 100, ["A", "B", "C"], ["X", "Y", "Z"]));
    await setDoc(doc(db, "ranking", "u2"), player("Due", 90, ["A", "C", "B"], ["X", "Z", "Y"]));
    await setDoc(doc(db, "ranking", "u3"), player("Tre", 80, [], []));
    const sdk = await adminDb();
    await sdk.doc("users/u1").set({ nickname: "Uno" });
    await sdk.doc("users/u2").set({ nickname: "Due", language: "en" });
  });

  it("applies only the difference, follows the frozen ranking, re-runs are no-ops", async () => {
    // Wrong podium: B and C swapped
    await publish(["A", "C", "B"], ["X", "Y", "Z"]);
    // u1: drivers 12, constructors 29 → 30 (+1 jolly) = 42 · u2: drivers 30 (+1 jolly) + 12 = 42
    expect(await read("u1")).toMatchObject({ championshipPts: 42, puntiTotali: 142, jolly: 1, championshipJollyAwarded: 1 });
    expect(await read("u2")).toMatchObject({ championshipPts: 42, puntiTotali: 132, jolly: 1, championshipJollyAwarded: 1 });
    const first = (await getDoc(doc(db, "seasons", String(YEAR)))).data();

    // Corrected podium
    await publish(["A", "B", "C"], ["X", "Y", "Z"]);
    // u1: 30 + 30 (+2 jolly) = 60 · u2: 12 + 12 = 24, its jolly taken back
    expect(await read("u1")).toMatchObject({ championshipPts: 60, puntiTotali: 160, jolly: 2, championshipJollyAwarded: 2 });
    expect(await read("u2")).toMatchObject({ championshipPts: 24, puntiTotali: 114, jolly: 0, championshipJollyAwarded: 0 });
    expect(await read("u3")).toMatchObject({ championshipPts: 0, puntiTotali: 80, jolly: 0 });

    const season = (await getDoc(doc(db, "seasons", String(YEAR)))).data();
    expect(season.status).toBe("published");
    expect(season.pendingChanges).toBe(false);
    expect(season.publishedAt.isEqual(first.publishedAt)).toBe(true);
    expect(season.fantaRanking.map((r) => [r.userId, r.points, r.position])).toEqual([
      ["u1", 160, 1], ["u2", 114, 2], ["u3", 80, 3],
    ]);
    expect((await getDoc(doc(db, "championship", "results"))).data())
      .toMatchObject({ P1: "A", P2: "B", P3: "C", C1: "X", C2: "Y", C3: "Z" });
    expect((await getDoc(doc(db, "config", "season"))).data().status).toBe("finalPublished");

    // Same podium again: nothing moves
    await publish(["A", "B", "C"], ["X", "Y", "Z"]);
    expect(await read("u1")).toMatchObject({ championshipPts: 60, puntiTotali: 160, jolly: 2 });
    expect(await read("u2")).toMatchObject({ championshipPts: 24, puntiTotali: 114, jolly: 0 });
  });

  it("sends the «final standings» push once, whatever the number of publishes", async () => {
    await publish(["A", "C", "B"], ["X", "Y", "Z"]);
    await publish(["A", "B", "C"], ["X", "Y", "Z"]);

    const snaps = (await getDocs(collection(db, "rankingHistory"))).docs.map((d) => [d.id, d.data()]);
    expect(snaps.filter(([, s]) => s.type === "championship" && s.final === true)).toHaveLength(2);

    // The Cloud Function handler on the emulator (Admin SDK), FCM faked
    // Imported here: plain `npm test` skips this suite and needs no functions deps
    const { default: rankingNotifications } = await import("../../../functions/rankingNotifications.js");
    const sent = [];
    const { handler } = rankingNotifications.build({
      db: await adminDb(),
      getMessaging: () => ({
        sendEach: async (msgs) => {
          sent.push(...msgs);
          return { successCount: msgs.length, failureCount: 0, responses: msgs.map(() => ({ success: true })) };
        },
      }),
      cleanupInvalidTokens: async () => {},
      loadTokensByUser: async (usersSnap) => new Map(usersSnap.docs.map((d) => [d.id, [`tok-${d.id}`]])),
    });
    for (const [id, data] of snaps) await handler(id, data);
    // A later correction (third publish) is not notified either
    await publish(["A", "B", "C"], ["Y", "X", "Z"]);
    const later = (await getDocs(collection(db, "rankingHistory"))).docs
      .filter((d) => !snaps.some(([id]) => id === d.id));
    for (const d of later) await handler(d.id, { ...d.data(), createdAt: Timestamp.now() });

    expect(sent.map((m) => m.token).sort()).toEqual(["tok-u1", "tok-u2"]);
    expect(sent.every((m) => m.data.url === "/?recap=1")).toBe(true);
  });
});

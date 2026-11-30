/**
 * @file Race points calculator service
 * Calculates and persists points for main and sprint races with bonus logic
 */

import {
  writeBatch,
  increment,
  collection,
  getDocs,
  doc,
  getDoc,
} from "firebase/firestore";
import { db } from "../services/firebase";
import { scoreRaceSubmission, scoreMissingSubmission } from "./scoring";

/**
 * Checks if a race is the last race in the calendar
 * @param {Array} racesArr - Array of race objects
 * @param {string} raceId - Race identifier
 * @returns {boolean} True if this is the last race
 */
export function isLastRace(racesArr, raceId) {
  if (!racesArr?.length || !raceId) return false;
  const maxRound = Math.max(...racesArr.map((r) => r.round));
  return racesArr.find((r) => r.id === raceId)?.round === maxRound;
}

/** Max writes per Firestore batch (hard limit is 500) */
const MAX_BATCH_WRITES = 450;

/**
 * Commits a list of writes. Up to MAX_BATCH_WRITES they go in a single batch,
 * so the calculation is all-or-nothing: if anything fails, nothing is saved
 * and the ranking is never left half updated.
 * @param {Array<(batch: import("firebase/firestore").WriteBatch) => void>} writes
 */
export async function commitWrites(writes) {
  for (let i = 0; i < writes.length; i += MAX_BATCH_WRITES) {
    const batch = writeBatch(db);
    writes.slice(i, i + MAX_BATCH_WRITES).forEach((write) => write(batch));
    await batch.commit();
  }
}

/**
 * Calculates and persists points for a race based on official results
 * @param {string} raceId - Race identifier
 * @param {Object} official - Official results object with P1-P3, SP1-SP3, doublePoints
 * @returns {Promise<string>} Success message with number of updated submissions
 */
export async function calculatePointsForRace(raceId, official) {
  // All writes are collected here and committed together at the end
  const writes = [];

  // Step 1: Retrieve the race and merge the official results passed from the
  // frontend (saved in the same batch as the points)
  const raceRef  = doc(db, "races", raceId);
  const raceSnap = await getDoc(raceRef);
  if (!raceSnap.exists()) throw new Error("Gara non trovata");

  const raceData = raceSnap.data();
  // Results before this calculation (used for entries saved without the
  // perfectPodium flag, to know whether that jolly had been awarded)
  const previousOfficial = raceData.officialResults || null;
  if (official) {
    raceData.officialResults = { ...(raceData.officialResults || {}), ...official };
  }
  writes.push((b) => b.set(
    raceRef,
    { ...(official ? { officialResults: official } : {}), pointsCalculated: true },
    { merge: true }
  ));

  // Step 2: Validate final results
  const {
    P1, P2, P3,
    SP1 = null, SP2 = null, SP3 = null,
    doublePoints = false,
  } = raceData.officialResults ?? {};

  // Skip cancelled races
  const cancelledMain = raceData.cancelledMain || false;
  const cancelledSprint = raceData.cancelledSprint || false;

  if (cancelledMain) {
    throw new Error("⛔ Gara cancellata: il calcolo punti è disabilitato.");
  }

  if (!P1 || !P2 || !P3)
    throw new Error("Risultati ufficiali incompleti (manca il podio).");

  const sprintPresent = !!SP1 && !cancelledSprint;

  // Step 3: Iterate through all submissions
  const [subsSnap, allUsersSnap] = await Promise.all([
    getDocs(collection(db, "races", raceId, "submissions")),
    getDocs(collection(db, "ranking")),
  ]);
  const rankingById = new Map(allUsersSnap.docs.map((d) => [d.id, d]));

  for (const subDoc of subsSnap.docs) {
    const s      = subDoc.data();
    const userId = subDoc.id;

    // Main + sprint points (rules in ./scoring.js)
    const { mainPts, sprintPts, perfectPodium } = scoreRaceSubmission(
      s, { P1, P2, P3, SP1, SP2, SP3 }, { sprintPresent, doublePoints }
    );

    // Save points to submission document
    writes.push((b) => b.update(subDoc.ref, {
      pointsEarned:       mainPts,
      pointsEarnedSprint: sprintPts,
    }));

    // Update ranking with complete points map
    const rankSnap = rankingById.get(userId);
    // Participant removed from the game: keep the submission, skip the ranking
    if (!rankSnap) continue;
    const rankRef  = rankSnap.ref;
    const oldPB    = rankSnap.data().pointsByRace || {};
    const champPts = rankSnap.data().championshipPts || 0;

    // Perfect podium jolly: award it once per race. On a recalculation only the
    // difference is applied (e.g. results corrected). For entries saved before
    // this flag existed, the previous state comes from the previous results.
    const prevEntry = oldPB[raceId];
    // A perfect podium scores at least 30 - 3 (late penalty), doubled in the
    // double points race: lower previous scores (e.g. -3 for a lineup added
    // later by the admin) mean the jolly was not awarded.
    const prevMinPerfect = 27 * (previousOfficial?.doublePoints ? 2 : 1);
    const legacyPerfect = !!previousOfficial && !!s.mainP1
      && s.mainP1 === previousOfficial.P1
      && s.mainP2 === previousOfficial.P2
      && s.mainP3 === previousOfficial.P3
      && (prevEntry?.mainPts ?? 0) >= prevMinPerfect;
    const prevPerfect = prevEntry ? (prevEntry.perfectPodium ?? legacyPerfect) : false;
    const jollyDelta = (perfectPodium ? 1 : 0) - (prevPerfect ? 1 : 0);

    const newPointsByRace = {
      ...oldPB,
      [raceId]: { mainPts, sprintPts, perfectPodium },
    };

    const newTotal = Object.values(newPointsByRace).reduce(
      (sum, { mainPts: m = 0, sprintPts: sp = 0 }) => sum + m + sp,
      0
    ) + champPts; // keep championship points already awarded

    writes.push((b) => b.update(rankRef, {
      pointsByRace: newPointsByRace,
      puntiTotali:  newTotal,
      ...(jollyDelta !== 0 ? { jolly: increment(jollyDelta) } : {}),
    }));
  }

  // Step 4: Apply -3 penalty to users who didn't submit any formation
  const submittedUserIds = new Set(subsSnap.docs.map(d => d.id));

  for (const userDoc of allUsersSnap.docs) {
    const userId = userDoc.id;
    if (submittedUserIds.has(userId)) continue; // already processed

    // User didn't submit: -3 for the main race (and the sprint, if any)
    const { mainPts, sprintPts } = scoreMissingSubmission({ sprintPresent, doublePoints });

    const oldPB = userDoc.data().pointsByRace || {};
    const champPts = userDoc.data().championshipPts || 0;
    // Lineup removed after a previous calculation with a perfect podium: take
    // back that jolly
    const revokeJolly = oldPB[raceId]?.perfectPodium === true;
    const newPointsByRace = {
      ...oldPB,
      [raceId]: { mainPts, sprintPts, perfectPodium: false },
    };

    const newTotal = Object.values(newPointsByRace).reduce(
      (sum, { mainPts: m = 0, sprintPts: sp = 0 }) => sum + m + sp,
      0
    ) + champPts; // keep championship points already awarded

    writes.push((b) => b.update(userDoc.ref, {
      pointsByRace: newPointsByRace,
      puntiTotali:  newTotal,
      ...(revokeJolly ? { jolly: increment(-1) } : {}),
    }));
  }

  // Step 5: Commit all updates together (all-or-nothing)
  await commitWrites(writes);
  return `✔️ Calcolo completato: aggiornate ${subsSnap.size} submissions e ${allUsersSnap.size} ranking`;
}
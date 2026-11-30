/**
 * Ranking Snapshot Service
 * Saves historical snapshots of the leaderboard (rankingHistory)
 */

import { collection, getDocs, setDoc, doc, query, orderBy, Timestamp } from "firebase/firestore";
import { db } from "./firebase";
import { log, error } from "../utils/logger";

/**
 * Saves current ranking snapshot to history
 * @param {string} type - Snapshot type: "race" or "championship"
 * @param {string} raceId - Race ID (optional, only for type="race")
 * @param {Object} [extra] - Extra fields stored on the snapshot (e.g. { season, final })
 * @returns {Promise<string>} Snapshot ID
 */
export async function saveRankingSnapshot(type = "race", raceId = null, extra = {}) {
  try {
    const rankingQuery = query(
      collection(db, "ranking"),
      orderBy("puntiTotali", "desc")
    );
    const rankingSnap = await getDocs(rankingQuery);

    const rawDocs = rankingSnap.docs.map((d) => ({
      userId: d.id,
      name: d.data().name,
      points: d.data().puntiTotali,
      jolly: d.data().jolly ?? 0,
    }));

    let currentPos = 1;
    const snapshot = rawDocs.map((entry, index) => {
      if (index > 0 && entry.points < rawDocs[index - 1].points) {
        currentPos = index + 1;
      }
      return { ...entry, position: currentPos };
    });

    const timestamp = Date.now();
    const snapshotId = `snapshot_${timestamp}`;

    await setDoc(doc(db, "rankingHistory", snapshotId), {
      snapshot,
      createdAt: Timestamp.now(),
      type,
      raceId: raceId || null,
      ...extra,
    });

    log(`✅ Ranking snapshot saved: ${snapshotId}`);
    return snapshotId;
  } catch (err) {
    error("❌ Error saving ranking snapshot:", err);
    throw err;
  }
}

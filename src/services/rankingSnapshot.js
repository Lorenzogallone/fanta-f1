/**
 * Ranking Snapshot Service
 * Manages historical snapshots of leaderboard for tracking position changes
 */

import { collection, getDocs, setDoc, doc, query, orderBy, limit, Timestamp } from "firebase/firestore";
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

/**
 * Retrieves the most recent ranking snapshot
 * @returns {Promise<Object|null>} Snapshot object or null if none exists
 */
export async function getLastRankingSnapshot() {
  try {
    const historyQuery = query(
      collection(db, "rankingHistory"),
      orderBy("createdAt", "desc"),
      limit(1)
    );
    const historySnap = await getDocs(historyQuery);

    if (historySnap.empty) {
      return null;
    }

    const lastDoc = historySnap.docs[0];
    return {
      id: lastDoc.id,
      ...lastDoc.data(),
    };
  } catch (err) {
    error("❌ Error fetching last snapshot:", err);
    return null;
  }
}

/**
 * Calculates position change between current and previous snapshot
 * @param {string} userId - User ID
 * @param {number} currentPosition - Current position in ranking
 * @param {Array} previousSnapshot - Previous snapshot array
 * @returns {number} Positions gained (positive) or lost (negative), 0 if unchanged or no snapshot
 */
export function calculatePositionChange(userId, currentPosition, previousSnapshot) {
  if (!previousSnapshot || !Array.isArray(previousSnapshot)) {
    return 0;
  }

  const previousEntry = previousSnapshot.find(entry => entry.userId === userId);

  if (!previousEntry) {
    return 0;
  }

  return previousEntry.position - currentPosition;
}

/**
 * @file Current season for the Cloud Functions (reads config/season).
 * Missing doc → season 2026 / "active". Read errors are thrown so that the
 * caller (e.g. the F1 sync) aborts instead of syncing the wrong season.
 */

/**
 * @param {FirebaseFirestore.Firestore} db
 * @returns {Promise<{ currentSeason: number, status: string }>}
 */
async function getSeasonConfig(db) {
  const { SEASON_CONFIG_DOC, normalizeSeasonConfig } = await import("./shared/seasonConfig.mjs");
  const snap = await db.collection(SEASON_CONFIG_DOC.collection).doc(SEASON_CONFIG_DOC.id).get();
  return normalizeSeasonConfig(snap.exists ? snap.data() : null);
}

module.exports = { getSeasonConfig };

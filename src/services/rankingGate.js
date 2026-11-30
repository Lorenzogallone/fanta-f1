/**
 * @file rankingGate.js
 * @description Decides whether a snapshot of the `ranking` collection listener
 * can be published as the complete standings (no Firebase imports: unit-tested).
 *
 * Why: until the server answers, Firestore raises snapshots built from the local
 * cache. That cache holds only the documents read elsewhere in the session (the
 * signed-in user's own ranking doc, read at sign-in), so the first snapshot can
 * contain one player: published as the ranking it shows "1st of 1". The app has
 * no persistent cache, so a cold start never has the whole collection locally.
 * Once this listener has had a server snapshot, its view is the full collection
 * and later cache-only snapshots (offline) are complete too.
 */

/**
 * @param {Object} s
 * @param {boolean} s.fromCache - snapshot.metadata.fromCache
 * @param {boolean} s.synced - this listener has received a server snapshot
 *   (this one included)
 * @param {boolean} s.published - this listener has already published a ranking
 * @param {number} s.changes - snapshot.docChanges().length (metadata-only
 *   changes excluded)
 * @returns {boolean} True to publish the snapshot as the ranking
 */
export function shouldPublishRanking({ fromCache, synced, published, changes }) {
  // Cache-only before the first server answer: possibly partial, keep waiting
  // (the last complete ranking, if any, stays published)
  if (fromCache && !synced) return false;
  // Metadata only (sync state, pending write acknowledged): nothing new to show
  if (published && changes === 0) return false;
  return true;
}

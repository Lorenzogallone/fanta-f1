/**
 * @file Championship picks deadline for the Cloud Functions.
 * Keeps config/championship.deadlineAuto (the mid-season race start) up to
 * date: Firestore rules enforce the picks deadline from that field (or from
 * deadlineOverride when the admin set one).
 */

const { Timestamp, FieldValue } = require("firebase-admin/firestore");

/**
 * Computes the mid-season race start with a count + one targeted read
 * @param {FirebaseFirestore.Firestore} db
 * @returns {Promise<Date|null>}
 */
async function computeAutoDeadline(db) {
  const { midSeasonIndex } = await import("./shared/championshipDeadline.mjs");
  const total = (await db.collection("races").count().get()).data().count;
  if (total === 0) return null;
  const midSnap = await db
    .collection("races")
    .orderBy("round", "asc")
    .offset(midSeasonIndex(total))
    .limit(1)
    .get();
  if (midSnap.empty) return null;
  const raceUTC = midSnap.docs[0].data().raceUTC;
  return raceUTC ? raceUTC.toDate() : null;
}

/**
 * Recomputes deadlineAuto and stores it when it changed (not once passed)
 * @param {FirebaseFirestore.Firestore} db
 * @returns {Promise<Date|null>} The auto deadline
 */
async function refreshChampionshipDeadlineAuto(db) {
  const { CHAMPIONSHIP_CONFIG_DOC, canUpdateDeadlineAuto } = await import("./shared/championshipDeadline.mjs");
  const ref = db.collection(CHAMPIONSHIP_CONFIG_DOC.collection).doc(CHAMPIONSHIP_CONFIG_DOC.id);
  const snap = await ref.get();
  const stored = snap.exists ? snap.data().deadlineAuto : null;
  // Passed = frozen (adding races must never reopen the picks)
  if (!canUpdateDeadlineAuto(stored)) return stored.toDate();
  const auto = await computeAutoDeadline(db);
  const storedMs = stored ? stored.toMillis() : null;
  const autoMs = auto ? auto.getTime() : null;
  if (storedMs !== autoMs) {
    await ref.set({
      deadlineAuto: auto ? Timestamp.fromDate(auto) : FieldValue.delete(),
      deadlineAutoUpdatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    console.log(`Deadline campionato (auto) aggiornata: ${auto ? auto.toISOString() : "nessuna"}`);
  }
  return auto;
}

/**
 * Effective deadline (override, else stored auto, else computed)
 * @param {FirebaseFirestore.Firestore} db
 * @returns {Promise<Date|null>}
 */
async function getChampionshipDeadline(db) {
  const { CHAMPIONSHIP_CONFIG_DOC, effectiveDeadline } = await import("./shared/championshipDeadline.mjs");
  const snap = await db.collection(CHAMPIONSHIP_CONFIG_DOC.collection).doc(CHAMPIONSHIP_CONFIG_DOC.id).get();
  return effectiveDeadline(snap.exists ? snap.data() : null) || computeAutoDeadline(db);
}

module.exports = { refreshChampionshipDeadlineAuto, getChampionshipDeadline, computeAutoDeadline };

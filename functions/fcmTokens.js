/**
 * @file FCM token storage for the Cloud Functions.
 *
 * Tokens live in users/{uid}/private/fcm `{ tokens: string[] }` (readable
 * only by the owner). The legacy field users/{uid}.fcmTokens (readable by
 * every signed-in user) is still read until each device re-syncs: the client
 * moves its tokens to the private doc on the next syncFcmToken.
 */

const { FieldValue } = require("firebase-admin/firestore");

const PRIVATE_COLLECTION = "private";
const FCM_DOC_ID = "fcm";

/** @param {*} v @returns {string[]} */
const asTokens = (v) =>
  (Array.isArray(v) ? v.filter((t) => typeof t === "string" && t && t.length <= 4096) : []);

/**
 * Loads every user with at least one FCM token
 * (1 read per user + 1 per private token doc).
 * @param {FirebaseFirestore.Firestore} db
 * @returns {Promise<Array<{ uid: string, user: Object, tokens: string[],
 *   privateTokens: string[], legacyTokens: string[] }>>}
 *   user = users/{uid} data (timezone, language, ...); tokens = private ∪ legacy, deduped
 */
async function loadUserTokens(db) {
  const usersSnap = await db.collection("users").get();
  if (usersSnap.empty) return [];
  const refs = usersSnap.docs.map((d) => d.ref.collection(PRIVATE_COLLECTION).doc(FCM_DOC_ID));
  const privateSnaps = await db.getAll(...refs);
  const result = [];
  usersSnap.docs.forEach((doc, i) => {
    const user = doc.data();
    const priv = privateSnaps[i].exists ? privateSnaps[i].data() : null;
    const privateTokens = asTokens(priv?.tokens);
    const legacyTokens = asTokens(user.fcmTokens);
    const tokens = [...new Set([...privateTokens, ...legacyTokens])];
    if (tokens.length > 0) result.push({ uid: doc.id, user, tokens, privateTokens, legacyTokens });
  });
  return result;
}

/**
 * Removes invalid tokens from both the private doc and the legacy field
 * @param {FirebaseFirestore.Firestore} db
 * @param {string[]} invalidTokens
 */
async function removeInvalidTokens(db, invalidTokens) {
  if (!invalidTokens.length) return;
  const invalid = new Set(invalidTokens);
  const holders = (await loadUserTokens(db)).filter((h) => h.tokens.some((t) => invalid.has(t)));
  if (!holders.length) return;

  const remove = FieldValue.arrayRemove(...invalidTokens);
  let batch = db.batch();
  let ops = 0;
  for (const { uid, privateTokens, legacyTokens } of holders) {
    const userRef = db.collection("users").doc(uid);
    if (legacyTokens.some((t) => invalid.has(t))) {
      batch.update(userRef, { fcmTokens: remove });
      ops++;
    }
    if (privateTokens.some((t) => invalid.has(t))) {
      batch.update(userRef.collection(PRIVATE_COLLECTION).doc(FCM_DOC_ID), { tokens: remove });
      ops++;
    }
    if (ops >= 400) { await batch.commit(); batch = db.batch(); ops = 0; }
  }
  if (ops > 0) await batch.commit();
  console.log(`Token non validi rimossi da ${holders.length} utente/i`);
}

module.exports = { loadUserTokens, removeInvalidTokens, PRIVATE_COLLECTION, FCM_DOC_ID };

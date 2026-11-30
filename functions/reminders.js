/**
 * @file Lineup reminder helpers: who gets a reminder, and send-once dedupe.
 * Kept apart from index.js so they can be tested (functions/reminders.test.js)
 * and so the token storage can change without touching this logic.
 */

/** Default timezone (fallback when user has no preference) */
const DEFAULT_TIMEZONE = "Europe/Rome";

/** Dedupe collection */
const SENT_COLLECTION = "notificationsSent";

/**
 * Last season whose dedupe ids could still exist without the "YYYY_" prefix.
 * From the next season on a legacy doc never counts as "already sent".
 */
const LEGACY_CLAIM_SEASON = 2026;

/** gRPC ALREADY_EXISTS, returned by create() when the doc exists */
const ALREADY_EXISTS = 6;

/**
 * Default token source: the tokens stored on users/{uid}.
 * @param {string} _uid
 * @param {Object} data - users/{uid} data
 * @returns {Promise<string[]>}
 */
async function tokensFromUserDoc(_uid, data) {
  return Array.isArray(data.fcmTokens) ? data.fcmTokens : [];
}

/**
 * The user's timezone if valid, otherwise the default. users/{uid}.timezone is
 * written by the client: a bad value must not break the run for everyone.
 * @param {unknown} tz
 * @returns {string}
 */
function safeTimezone(tz) {
  if (typeof tz !== "string" || !tz) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/**
 * Reads every user with at least one push token.
 * @param {FirebaseFirestore.Firestore} db
 * @param {(uid: string, data: Object) => Promise<string[]>} [loadTokens]
 * @returns {Promise<Array<{ uid: string, timezone: string, language: "it"|"en",
 *   prefs: Object, tokens: string[] }>>}
 */
async function loadRecipients(db, loadTokens = tokensFromUserDoc) {
  const snapshot = await db.collection("users").get();
  const recipients = await Promise.all(snapshot.docs.map(async (doc) => {
    const data = doc.data();
    const tokens = [...new Set(await loadTokens(doc.id, data))];
    return {
      uid: doc.id,
      timezone: safeTimezone(data.timezone),
      // Missing language = Italian, missing pref = enabled
      language: data.language === "en" ? "en" : "it",
      prefs: data.notificationPrefs || {},
      tokens,
    };
  }));
  return recipients.filter((r) => r.tokens.length > 0);
}

/**
 * Uids that already have a lineup for the session. Main and sprint picks
 * live in the same races/{raceId}/submissions/{uid} doc, so a lineup counts
 * as submitted when its first pick is set.
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} raceId
 * @param {"main"|"sprint"} sessionType
 * @returns {Promise<Set<string>>}
 */
async function loadSubmittedUids(db, raceId, sessionType) {
  const snap = await db.collection("races").doc(raceId).collection("submissions").get();
  return submittedUidsFrom(snap.docs.map((d) => ({ id: d.id, data: d.data() })), sessionType);
}

/**
 * @param {Array<{ id: string, data: Object }>} submissions
 * @param {"main"|"sprint"} sessionType
 * @returns {Set<string>}
 */
function submittedUidsFrom(submissions, sessionType) {
  const field = sessionType === "sprint" ? "sprintP1" : "mainP1";
  return new Set(submissions.filter((s) => Boolean(s.data[field])).map((s) => s.id));
}

/**
 * Recipients still missing a lineup.
 * @param {Array<{ uid: string }>} recipients
 * @param {Set<string>} submittedUids
 */
function pendingRecipients(recipients, submittedUids) {
  return recipients.filter((r) => !submittedUids.has(r.uid));
}

/**
 * Whether the user wants this notification type (missing = yes).
 * @param {{ prefs?: Object }} recipient
 * @param {"lineupReminders"|"raceCalculated"|"finalStandings"} type
 */
function wants(recipient, type) {
  return recipient.prefs?.[type] !== false;
}

/**
 * Users to remind about a lineup: no lineup yet and reminders not switched off.
 * @param {Array} recipients
 * @param {Set<string>} submittedUids
 */
function lineupTargets(recipients, submittedUids) {
  return pendingRecipients(recipients, submittedUids).filter((r) => wants(r, "lineupReminders"));
}

/**
 * Recipients grouped by language.
 * @param {Array<{ language: string }>} recipients
 * @returns {Map<string, Array>}
 */
function byLanguage(recipients) {
  const groups = new Map();
  for (const r of recipients) {
    if (!groups.has(r.language)) groups.set(r.language, []);
    groups.get(r.language).push(r);
  }
  return groups;
}

/**
 * Unique tokens of a list of recipients.
 * @param {Array<{ tokens: string[] }>} recipients
 * @returns {string[]}
 */
function tokensOf(recipients) {
  return [...new Set(recipients.flatMap((r) => r.tokens))];
}

/**
 * Claims a dedupe id before sending. create() fails if the doc exists, so two
 * runs (overlapping schedules, retries) can never both send.
 * A claim stored with the legacy id (without the year prefix) counts as
 * already sent only for LEGACY_CLAIM_SEASON, the season in which the ids got
 * their prefix: race ids repeat every season (rNN-slug), so in a later season
 * a leftover legacy doc would silently suppress the new notification. There
 * it is deleted instead and the claim goes on.
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} docId - e.g. "2026_raceId_quali_1h"
 * @param {Object} metadata
 * @returns {Promise<boolean>} true if this run owns the send
 */
async function claimNotification(db, docId, metadata) {
  const col = db.collection(SENT_COLLECTION);

  const legacyId = docId.replace(/^\d{4}_/, "");
  if (legacyId !== docId) {
    const legacyDoc = await col.doc(legacyId).get();
    if (legacyDoc.exists && Number(docId.slice(0, 4)) !== LEGACY_CLAIM_SEASON) {
      // Previous season's claim for a reused race id: not this notification
      await col.doc(legacyId).delete();
      console.log(`Rimosso ${SENT_COLLECTION}/${legacyId} (stagione precedente)`);
    } else if (legacyDoc.exists) {
      // Migrate: copy to new format and delete old document
      const batch = db.batch();
      batch.set(col.doc(docId), { ...legacyDoc.data(), migratedFrom: legacyId });
      batch.delete(col.doc(legacyId));
      await batch.commit();
      console.log(`Migrato ${SENT_COLLECTION}: ${legacyId} → ${docId}`);
      return false;
    }
  }

  try {
    await col.doc(docId).create({ sentAt: new Date(), ...metadata });
    return true;
  } catch (err) {
    if (err.code === ALREADY_EXISTS) return false;
    throw err;
  }
}

/**
 * Sends at most once per docId: claim, send, and drop the claim if the send
 * throws so the next run can retry.
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} docId
 * @param {Object} metadata
 * @param {() => Promise<unknown>} send
 * @returns {Promise<boolean>} true if sent by this call
 */
async function sendOnce(db, docId, metadata, send) {
  if (!(await claimNotification(db, docId, metadata))) return false;
  try {
    await send();
  } catch (err) {
    await db.collection(SENT_COLLECTION).doc(docId).delete().catch(() => {});
    throw err;
  }
  return true;
}

module.exports = {
  DEFAULT_TIMEZONE,
  safeTimezone,
  loadRecipients,
  loadSubmittedUids,
  submittedUidsFrom,
  pendingRecipients,
  wants,
  lineupTargets,
  byLanguage,
  tokensOf,
  claimNotification,
  sendOnce,
};

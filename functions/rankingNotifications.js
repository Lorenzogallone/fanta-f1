/**
 * @file rankingNotifications.js
 * @description Push notifications sent when the admin's browser saves a
 * ranking snapshot (`rankingHistory/{id}`):
 *   - type "race": personalised "race calculated" message per user
 *     (points scored, new position, change versus the previous snapshot),
 *     click target /race/{raceId};
 *   - type "championship" with `final: true`, once `seasons/{year}` is
 *     published: "definitive standings published", click target the season
 *     recap on Home (/?recap=1).
 *
 * No double sends: before sending, a dedupe doc is created with `create()`
 * (`notificationsSent/{year}_{raceId}_calculated`,
 * `notificationsSent/{year}_championship_final`); a recalculation or a
 * re-publish finds it already there and stops.
 *
 * Respects `users/{uid}.notificationPrefs` (missing = enabled) and
 * `users/{uid}.language` ("it" | "en", missing = Italian).
 *
 * Location: the Firestore database is in the `eur3` multi-region; Firebase
 * documents `europe-west1` as the functions region for `eur3` triggers.
 *
 * Built by a factory so index.js can inject its own Firestore instance and
 * token helpers (one export line in index.js).
 */

const { onDocumentCreated } = require("firebase-functions/v2/firestore");

const DEFAULT_SEASON = 2026;
const SITE_URL = "https://fanta-f1-bfb7b.web.app";
const ICON = `${SITE_URL}/FantaF1_Logo_192.png`;

/** gRPC ALREADY_EXISTS, returned by create() when the doc exists */
const ALREADY_EXISTS = 6;

// ─── Text ────────────────────────────────────────────────────────────────────

const ordinal = (n, lang) => {
  if (lang !== "en") return `${n}°`;
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

const fmtPoints = (p) => (Number.isInteger(p) ? String(p) : String(Math.round(p * 10) / 10));

const fmtPrize = (amount, lang) =>
  new Intl.NumberFormat(lang === "en" ? "en-GB" : "it-IT", {
    style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(amount);

/**
 * "Race calculated" text for one user.
 * @param {{lang: string, raceName: string, points: number, position: number, change: number|null}} p
 * @returns {{title: string, body: string}}
 */
function buildRaceMessage({ lang, raceName, points, position, change }) {
  const en = lang === "en";
  const pts = fmtPoints(points);
  let move = "";
  if (change > 0) move = en ? ` (up ${change})` : ` (+${change})`;
  else if (change < 0) move = en ? ` (down ${-change})` : ` (−${-change})`;
  else if (change === 0) move = en ? " (unchanged)" : " (invariata)";
  const pos = ordinal(position, lang);
  return en
    ? {
        title: `${raceName}: points are in`,
        body: `You scored ${pts} ${points === 1 ? "point" : "points"}. You're now ${pos}${move}.`,
      }
    : {
        title: `${raceName}: punti calcolati`,
        body: `Hai fatto ${pts} ${points === 1 ? "punto" : "punti"}. Ora sei ${pos} in classifica${move}.`,
      };
}

/**
 * "Definitive standings published" text for one user.
 * @param {{lang: string, year: number, position: number|null, points: number|null, prize: number|null}} p
 * @returns {{title: string, body: string}}
 */
function buildFinalMessage({ lang, year, position, points, prize }) {
  const en = lang === "en";
  const title = en ? `Final standings ${year} are out` : `Classifica finale ${year} pubblicata`;
  if (!position) {
    return { title, body: en ? "See how the season ended." : "Scopri com'è finita la stagione." };
  }
  const pos = ordinal(position, lang);
  let body = en
    ? `You finished ${pos} with ${fmtPoints(points)} points.`
    : `Hai chiuso ${pos} con ${fmtPoints(points)} punti.`;
  if (prize != null) body += en ? ` Prize: ${fmtPrize(prize, lang)}.` : ` Premio: ${fmtPrize(prize, lang)}.`;
  body += en ? " Open your season recap." : " Apri il riepilogo della stagione.";
  return { title, body };
}

/**
 * True when the user has not turned this notification off (missing = on).
 * @param {Object} user - users/{uid} data
 * @param {"raceCalculated"|"finalStandings"} key
 */
const wants = (user, key) => user?.notificationPrefs?.[key] !== false;

const langOf = (user) => (user?.language === "en" ? "en" : "it");

/**
 * Competition-style positions from a snapshot (already stored on each entry).
 * @param {Array} snapshot
 * @returns {Map<string, number>}
 */
const positionsOf = (snapshot) =>
  new Map((Array.isArray(snapshot) ? snapshot : []).map((e) => [e.userId, e.position]));

// ─── Factory ─────────────────────────────────────────────────────────────────

/**
 * @param {Object} deps
 * @param {FirebaseFirestore.Firestore} deps.db
 * @param {Function} deps.getMessaging - () => Messaging
 * @param {Function} deps.cleanupInvalidTokens - (tokens: string[]) => Promise
 * @param {Function} [deps.loadTokensByUser] - (usersSnap) => Promise<Map<uid, string[]>>.
 *   Single seam for token storage: the default reads `users/{uid}.fcmTokens`.
 * @returns {{ handler: Function, onRankingSnapshotCreated: Object, buildRaceMessage, buildFinalMessage }}
 */
function build(deps) {
  const { db, getMessaging, cleanupInvalidTokens } = deps;

  const loadTokensByUser = deps.loadTokensByUser || (async (usersSnap) => {
    const map = new Map();
    usersSnap.docs.forEach((d) => {
      const tokens = d.data().fcmTokens;
      if (Array.isArray(tokens) && tokens.length) map.set(d.id, [...new Set(tokens)]);
    });
    return map;
  });

  /** Creates the dedupe doc; false if it already exists (already sent). */
  async function claim(docId, metadata) {
    try {
      await db.collection("notificationsSent").doc(docId).create({ sentAt: new Date(), ...metadata });
      return true;
    } catch (err) {
      if (err && (err.code === ALREADY_EXISTS || err.code === "already-exists")) {
        console.log(`Notifica già inviata: ${docId}, skip`);
        return false;
      }
      throw err;
    }
  }

  /**
   * Runs the work after a successful claim. If it fails before any message
   * was handed to FCM, the claim is released so a recalculation/re-publish can
   * send it; once sending has started it stays (no double sends).
   */
  async function afterClaim(docId, work) {
    const state = { sending: false };
    try {
      await work(state);
    } catch (err) {
      if (!state.sending) {
        await db.collection("notificationsSent").doc(docId).delete().catch(() => {});
        console.log(`Claim ${docId} rilasciato dopo un errore prima dell'invio`);
      }
      throw err;
    }
  }

  async function currentSeason() {
    const snap = await db.collection("config").doc("season").get();
    return Number(snap.exists ? snap.data().currentSeason : null) || DEFAULT_SEASON;
  }

  /**
   * Sends one message per token; removes tokens FCM reports as invalid.
   * @param {Array<{tokens: string[], title: string, body: string, url: string, tag: string}>} items
   */
  async function send(items) {
    const messages = [];
    for (const it of items) {
      for (const token of it.tokens) {
        messages.push({
          token,
          notification: { title: it.title, body: it.body },
          // per-user tag: a token listed under two users can't hide either message
          data: { tag: it.tag, url: it.url },
          webpush: {
            notification: { icon: ICON, badge: ICON, tag: it.tag },
            fcmOptions: { link: it.url },
          },
        });
      }
    }
    if (!messages.length) {
      console.log("Nessun token FCM, invio saltato");
      return { successCount: 0, failureCount: 0 };
    }
    // Local emulator: no real push, log what would be sent
    if (process.env.FUNCTIONS_EMULATOR === "true") {
      messages.forEach((m) => console.log(`[emulator] push ${m.token} → ${m.data.url} | ${m.notification.title} | ${m.notification.body}`));
      return { successCount: messages.length, failureCount: 0 };
    }
    const invalid = [];
    let successCount = 0;
    let failureCount = 0;
    for (let i = 0; i < messages.length; i += 500) {
      const chunk = messages.slice(i, i + 500);
      const res = await getMessaging().sendEach(chunk);
      successCount += res.successCount;
      failureCount += res.failureCount;
      res.responses.forEach((r, idx) => {
        const code = r.error && r.error.code;
        if (!r.success && (code === "messaging/invalid-registration-token"
          || code === "messaging/registration-token-not-registered")) {
          invalid.push(chunk[idx].token);
        }
      });
    }
    if (invalid.length) await cleanupInvalidTokens(invalid);
    console.log(`Invio completato: ${successCount} riusciti, ${failureCount} falliti`);
    return { successCount, failureCount };
  }

  /** Race calculated: one personalised message per user. */
  async function handleRace(snapshotId, data) {
    const raceSnap = await db.collection("races").doc(data.raceId).get();
    if (!raceSnap.exists) return;
    const race = raceSnap.data();
    const raceYear = race.raceUTC && race.raceUTC.toDate ? race.raceUTC.toDate().getFullYear() : null;
    const year = raceYear || await currentSeason();
    const docId = `${year}_${data.raceId}_calculated`;
    if (!(await claim(docId, { type: "race_calculated", raceId: data.raceId, snapshotId }))) return;
    await afterClaim(docId, (state) => sendRace(data, race, docId, state));
  }

  async function sendRace(data, race, docId, state) {
    // Previous snapshot (immediately before this one) for the position change
    let prevPositions = null;
    if (data.createdAt) {
      const prev = await db.collection("rankingHistory")
        .where("createdAt", "<", data.createdAt)
        .orderBy("createdAt", "desc")
        .limit(1)
        .get();
      // A championship snapshot closes a season: no "change" against it
      const prevData = prev.empty ? null : prev.docs[0].data();
      if (prevData && prevData.type !== "championship") prevPositions = positionsOf(prevData.snapshot);
    }

    const [rankingSnap, usersSnap] = await Promise.all([
      db.collection("ranking").get(),
      db.collection("users").get(),
    ]);
    const tokensByUser = await loadTokensByUser(usersSnap);
    const pointsByUser = new Map(rankingSnap.docs.map((d) => {
      const e = (d.data().pointsByRace || {})[data.raceId];
      return [d.id, e ? (e.mainPts || 0) + (e.sprintPts || 0) : null];
    }));
    const positions = positionsOf(data.snapshot);

    const items = [];
    for (const u of usersSnap.docs) {
      const user = u.data();
      const tokens = tokensByUser.get(u.id);
      const position = positions.get(u.id);
      const points = pointsByUser.get(u.id);
      if (!tokens || !position || points == null || !wants(user, "raceCalculated")) continue;
      const prevPos = prevPositions ? prevPositions.get(u.id) : undefined;
      const change = prevPos ? prevPos - position : null;
      const { title, body } = buildRaceMessage({
        lang: langOf(user), raceName: race.name || data.raceId, points, position, change,
      });
      items.push({ tokens, title, body, url: `/race/${data.raceId}`, tag: `${docId}_${u.id}` });
    }
    state.sending = true;
    await send(items);
  }

  /** Definitive standings published: sent once per season. */
  async function handleFinal(snapshotId, data) {
    const year = Number(data.season) || await currentSeason();
    const seasonSnap = await db.collection("seasons").doc(String(year)).get();
    // Only after a real publish (never from a draft): don't burn the dedupe key
    if (!seasonSnap.exists || seasonSnap.data().status !== "published") {
      console.log(`Stagione ${year} non pubblicata, notifica finale non inviata`);
      return;
    }
    const docId = `${year}_championship_final`;
    if (!(await claim(docId, { type: "championship_final", season: year, snapshotId }))) return;
    await afterClaim(docId, (state) => sendFinal(seasonSnap.data(), year, docId, state));
  }

  async function sendFinal(season, year, docId, state) {
    const prizes = season.prizes || {};
    const prizeFor = (pos) => ({ 1: prizes.first, 2: prizes.second, 3: prizes.third }[pos] ?? null);
    const byUser = new Map((season.fantaRanking || []).map((r) => [r.userId, r]));

    const usersSnap = await db.collection("users").get();
    const tokensByUser = await loadTokensByUser(usersSnap);
    const items = [];
    for (const u of usersSnap.docs) {
      const user = u.data();
      const tokens = tokensByUser.get(u.id);
      if (!tokens || !wants(user, "finalStandings")) continue;
      const r = byUser.get(u.id);
      const { title, body } = buildFinalMessage({
        lang: langOf(user), year,
        position: r ? r.position : null,
        points: r ? r.points : null,
        prize: r ? prizeFor(r.position) : null,
      });
      items.push({ tokens, title, body, url: "/?recap=1", tag: `${docId}_${u.id}` });
    }
    state.sending = true;
    await send(items);
  }

  /** Dispatches a newly created snapshot. */
  async function handler(snapshotId, data) {
    if (!data) return;
    if (data.type === "race" && data.raceId) return handleRace(snapshotId, data);
    if (data.type === "championship" && data.final === true) return handleFinal(snapshotId, data);
  }

  const onRankingSnapshotCreated = onDocumentCreated(
    { document: "rankingHistory/{snapshotId}", region: "europe-west1" },
    async (event) => {
      try {
        const snap = event.data;
        if (!snap) return;
        await handler(event.params.snapshotId, snap.data());
      } catch (err) {
        console.error("Errore notifica rankingHistory:", err);
      }
    }
  );

  /**
   * Polling entry point (called every minute by the scheduled function):
   * handles the ranking snapshots created in the last few minutes. Each
   * notification is claimed with create() in notificationsSent, so a snapshot
   * seen by several runs is sent once. Used instead of the Firestore trigger,
   * which needs Eventarc IAM roles the deploy service account cannot grant.
   * @param {number} [lookbackMs] - How far back to look (covers skipped runs)
   */
  async function checkRecentSnapshots(lookbackMs = 10 * 60 * 1000) {
    const since = new Date(Date.now() - lookbackMs);
    const recent = await db.collection("rankingHistory")
      .where("createdAt", ">", since)
      .orderBy("createdAt", "asc")
      .get();
    for (const doc of recent.docs) {
      try {
        await handler(doc.id, doc.data());
      } catch (err) {
        console.error(`Errore notifica rankingHistory ${doc.id}:`, err);
      }
    }
  }

  return { handler, onRankingSnapshotCreated, checkRecentSnapshots };
}

module.exports = { build, buildRaceMessage, buildFinalMessage };

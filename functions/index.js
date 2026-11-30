/**
 * @file Cloud Functions for FantaF1 Push Notifications
 * @description Scheduled functions that send qualifying reminders.
 * @version 3.0.0
 *
 * Notification schedule per session type (Main Race and Sprint treated separately):
 *   - Daytime session  (user tz >= 09:00): 1 ora prima + 5 minuti prima
 *   - Nighttime session (user tz < 09:00): sera precedente alle 21:00 (user tz) + 5 minuti prima
 *
 * Timezone-aware: notifications adapt to each user's configured timezone.
 * Fallback: users without a timezone preference default to Europe/Rome (CET).
 * Notification text is in the user's language (users/{uid}.language, default
 * Italian), professional tone, no emoji. Users who switched off
 * notificationPrefs.lineupReminders or already submitted get no reminder.
 */

const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp, FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const {
  loadRecipients, loadSubmittedUids, lineupTargets, wants, byLanguage, tokensOf, sendOnce,
} = require("./reminders");

const { getSeasonConfig } = require("./seasonConfig");
const { loadUserTokens, removeInvalidTokens } = require("./fcmTokens");
const {
  refreshChampionshipDeadlineAuto,
  getChampionshipDeadline,
} = require("./championshipDeadline");

initializeApp();
const db = getFirestore();

// ─── Configuration ───────────────────────────────────────────────────────────

/** How often the 1h check runs (every 10 minutes) */
const CHECK_INTERVAL_1H_MS = 10 * 60 * 1000;

/** How often the 5min check runs (every 1 minute) */
const CHECK_INTERVAL_5MIN_MS = 1 * 60 * 1000;

/** Default timezone (fallback when user has no preference) */
const TIMEZONE = "Europe/Rome";

/** All supported timezones (mirrors TIMEZONE_OPTIONS in useTimezone.js) */
const SUPPORTED_TIMEZONES = [
  "Europe/Rome", "Europe/London", "Europe/Paris", "Europe/Berlin",
  "Europe/Madrid", "Europe/Zurich", "Europe/Amsterdam", "Europe/Brussels",
  "Europe/Vienna", "Europe/Athens", "Europe/Lisbon",
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Sao_Paulo", "Asia/Dubai", "Asia/Tokyo", "Asia/Shanghai",
  "Asia/Singapore", "Asia/Kolkata", "Australia/Sydney", "Pacific/Auckland",
];

/**
 * URL base dell'app. Usato per costruire URL assoluti delle icone nelle notifiche:
 * i path relativi non vengono risolti correttamente da FCM su Android quando
 * l'app non è aperta in primo piano.
 */
const SITE_URL = "https://fanta-f1-bfb7b.web.app";

/** Icona principale della notifica (192px, formato corretto per Android) */
const NOTIFICATION_ICON = `${SITE_URL}/FantaF1_Logo_192.png`;

/** Badge monocromatico per la status bar di Android */
const NOTIFICATION_BADGE = `${SITE_URL}/FantaF1_Logo_192.png`;

// ─── Helper Functions ────────────────────────────────────────────────────────

/**
 * Returns the hour (0–23) for a given UTC Date in the specified timezone.
 * @param {Date} dateUTC
 * @param {string} tz  IANA timezone (e.g., "Europe/Rome")
 * @returns {number}
 */
function getHourInTz(dateUTC, tz) {
  const str = dateUTC.toLocaleString("en-US", {
    timeZone: tz,
    hour: "numeric",
    hour12: false,
  });
  return parseInt(str, 10);
}

/**
 * Returns the weekday ("Mon", "Tue", ...) in the given timezone.
 * @param {Date} dateUTC
 * @param {string} tz  IANA timezone
 * @returns {string}
 */
function getWeekdayInTz(dateUTC, tz) {
  return dateUTC.toLocaleString("en-US", { timeZone: tz, weekday: "short" });
}

/**
 * Returns true when the session falls in the "nighttime" band (local hour < 9).
 * @param {Date} dateUTC
 * @param {string} tz  IANA timezone
 * @returns {boolean}
 */
function isNightTime(dateUTC, tz) {
  return getHourInTz(dateUTC, tz) < 9;
}

/**
 * Formats a UTC Date as "HH:MM" in the given timezone.
 * @param {Date} dateUTC
 * @param {string} tz  IANA timezone
 * @returns {string}
 */
function formatTime(dateUTC, tz, lang = "it") {
  return dateUTC.toLocaleString(lang === "en" ? "en-GB" : "it-IT", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/**
 * Formats a UTC Date as "6 aprile" (day + month) in the given timezone.
 * @param {Date} dateUTC
 * @param {string} tz  IANA timezone
 * @returns {string}
 */
function formatDate(dateUTC, tz, lang = "it") {
  return dateUTC.toLocaleString(lang === "en" ? "en-GB" : "it-IT", {
    timeZone: tz,
    day: "numeric",
    month: "long",
  });
}

/**
 * Returns the timezone abbreviation (e.g., "CET", "EST", "JST") at a given moment.
 * Handles DST automatically (e.g., returns "CEST" during summer for Europe/Rome).
 * @param {Date} dateUTC
 * @param {string} tz  IANA timezone
 * @returns {string}
 */
function getTzAbbr(dateUTC, tz) {
  return dateUTC.toLocaleString("en-US", { timeZone: tz, timeZoneName: "short" })
    .split(" ").pop();
}

/**
 * Returns a UTC offset key for grouping timezones (e.g., "UTC+01:00").
 * Timezones with the same offset share the same notification text.
 * @param {Date} dateUTC
 * @param {string} tz  IANA timezone
 * @returns {string}
 */
function getUtcOffsetKey(dateUTC, tz) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    timeZoneName: "longOffset",
  }).formatToParts(dateUTC);
  const offsetPart = parts.find((p) => p.type === "timeZoneName");
  return (offsetPart ? offsetPart.value : "GMT").replace("GMT", "UTC");
}

/**
 * Returns the list of supported timezones where the current local hour equals targetHour.
 * Used to short-circuit the evening function when no timezone has hour 21.
 * @param {number} targetHour
 * @returns {string[]}
 */
function getTimezonesAtHour(targetHour) {
  const now = new Date();
  return SUPPORTED_TIMEZONES.filter((tz) => getHourInTz(now, tz) === targetHour);
}

/**
 * Returns the calendar year (CET). Used ONLY to namespace notification dedup
 * docIds; the season the F1 sync works on comes from config/season
 * (functions/seasonConfig.js).
 * @returns {number}
 */
function getCurrentSeasonYear() {
  const now = new Date();
  return parseInt(
    now.toLocaleString("en-US", { timeZone: TIMEZONE, year: "numeric" }),
    10
  );
}

/**
 * Reads only races whose session deadline falls within the given time window.
 * Much cheaper than reading all races — typically returns 0 documents and
 * costs 0 reads outside of race weekends.
 *
 * @param {"main"|"sprint"} sessionType
 * @param {Date} windowStart
 * @param {Date} windowEnd
 * @returns {Promise<Array>}
 */
async function getRacesInWindow(sessionType, windowStart, windowEnd) {
  const field = sessionType === "sprint" ? "qualiSprintUTC" : "qualiUTC";
  const startTs = Timestamp.fromDate(windowStart);
  const endTs = Timestamp.fromDate(windowEnd);
  const snapshot = await db
    .collection("races")
    .where(field, ">=", startTs)
    .where(field, "<", endTs)
    .get();
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      name: data.name,
      qualiUTC: data.qualiUTC ? data.qualiUTC.toDate() : null,
      qualiSprintUTC: data.qualiSprintUTC ? data.qualiSprintUTC.toDate() : null,
      cancelledMain: data.cancelledMain || false,
      cancelledSprint: data.cancelledSprint || false,
    };
  });
}

/**
 * Reads races for evening notification: queries both main and sprint deadlines
 * within the window and merges results (deduped by doc id).
 *
 * @param {Date} windowStart
 * @param {Date} windowEnd
 * @returns {Promise<Array>}
 */
async function getRacesInWindowBoth(windowStart, windowEnd) {
  const startTs = Timestamp.fromDate(windowStart);
  const endTs = Timestamp.fromDate(windowEnd);
  const [mainSnap, sprintSnap] = await Promise.all([
    db.collection("races")
      .where("qualiUTC", ">=", startTs)
      .where("qualiUTC", "<", endTs)
      .get(),
    db.collection("races")
      .where("qualiSprintUTC", ">=", startTs)
      .where("qualiSprintUTC", "<", endTs)
      .get(),
  ]);

  const seen = new Set();
  const races = [];
  for (const snap of [mainSnap, sprintSnap]) {
    for (const doc of snap.docs) {
      if (seen.has(doc.id)) continue;
      seen.add(doc.id);
      const data = doc.data();
      races.push({
        id: doc.id,
        name: data.name,
        qualiUTC: data.qualiUTC ? data.qualiUTC.toDate() : null,
        qualiSprintUTC: data.qualiSprintUTC ? data.qualiSprintUTC.toDate() : null,
        cancelledMain: data.cancelledMain || false,
        cancelledSprint: data.cancelledSprint || false,
      });
    }
  }
  return races;
}

/**
 * Removes invalid FCM tokens (private doc and legacy field).
 * @param {string[]} invalidTokens
 */
async function cleanupInvalidTokens(invalidTokens) {
  await removeInvalidTokens(db, invalidTokens);
}

/**
 * Tokens per user from the private doc and the legacy field (see fcmTokens.js).
 * @returns {Promise<Map<string, string[]>>}  Map<uid, tokens>
 */
async function loadTokenMap() {
  const holders = await loadUserTokens(db);
  return new Map(holders.map((h) => [h.uid, h.tokens]));
}

/**
 * Reminder recipients, with tokens read from both token stores.
 * @returns {Promise<Array>} see reminders.loadRecipients
 */
async function loadReminderRecipients() {
  const tokenMap = await loadTokenMap();
  return loadRecipients(db, async (uid) => tokenMap.get(uid) || []);
}

/**
 * Internal: sends a push notification to a specific set of tokens.
 * @param {string[]} tokens
 * @param {string} title
 * @param {string} body
 * @param {string} tag
 * @returns {Promise<{successCount: number, failureCount: number}>}
 */
async function _sendPush(tokens, title, body, tag) {
  if (tokens.length === 0) {
    console.log("Nessun token FCM, invio saltato");
    return { successCount: 0, failureCount: 0 };
  }

  console.log(`Invio "${title}" a ${tokens.length} dispositivo/i`);

  const message = {
    notification: { title, body },
    data: { tag, url: "/lineup" },
    webpush: {
      notification: {
        icon: NOTIFICATION_ICON,
        badge: NOTIFICATION_BADGE,
        vibrate: [100, 50, 200],
        tag,
      },
      fcmOptions: { link: "/lineup" },
    },
  };

  const messaging = getMessaging();
  const invalidTokens = [];
  let successCount = 0;
  let failureCount = 0;

  // FCM accepts at most 500 tokens per multicast call
  for (let i = 0; i < tokens.length; i += 500) {
    const chunk = tokens.slice(i, i + 500);
    const response = await messaging.sendEachForMulticast({ ...message, tokens: chunk });
    successCount += response.successCount;
    failureCount += response.failureCount;

    response.responses.forEach((resp, idx) => {
      if (
        !resp.success &&
        resp.error &&
        (resp.error.code === "messaging/invalid-registration-token" ||
          resp.error.code === "messaging/registration-token-not-registered")
      ) {
        invalidTokens.push(chunk[idx]);
      }
    });
  }

  await cleanupInvalidTokens(invalidTokens);

  console.log(`Invio completato: ${successCount} riusciti, ${failureCount} falliti`);
  return { successCount, failureCount };
}

/**
 * Sends a push notification to a specific set of tokens.
 */
async function sendToTokens(tokens, title, body, tag) {
  return _sendPush(tokens, title, body, tag);
}

/**
 * Sends one push per language.
 * @param {Array} recipients - see reminders.loadRecipients
 * @param {(lang: "it"|"en") => { title: string, body: string }} build
 * @param {string} tag
 */
async function sendByLanguage(recipients, build, tag) {
  for (const [lang, group] of byLanguage(recipients)) {
    const { title, body } = build(lang);
    await sendToTokens(tokensOf(group), title, body, tag);
  }
}

// ─── Notification Body Builders ───────────────────────────────────────────────

/**
 * Builds the notification title and body for a given session/interval.
 *
 * @param {"main"|"sprint"} sessionType
 * @param {"1h"|"5min"|"evening"} interval
 * @param {Date}   deadlineUTC  Qualifying deadline (UTC)
 * @param {string} raceName
 * @param {string} [tz]  IANA timezone for formatting (used by evening notifications)
 * @param {"it"|"en"} [lang]
 * @returns {{ title: string, body: string }}
 */
function buildNotification(sessionType, interval, deadlineUTC, raceName, tz = TIMEZONE, lang = "it") {
  const en = lang === "en";
  // Race names are stored in Italian ("Gran Premio di ..."): no "GP" added in English
  const sessionLabel = sessionType === "sprint" ? "Sprint" : (en ? "Race" : "Gara");

  let body;
  if (interval === "evening") {
    const time = formatTime(deadlineUTC, tz, lang);
    const date = formatDate(deadlineUTC, tz, lang);
    const abbr = getTzAbbr(deadlineUTC, tz);
    body = en
      ? `${sessionLabel} lineup — ${raceName}. Submit by ${time} on ${date} ${abbr}.`
      : `Formazione ${sessionLabel} — GP ${raceName}. Schiera entro le ${time} del ${date} ${abbr}.`;
  } else if (interval === "1h") {
    body = en
      ? `About 1 hour to the ${sessionLabel} lineup deadline — ${raceName}.`
      : `Circa 1 ora alla deadline formazione ${sessionLabel} — GP ${raceName}.`;
  } else {
    body = en
      ? `5 minutes to the ${sessionLabel} lineup deadline — ${raceName}!`
      : `5 minuti alla deadline formazione ${sessionLabel} — GP ${raceName}!`;
  }

  return { title: raceName, body };
}

// ─── Core Check Logic ─────────────────────────────────────────────────────────

/**
 * Checks all sessions of a given type for an upcoming deadline within a time window
 * and sends notifications where needed.
 *
 * When skipNight is true (1h reminder), the notification is sent only to users
 * whose timezone makes the session "daytime" (local hour >= 9). Users in
 * nighttime timezones will receive the evening notification instead.
 *
 * When skipNight is false (5min reminder), sends to all users regardless of timezone.
 *
 * Either way only users who have not submitted the session's lineup get it.
 *
 * @param {"main"|"sprint"} sessionType
 * @param {number}  minutesBefore  Minutes before deadline to trigger
 * @param {number}  windowMs       Width of the detection window (matches schedule interval)
 * @param {string}  intervalLabel  Dedup suffix: "1h" | "5min"
 * @param {boolean} skipNight      If true, per-user nighttime skip
 */
async function checkAndNotifySession(
  sessionType,
  minutesBefore,
  windowMs,
  intervalLabel,
  skipNight
) {
  const now = new Date();
  const targetTime = new Date(now.getTime() + minutesBefore * 60 * 1000);
  const targetEnd = new Date(targetTime.getTime() + windowMs);

  // Targeted query: only fetch races whose deadline is within the window.
  // Costs 0 reads when no race is imminent (the common case).
  const races = await getRacesInWindow(sessionType, targetTime, targetEnd);

  console.log(
    `[${sessionType}/${intervalLabel}] window ${targetTime.toISOString()} – ${targetEnd.toISOString()} → ${races.length} gare trovate`
  );

  for (const race of races) {
    const deadlineUTC =
      sessionType === "sprint" ? race.qualiSprintUTC : race.qualiUTC;
    const cancelled =
      sessionType === "sprint" ? race.cancelledSprint : race.cancelledMain;

    if (!deadlineUTC || cancelled) continue;

    const sessionKey = sessionType === "sprint" ? "sprintQuali" : "quali";
    const year = getCurrentSeasonYear();
    const metadata = {
      raceId: race.id, raceName: race.name,
      type: sessionType === "sprint" ? "sprintQualifying" : "qualifying",
      interval: intervalLabel,
    };

    // Only players who have not submitted this session's lineup yet
    const [recipients, submittedUids] = await Promise.all([
      loadReminderRecipients(),
      loadSubmittedUids(db, race.id, sessionType),
    ]);
    const pending = lineupTargets(recipients, submittedUids);

    if (skipNight) {
      // Per-timezone: send only to users where the session is daytime.
      // Timezones with the same UTC offset share one notification.
      const offsetGroups = new Map(); // offsetKey -> recipients[]
      for (const r of pending) {
        if (isNightTime(deadlineUTC, r.timezone)) continue; // skip nighttime users
        const offsetKey = getUtcOffsetKey(deadlineUTC, r.timezone);
        if (!offsetGroups.has(offsetKey)) offsetGroups.set(offsetKey, []);
        offsetGroups.get(offsetKey).push(r);
      }

      for (const [offsetKey, group] of offsetGroups) {
        if (tokensOf(group).length === 0) continue;
        const docId = `${year}_${race.id}_${sessionKey}_${intervalLabel}_${offsetKey}`;
        await sendOnce(db, docId, metadata, () => sendByLanguage(group,
          (lang) => buildNotification(sessionType, intervalLabel, deadlineUTC, race.name, TIMEZONE, lang),
          docId));
      }
    } else {
      // 5min: everyone still missing the lineup, no timezone logic
      if (tokensOf(pending).length === 0) continue;
      const docId = `${year}_${race.id}_${sessionKey}_${intervalLabel}`;
      await sendOnce(db, docId, metadata, () => sendByLanguage(pending,
        (lang) => buildNotification(sessionType, intervalLabel, deadlineUTC, race.name, TIMEZONE, lang),
        docId));
    }
  }
}

/**
 * Checks for sessions that are "nighttime" in the given target timezones and sends
 * evening notifications to users in those timezones.
 * Runs hourly; the caller provides which timezones currently have local hour 21.
 *
 * Only users who have not submitted the session's lineup get it.
 *
 * @param {string[]} targetTimezones  Timezones where local hour is 21
 * @param {Array} recipients  Users with push tokens (see reminders.loadRecipients)
 */
async function checkAndNotifyEvening(targetTimezones, recipients) {
  const now = new Date();
  // Window: from now up to 12 hours ahead (covers overnight sessions)
  const windowEnd = new Date(now.getTime() + 12 * 60 * 60 * 1000);

  const races = await getRacesInWindowBoth(now, windowEnd);
  const year = getCurrentSeasonYear();

  console.log(
    `[evening] window ${now.toISOString()} – ${windowEnd.toISOString()} → ${races.length} gare trovate`
  );

  // Group target timezones by UTC offset (same offset = same notification text)
  const offsetToTimezones = new Map(); // offsetKey -> tz[]
  for (const tz of targetTimezones) {
    // Use a reference date in the window for offset calculation
    const refDate = now;
    const offsetKey = getUtcOffsetKey(refDate, tz);
    if (!offsetToTimezones.has(offsetKey)) offsetToTimezones.set(offsetKey, []);
    offsetToTimezones.get(offsetKey).push(tz);
  }

  for (const race of races) {
    for (const sessionType of ["main", "sprint"]) {
      const deadlineUTC =
        sessionType === "sprint" ? race.qualiSprintUTC : race.qualiUTC;
      const cancelled =
        sessionType === "sprint" ? race.cancelledSprint : race.cancelledMain;

      if (!deadlineUTC || cancelled) continue;

      const deadlineMs = deadlineUTC.getTime();
      if (deadlineMs <= now.getTime() || deadlineMs > windowEnd.getTime()) continue;

      const sessionKey = sessionType === "sprint" ? "sprintQuali" : "quali";
      const pending = lineupTargets(
        recipients, await loadSubmittedUids(db, race.id, sessionType)
      );

      for (const [offsetKey, timezones] of offsetToTimezones) {
        // Check if the session is nighttime in this offset group
        // (use first timezone as representative — same offset = same hour)
        if (!isNightTime(deadlineUTC, timezones[0])) continue;

        // Users of all timezones in this offset group
        const group = pending.filter((r) => timezones.includes(r.timezone));
        if (tokensOf(group).length === 0) continue;

        const docId = `${year}_${race.id}_${sessionKey}_evening_${offsetKey}`;
        // Notification with timezone-local formatting, one per language
        await sendOnce(db, docId, {
          raceId: race.id, raceName: race.name,
          type: sessionType === "sprint" ? "sprintQualifying" : "qualifying",
          interval: "evening",
        }, () => sendByLanguage(group,
          (lang) => buildNotification(sessionType, "evening", deadlineUTC, race.name, timezones[0], lang),
          docId));
      }
    }
  }
}

/**
 * Scadenza del campionato: override admin, altrimenti config/championship.deadlineAuto
 * (gara di metà stagione, la stessa usata dalle regole Firestore).
 * @returns {Promise<Date|null>}
 */
async function getChampionshipDeadlineUTC() {
  try {
    return await getChampionshipDeadline(db);
  } catch (err) {
    console.error("Errore nel calcolo della scadenza campionato:", err);
    return null;
  }
}

/**
 * Controlla se la scadenza per la submission delle classifiche piloti e costruttori
 * di metà stagione cade nelle prossime 24 ore e invia una notifica serale di promemoria.
 * Viene chiamata insieme a checkAndNotifyEvening per non aggiungere nuove Cloud Function.
 * Timezone-aware: sends per-offset-group with localized time.
 *
 * @param {string[]} targetTimezones  Timezones where local hour is 21
 * @param {Array} recipients  Users with push tokens (see reminders.loadRecipients)
 */
async function checkAndNotifyChampionshipEvening(targetTimezones, recipients) {
  const now = new Date();
  const windowEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const deadlineUTC = await getChampionshipDeadlineUTC();
  if (!deadlineUTC) return;

  const deadlineMs = deadlineUTC.getTime();
  if (deadlineMs <= now.getTime() || deadlineMs > windowEnd.getTime()) return;

  const year = getCurrentSeasonYear();

  // Group target timezones by UTC offset
  const offsetToTimezones = new Map();
  for (const tz of targetTimezones) {
    const offsetKey = getUtcOffsetKey(now, tz);
    if (!offsetToTimezones.has(offsetKey)) offsetToTimezones.set(offsetKey, []);
    offsetToTimezones.get(offsetKey).push(tz);
  }

  for (const [offsetKey, timezones] of offsetToTimezones) {
    const docId = `${year}_championship_evening_${offsetKey}`;

    // Users of this offset group who want lineup reminders
    const group = recipients.filter(
      (r) => timezones.includes(r.timezone) && wants(r, "lineupReminders")
    );
    if (tokensOf(group).length === 0) continue;

    const representativeTz = timezones[0];
    const abbr = getTzAbbr(deadlineUTC, representativeTz);
    const build = (lang) => {
      const time = formatTime(deadlineUTC, representativeTz, lang);
      const date = formatDate(deadlineUTC, representativeTz, lang);
      return lang === "en"
        ? { title: "Championship Standings",
          body: `Championship lineup — pick your drivers and constructors by ${time} on ${date} ${abbr}.` }
        : { title: "Classifica Campionato",
          body: `Formazione Campionato — schiera piloti e costruttori entro le ${time} del ${date} ${abbr}.` };
    };

    await sendOnce(db, docId, {
      type: "championship",
      interval: "evening",
      deadlineUTC: deadlineUTC,
    }, () => sendByLanguage(group, build, docId));
  }
}

// ─── F1 data sync (calendar + drivers) ──────────────────────────────────────

/** Weekly slot of the F1 sync (Europe/Rome), run by the hourly evening job */
const F1_SYNC_WEEKDAY = "Mon";
const F1_SYNC_HOUR = 5;

/** Max writes per Firestore batch */
const BATCH_LIMIT = 450;

/**
 * Syncs the calendar and the drivers with Jolpica.
 * Cheap by design: when the API data hash matches the last sync it stops
 * after 1 read and 1 write. Never deletes; locked fields and races with
 * saved results are left alone (see functions/shared/calendarSync.mjs).
 * @returns {Promise<Object|null>} Summary, or null if nothing changed upstream
 */
async function runF1Sync() {
  const { fetchJolpicaSnapshot, computeF1Sync, SYNC_STATUS_DOC } =
    await import("./shared/f1Sync.mjs");

  // Season from config/season (never the calendar year: in January the
  // calendar year is already next season). Read errors abort the sync.
  const { currentSeason: season } = await getSeasonConfig(db);
  // Throws on network errors or an empty schedule: nothing is written then
  const snapshot = await fetchJolpicaSnapshot(season);

  const statusRef = db.collection(SYNC_STATUS_DOC.collection).doc(SYNC_STATUS_DOC.id);
  const status = await statusRef.get();
  if (status.exists && status.data().apiHash === snapshot.hash) {
    console.log(`Sync F1: dati API invariati (${snapshot.hash}), skip`);
    await statusRef.set({ lastCheckAt: FieldValue.serverTimestamp() }, { merge: true });
    return null;
  }

  const readAll = async (name) =>
    (await db.collection(name).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const [races, drivers, teams] = await Promise.all([
    readAll("races"), readAll("drivers"), readAll("teams"),
  ]);

  const { writes, summary } = computeF1Sync({ snapshot, races, drivers, teams });

  for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const w of writes.slice(i, i + BATCH_LIMIT)) {
      batch.set(db.collection(w.collection).doc(w.id), {
        ...w.data,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
    await batch.commit();
  }

  await statusRef.set({
    lastRunAt: FieldValue.serverTimestamp(),
    lastCheckAt: FieldValue.serverTimestamp(),
    // Without drivers the sync was partial: keep re-running until migrated
    apiHash: summary.drivers.skipped ? null : snapshot.hash,
    season,
    source: "scheduled",
    summary,
  }, { merge: true });

  console.log("Sync F1 completata:", JSON.stringify(summary));
  return summary;
}

// ─── Scheduled Cloud Functions ───────────────────────────────────────────────

/**
 * Runs every 10 minutes.
 * Sends a "1 ora prima" reminder for sessions that are DAYTIME in the user's timezone.
 * Nighttime users (local hour < 9) are skipped — they get the evening notification.
 */
exports.sendQualiReminder1h = onSchedule(
  {
    schedule: "every 10 minutes",
    timeZone: TIMEZONE,
    region: "europe-west1",
  },
  async () => {
    try {
      console.log("Controllo sessioni in scadenza tra ~1 ora (per-timezone)...");
      await checkAndNotifySession("main",   60, CHECK_INTERVAL_1H_MS, "1h", true);
      await checkAndNotifySession("sprint", 60, CHECK_INTERVAL_1H_MS, "1h", true);
    } catch (err) {
      console.error("Errore sendQualiReminder1h:", err);
    }
  }
);

/**
 * Runs every minute.
 * Sends a "5 minuti prima" reminder for ALL sessions, regardless of time of day.
 */
const rankingNotifications = require("./rankingNotifications").build({
  db, getMessaging, cleanupInvalidTokens, loadTokensByUser: loadTokenMap,
});

exports.sendQualiReminder5min = onSchedule(
  {
    schedule: "every 1 minutes",
    timeZone: TIMEZONE,
    region: "europe-west1",
  },
  async () => {
    try {
      console.log("Controllo sessioni in scadenza tra ~5 minuti...");
      await checkAndNotifySession("main",   5, CHECK_INTERVAL_5MIN_MS, "5min", false);
      await checkAndNotifySession("sprint", 5, CHECK_INTERVAL_5MIN_MS, "5min", false);
    } catch (err) {
      console.error("Errore sendQualiReminder5min:", err);
    }
    // Race calculated / final standings published (see rankingNotifications.js)
    try {
      await rankingNotifications.checkRecentSnapshots();
    } catch (err) {
      console.error("Errore notifiche classifica:", err);
    }
  }
);

/**
 * Runs every hour (was daily at 21:00 CET).
 * Short-circuits immediately if no supported timezone has local hour 21.
 * When a timezone group has hour 21, sends evening notifications to users in that
 * timezone for any nighttime session (local hour < 9) in the next ~12 hours.
 * Also sends championship deadline reminders.
 * Once a week (Monday 05:00 Europe/Rome) it also runs the F1 calendar/drivers
 * sync, so the sync needs no extra Cloud Scheduler job.
 */
exports.sendQualiReminderEvening = onSchedule(
  {
    schedule: "0 * * * *",
    timeZone: TIMEZONE,
    region: "europe-west1",
  },
  async () => {
    const now = new Date();
    if (getWeekdayInTz(now, TIMEZONE) === F1_SYNC_WEEKDAY && getHourInTz(now, TIMEZONE) === F1_SYNC_HOUR) {
      try {
        await runF1Sync();
      } catch (err) {
        console.error("Errore sync F1:", err);
      }
      // Independent of the sync outcome: keeps the rule-readable picks
      // deadline aligned with the calendar (also after manual admin edits)
      try {
        await refreshChampionshipDeadlineAuto(db);
      } catch (err) {
        console.error("Errore aggiornamento deadline campionato:", err);
      }
    }

    try {
      const targetTimezones = getTimezonesAtHour(21);
      if (targetTimezones.length === 0) {
        console.log("Nessun fuso orario alle 21:00, skip");
        return;
      }
      console.log(`Fusi orari alle 21:00: ${targetTimezones.join(", ")}`);

      // Single Firestore read of the users (reused by both functions)
      const recipients = await loadReminderRecipients();

      await checkAndNotifyEvening(targetTimezones, recipients);
      await checkAndNotifyChampionshipEvening(targetTimezones, recipients);
    } catch (err) {
      console.error("Errore sendQualiReminderEvening:", err);
    }
  }
);

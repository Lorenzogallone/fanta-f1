/**
 * @file seasonArchive.js
 * @description Start-of-season archive: copies the finished season's live
 * collections into seasons/{year}/..., verifies the copy, and only then clears
 * the live collections and switches config/season to the next year.
 *
 * Data-safety invariants (the reason this file is long):
 * - A live document is deleted only if an identical copy (same checksum) is in
 *   the archive. A ranking doc is reset only if its score fields equal the
 *   archived ones (or are already reset).
 * - Progress is persisted in seasons/{year}/meta/archive. Once the phase is
 *   "clearing", copy never runs again (it would overwrite the archived ranking
 *   with zeroed values); the archive is only verified against its manifest.
 * - Copy uses the live document ids and plain set(), so re-running it after an
 *   interruption is idempotent; it never deletes anything from the archive.
 * - Clear order: per race the submissions first, the race doc last; then
 *   rankingHistory, championship/results, config/championship; ranking after
 *   all submissions are gone (an emptied jolly2Races ledger next to an old
 *   mainJolly2 submission would allow a free jolly refund); config/season last.
 *
 * Every function takes the Firestore instance, so the flow can be exercised
 * from Node against the emulator. Reads go to the server, never to the cache.
 */

import {
  collection,
  doc,
  getDocsFromServer,
  getDocFromServer,
  writeBatch,
  deleteField,
  Timestamp,
  GeoPoint,
  DocumentReference,
  Bytes,
  serverTimestamp,
} from "firebase/firestore";

/** Season used when config/season is missing (contract with Phase 0) */
export const FALLBACK_SEASON = 2026;

/** Default chunk size (Firestore batches allow 500 writes) */
export const DEFAULT_CHUNK = 400;

/** Archived collections, in display order. "group" = verification unit */
export const GROUPS = [
  "races",
  "submissions",
  "ranking",
  "rankingHistory",
  "championship",
  "config",
  "drivers",
  "teams",
];

/** Groups removed from live after verification (ranking is reset, not deleted) */
const CLEARED_GROUPS = ["submissions", "races", "rankingHistory", "championship", "config"];

/**
 * ranking/{uid} score fields reset at the start of a season. The values are
 * the defaults of AuthContext.jsx (DEFAULT_RANKING); null = field removed.
 * name, photoURL and any other field are kept.
 */
export const RANKING_RESET = {
  puntiTotali: 0,
  jolly: 0,
  usedLateSubmission: false,
  pointsByRace: {},
  championshipPiloti: [],
  championshipCostruttori: [],
  championshipPts: 0,
  jolly2Races: null,
  championshipJollyAwarded: null,
  jollyRaceId: null,
};

/* ------------------------------------------------------------------------ */
/* Canonical JSON + checksum                                                */
/* ------------------------------------------------------------------------ */

/**
 * Converts Firestore values to plain JSON with a stable shape (sorted keys,
 * typed wrappers for Timestamp/GeoPoint/reference/bytes).
 * @param {*} value
 * @returns {*}
 */
export function toPlain(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Timestamp) return { __type: "timestamp", seconds: value.seconds, nanoseconds: value.nanoseconds };
  if (value instanceof GeoPoint) return { __type: "geopoint", latitude: value.latitude, longitude: value.longitude };
  if (value instanceof DocumentReference) return { __type: "ref", path: value.path };
  if (value instanceof Bytes) return { __type: "bytes", base64: value.toBase64() };
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value === "object") {
    const out = {};
    Object.keys(value).sort().forEach((k) => { out[k] = toPlain(value[k]); });
    return out;
  }
  return value;
}

/**
 * SHA-256 hex of a string (Web Crypto: browsers and Node >= 19)
 * @param {string} text
 * @returns {Promise<string>}
 */
async function sha256(text) {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Checksum of one document's data
 * @param {Object} data
 * @returns {Promise<string>}
 */
export function docChecksum(data) {
  return sha256(JSON.stringify(toPlain(data)));
}

/**
 * Checksum of a set of documents: hash of the sorted "relativePath:docHash" lines
 * @param {Array<{rel: string, hash: string}>} entries
 * @returns {Promise<string>}
 */
async function groupChecksum(entries) {
  const lines = entries.map((e) => `${e.rel}:${e.hash}`).sort();
  return sha256(lines.join("\n"));
}

/* ------------------------------------------------------------------------ */
/* Reading                                                                  */
/* ------------------------------------------------------------------------ */

/**
 * Reads config/season (fallback: FALLBACK_SEASON / "active")
 * @param {Firestore} db
 * @returns {Promise<{currentSeason: number, status: string}>}
 */
export async function readSeasonConfig(db) {
  try {
    const snap = await getDocFromServer(doc(db, "config", "season"));
    const d = snap.exists() ? snap.data() : {};
    return {
      currentSeason: Number.isInteger(d.currentSeason) ? d.currentSeason : FALLBACK_SEASON,
      status: d.status || "active",
    };
  } catch {
    return { currentSeason: FALLBACK_SEASON, status: "active" };
  }
}

/** Path prefix of the archive of a season */
const archiveRoot = (year) => `seasons/${year}`;

/** Ref of the archive progress marker */
const metaRef = (db, year) => doc(db, "seasons", String(year), "meta", "archive");

/**
 * Reads every archived collection under a root ("" = live, "seasons/2026/" = archive).
 * @param {Firestore} db
 * @param {string} root - "" or "seasons/{year}/"
 * @returns {Promise<Array<{group: string, rel: string, data: Object}>>} rel = path relative to the root
 */
async function readTree(db, root) {
  const col = (p) => collection(db, `${root}${p}`);
  const one = async (p) => {
    const s = await getDocFromServer(doc(db, `${root}${p}`));
    return s.exists() ? [s] : [];
  };
  const [races, ranking, history, champ, cfg, drivers, teams] = await Promise.all([
    getDocsFromServer(col("races")),
    getDocsFromServer(col("ranking")),
    getDocsFromServer(col("rankingHistory")),
    one("championship/results"),
    one("config/championship"),
    getDocsFromServer(col("drivers")),
    getDocsFromServer(col("teams")),
  ]);
  const out = [];
  const push = (group, rel, data) => out.push({ group, rel, data });
  const subsLists = await Promise.all(
    races.docs.map((r) => getDocsFromServer(col(`races/${r.id}/submissions`)))
  );
  races.docs.forEach((r, i) => {
    push("races", `races/${r.id}`, r.data());
    subsLists[i].docs.forEach((s) => push("submissions", `races/${r.id}/submissions/${s.id}`, s.data()));
  });
  ranking.docs.forEach((d) => push("ranking", `ranking/${d.id}`, d.data()));
  history.docs.forEach((d) => push("rankingHistory", `rankingHistory/${d.id}`, d.data()));
  champ.forEach((d) => push("championship", "championship/results", d.data()));
  cfg.forEach((d) => push("config", "config/championship", d.data()));
  drivers.docs.forEach((d) => push("drivers", `drivers/${d.id}`, d.data()));
  teams.docs.forEach((d) => push("teams", `teams/${d.id}`, d.data()));
  await Promise.all(out.map(async (e) => { e.hash = await docChecksum(e.data); }));
  return out;
}

/**
 * Reads the archive progress marker
 * @param {Firestore} db
 * @param {number} year
 * @returns {Promise<Object|null>}
 */
export async function readArchiveMeta(db, year) {
  const s = await getDocFromServer(metaRef(db, year));
  return s.exists() ? s.data() : null;
}

/* ------------------------------------------------------------------------ */
/* Preconditions                                                            */
/* ------------------------------------------------------------------------ */

/**
 * What the admin must see before starting: season, pending races, final
 * standings status, archive progress.
 * @param {Firestore} db
 * @returns {Promise<Object>}
 */
export async function checkPreconditions(db) {
  const { currentSeason: year } = await readSeasonConfig(db);
  const racesSnap = await getDocsFromServer(collection(db, "races"));
  const now = Date.now();
  const races = racesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const pending = races
    .filter((r) => !r.cancelledMain && !r.pointsCalculated)
    .map((r) => ({ id: r.id, name: r.name, round: r.round, future: (r.raceUTC?.toMillis?.() ?? 0) > now }))
    .sort((a, b) => (a.round ?? 0) - (b.round ?? 0));

  let seasonStatus = null; // "draft" | "published" | null (missing or unreadable)
  try {
    const s = await getDocFromServer(doc(db, "seasons", String(year)));
    seasonStatus = s.exists() ? s.data().status || null : null;
  } catch {
    seasonStatus = null;
  }
  const meta = await readArchiveMeta(db, year).catch(() => null);
  return {
    year,
    totalRaces: races.length,
    pending,
    seasonStatus,
    standingsPublished: seasonStatus === "published",
    meta,
  };
}

/* ------------------------------------------------------------------------ */
/* Helpers                                                                  */
/* ------------------------------------------------------------------------ */

/**
 * Commits writes in chunks; calls onChunk after each commit (it may throw to
 * simulate an interruption in tests).
 */
async function commitChunks(db, ops, chunk, onChunk) {
  for (let i = 0; i < ops.length; i += chunk) {
    const batch = writeBatch(db);
    ops.slice(i, i + chunk).forEach((op) => op(batch));
    await batch.commit();
    if (onChunk) await onChunk(Math.min(i + chunk, ops.length), ops.length);
  }
}

/** Score fields of a ranking doc, as stored (missing = null) */
function rankingScore(data) {
  const out = {};
  Object.keys(RANKING_RESET).forEach((k) => { out[k] = data?.[k] ?? null; });
  return out;
}

/** true when the ranking doc's score fields already hold the reset values */
export function isRankingReset(data) {
  return Object.entries(RANKING_RESET).every(([k, v]) => {
    const cur = data?.[k];
    if (v === null) return cur === undefined || cur === null;
    return JSON.stringify(toPlain(cur ?? null)) === JSON.stringify(toPlain(v));
  });
}

/** Firestore update payload that resets a ranking doc */
function rankingResetUpdate() {
  const out = {};
  Object.entries(RANKING_RESET).forEach(([k, v]) => { out[k] = v === null ? deleteField() : v; });
  return out;
}

/**
 * Compares live and archive documents group by group.
 * @param {Array} live - readTree("") output
 * @param {Array} arch - readTree(archive) output
 * @param {Object} opts
 * @param {boolean} opts.cleared - clearing already started: live ranking docs
 *   may be reset
 * @returns {Promise<Object>} { ok, groups: { [g]: {...} }, problems: [], warnings: [] }
 */
async function compare(live, arch, { cleared }) {
  const archByRel = new Map(arch.map((e) => [e.rel, e]));
  const liveByRel = new Map(live.map((e) => [e.rel, e]));
  const groups = {};
  const problems = [];
  const warnings = [];
  for (const g of GROUPS) {
    const l = live.filter((e) => e.group === g);
    const a = arch.filter((e) => e.group === g);
    let matched = 0;
    for (const e of l) {
      const copy = archByRel.get(e.rel);
      if (!copy) {
        // a player who joined after the copy has nothing to archive
        if (g === "ranking" && cleared && isRankingReset(e.data)) { matched++; continue; }
        problems.push({ group: g, rel: e.rel, issue: "missingInArchive" });
        continue;
      }
      if (copy.hash === e.hash) { matched++; continue; }
      if (g === "ranking" && cleared) {
        const sameScore = JSON.stringify(toPlain(rankingScore(e.data))) === JSON.stringify(toPlain(rankingScore(copy.data)));
        if (sameScore || isRankingReset(e.data)) { matched++; continue; }
      }
      problems.push({ group: g, rel: e.rel, issue: "different" });
    }
    // docs only in the archive (deleted live after the copy) lose nothing:
    // reported, not blocking
    a.filter((e) => !liveByRel.has(e.rel)).forEach((e) => warnings.push({ group: g, rel: e.rel, issue: "onlyInArchive" }));
    groups[g] = {
      live: l.length,
      archive: a.length,
      matched,
      liveChecksum: await groupChecksum(l),
      archiveChecksum: await groupChecksum(a),
    };
  }
  return { ok: problems.length === 0, groups, problems, warnings };
}

/** Manifest of the archive (per group count + checksum) */
async function manifestOf(arch) {
  const m = {};
  for (const g of GROUPS) {
    const a = arch.filter((e) => e.group === g);
    m[g] = { count: a.length, checksum: await groupChecksum(a) };
  }
  return m;
}

/** Compares the archive with its saved manifest */
async function checkManifest(arch, manifest) {
  const now = await manifestOf(arch);
  const problems = GROUPS
    .filter((g) => !manifest?.[g] || manifest[g].count !== now[g].count || manifest[g].checksum !== now[g].checksum)
    .map((g) => ({ group: g, issue: "archiveChanged", expected: manifest?.[g] || null, found: now[g] }));
  return { ok: problems.length === 0, problems, manifest: now };
}

/* ------------------------------------------------------------------------ */
/* JSON export                                                              */
/* ------------------------------------------------------------------------ */

/**
 * Everything that will be archived, as a JSON-serialisable object (from live,
 * or from the archive once clearing has started).
 * @param {Firestore} db
 * @param {number} year
 * @param {"live"|"archive"} source
 * @returns {Promise<Object>}
 */
export async function exportSeasonJson(db, year, source = "live") {
  const tree = await readTree(db, source === "live" ? "" : `${archiveRoot(year)}/`);
  const docs = {};
  tree.forEach((e) => { docs[e.rel] = toPlain(e.data); });
  return {
    kind: "fanta-f1-season-export",
    season: year,
    source,
    exportedAt: new Date().toISOString(),
    counts: Object.fromEntries(GROUPS.map((g) => [g, tree.filter((e) => e.group === g).length])),
    docs,
  };
}

/* ------------------------------------------------------------------------ */
/* Step 1: copy + verify                                                    */
/* ------------------------------------------------------------------------ */

/**
 * Copies the live season into seasons/{year}/... and verifies it.
 * Idempotent and resumable: only missing or different docs are written.
 * Refuses to run once clearing has started.
 * @param {Firestore} db
 * @param {Object} [opts]
 * @param {number} [opts.chunk] - writes per batch
 * @param {Function} [opts.onProgress] - ({ step, done, total }) => void (may throw)
 * @returns {Promise<Object>} { ok, year, written, report, problems }
 */
export async function copyAndVerify(db, { chunk = DEFAULT_CHUNK, onProgress } = {}) {
  const { currentSeason: year } = await readSeasonConfig(db);
  const meta = await readArchiveMeta(db, year);
  if (meta && ["clearing", "done"].includes(meta.phase)) {
    throw new Error(`Season ${year}: clearing already started, the copy can't run again`);
  }
  const root = `${archiveRoot(year)}/`;
  const mRef = metaRef(db, year);
  const base = { season: year, updatedAt: serverTimestamp() };
  const batch0 = writeBatch(db);
  batch0.set(mRef, { ...base, phase: "copying", ...(meta ? {} : { startedAt: serverTimestamp() }) }, { merge: true });
  await batch0.commit();

  onProgress?.({ step: "read", done: 0, total: 0 });
  const before = await readTree(db, root);
  const live = await readLive(db, before);
  const archByRel = new Map(before.map((e) => [e.rel, e.hash]));
  const toWrite = live.filter((e) => archByRel.get(e.rel) !== e.hash);
  const ops = toWrite.map((e) => (b) => b.set(doc(db, `${root}${e.rel}`), e.data));
  await commitChunks(db, ops, chunk, (done, total) => onProgress?.({ step: "copy", done, total }));

  onProgress?.({ step: "verify", done: 0, total: 0 });
  const arch = await readTree(db, root);
  const report = await compare(live, arch, { cleared: false });
  const manifest = await manifestOf(arch);
  const b = writeBatch(db);
  b.set(mRef, {
    ...base,
    phase: report.ok ? "verified" : "copying",
    manifest,
    lastVerify: { ok: report.ok, at: serverTimestamp(), problems: report.problems.slice(0, 50), warnings: report.warnings.slice(0, 50) },
    ...(report.ok ? { verifiedAt: serverTimestamp() } : {}),
  }, { merge: true });
  await b.commit();
  return { ok: report.ok, year, written: toWrite.length, report: report.groups, problems: report.problems, warnings: report.warnings };
}

/**
 * Live tree plus "orphan" submissions: lineups under an archived race id
 * whose race doc is gone (a partial delete). Race ids are reused across
 * seasons (rNN-slug), so an orphan would reappear under next year's race.
 */
async function readLive(db, arch) {
  const live = await readTree(db, "");
  const liveRaces = new Set(live.filter((e) => e.group === "races").map((e) => e.rel));
  const gone = arch.filter((e) => e.group === "races" && !liveRaces.has(e.rel));
  const lists = await Promise.all(gone.map((r) => getDocsFromServer(collection(db, `${r.rel}/submissions`))));
  const orphans = [];
  gone.forEach((r, i) => lists[i].docs.forEach((d) => orphans.push({ group: "submissions", rel: `${r.rel}/submissions/${d.id}`, data: d.data() })));
  await Promise.all(orphans.map(async (e) => { e.hash = await docChecksum(e.data); }));
  return [...live, ...orphans];
}

/**
 * Saves drifted live docs (changed or missing in the archive) under
 * seasons/{year}/conflicts/{rel with "/" → "__"} before they are cleared.
 * @returns {Promise<string[]>} rels saved
 */
async function saveConflicts(db, root, live, drift, chunk) {
  const byRel = new Map(live.map((e) => [e.rel, e]));
  const items = drift.map((p) => byRel.get(p.rel) && { ...byRel.get(p.rel), issue: p.issue }).filter(Boolean);
  const ops = items.map((e) => (b) => b.set(doc(db, `${root}conflicts/${e.rel.replaceAll("/", "__")}`), {
    rel: e.rel, group: e.group, issue: e.issue, data: e.data, savedAt: serverTimestamp(),
  }));
  await commitChunks(db, ops, chunk);
  return items.map((e) => e.rel);
}

/* ------------------------------------------------------------------------ */
/* Step 2: clear + switch                                                   */
/* ------------------------------------------------------------------------ */

/**
 * Clears the live season and switches config/season to year + 1.
 * Requires a verified archive; resumable. Stops (without deleting the
 * offending docs) on any mismatch.
 * @param {Firestore} db
 * @param {Object} [opts]
 * @param {number} [opts.chunk]
 * @param {Function} [opts.onProgress]
 * @returns {Promise<Object>} { ok, year, nextSeason, deleted, reset, problems }
 */
export async function clearAndSwitch(db, { chunk = DEFAULT_CHUNK, onProgress } = {}) {
  const { currentSeason: year } = await readSeasonConfig(db);
  const meta = await readArchiveMeta(db, year);
  if (!meta || !["verified", "clearing"].includes(meta.phase)) {
    throw new Error(`Season ${year}: the archive is not verified yet`);
  }
  const root = `${archiveRoot(year)}/`;
  const mRef = metaRef(db, year);

  onProgress?.({ step: "verify", done: 0, total: 0 });
  const resuming = meta.phase === "clearing";
  const arch = await readTree(db, root);
  const live = await readLive(db, arch);

  // Never clear while a lineup can still be written (deadline not passed)
  const now = Date.now();
  const open = live.filter((e) => e.group === "races" && !e.data.cancelledMain
    && [e.data.qualiUTC, e.data.qualiSprintUTC].some((ts) => ts?.toMillis && ts.toMillis() + 11 * 60000 > now));
  if (open.length) {
    return { ok: false, year, problems: open.map((e) => ({ group: "races", rel: e.rel, issue: "deadlineOpen" })) };
  }

  const man = await checkManifest(arch, meta.manifest);
  const cmp = await compare(live, arch, { cleared: true });
  // drivers/teams stay live (and the daily sync may touch them): not a blocker
  const drift = cmp.problems.filter((p) => !["drivers", "teams"].includes(p.group));
  // First attempt: any drift stops (the admin re-runs copy and verify).
  // Resume after clearing started: copy can't run any more, so drifted live
  // docs are saved as-is under seasons/{year}/conflicts and the clear goes on
  // (otherwise a player touching a lineup could block the flow forever).
  const blocking = [...man.problems, ...(resuming ? [] : drift)];
  if (blocking.length) {
    const b = writeBatch(db);
    b.set(mRef, { lastClearCheck: { ok: false, at: serverTimestamp(), problems: blocking.slice(0, 50) } }, { merge: true });
    await b.commit();
    return { ok: false, year, problems: blocking, report: cmp.groups };
  }

  // Point of no return: from here copy can't run again
  const b0 = writeBatch(db);
  b0.set(mRef, {
    phase: "clearing",
    clearingStartedAt: meta.clearingStartedAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastClearCheck: { ok: true, at: serverTimestamp(), problems: [] },
  }, { merge: true });
  await b0.commit();

  const conflicts = await saveConflicts(db, root, live, drift, chunk);

  const archHash = new Map(arch.map((e) => [e.rel, e.hash]));
  const saved = new Set(conflicts);
  const safe = (e) => archHash.get(e.rel) === e.hash || saved.has(e.rel);
  const ops = [];
  // races: submissions first, the race doc right after its submissions
  live.filter((e) => e.group === "races").forEach((race) => {
    live.filter((s) => s.group === "submissions" && s.rel.startsWith(`${race.rel}/submissions/`))
      .forEach((s) => { if (safe(s)) ops.push((b) => b.delete(doc(db, s.rel))); });
    if (safe(race)) ops.push((b) => b.delete(doc(db, race.rel)));
  });
  // submissions whose race doc is already gone (orphans)
  const liveRaces = new Set(live.filter((e) => e.group === "races").map((e) => e.rel));
  live.filter((s) => s.group === "submissions" && !liveRaces.has(s.rel.split("/submissions/")[0]) && safe(s))
    .forEach((s) => ops.push((b) => b.delete(doc(db, s.rel))));
  ["rankingHistory", "championship", "config"].forEach((g) => {
    live.filter((e) => e.group === g && safe(e)).forEach((e) => ops.push((b) => b.delete(doc(db, e.rel))));
  });
  const deleted = ops.length;
  await commitChunks(db, ops, chunk, (done, total) => onProgress?.({ step: "clear", done, total }));

  // Ranking reset only after every submission is gone (see file header)
  const left = await readLive(db, arch);
  const leftover = left.filter((e) => CLEARED_GROUPS.includes(e.group));
  if (leftover.length) {
    return { ok: false, year, problems: leftover.map((e) => ({ group: e.group, rel: e.rel, issue: "notCleared" })) };
  }
  const resetOps = left
    .filter((e) => e.group === "ranking" && !isRankingReset(e.data))
    .map((e) => (b) => b.update(doc(db, e.rel), rankingResetUpdate()));
  await commitChunks(db, resetOps, chunk, (done, total) => onProgress?.({ step: "reset", done, total }));

  // config/season last
  const next = year + 1;
  const bEnd = writeBatch(db);
  bEnd.set(mRef, { phase: "done", doneAt: serverTimestamp(), updatedAt: serverTimestamp(), nextSeason: next }, { merge: true });
  bEnd.set(doc(db, "config", "season"), { currentSeason: next, status: "active" }, { merge: true });
  await bEnd.commit();
  onProgress?.({ step: "done", done: 1, total: 1 });
  return { ok: true, year, nextSeason: next, deleted, reset: resetOps.length, conflicts: conflicts.length, problems: [] };
}

/* ------------------------------------------------------------------------ */
/* Reading the archive (past seasons view)                                  */
/* ------------------------------------------------------------------------ */

/**
 * Archived seasons: years with a "done" marker, older than the current season
 * @param {Firestore} db
 * @returns {Promise<number[]>} newest first
 */
export async function listArchivedSeasons(db) {
  const { currentSeason } = await readSeasonConfig(db);
  const years = [];
  // Seasons are few: probe the years before the current one (back to 2020)
  const probes = [];
  for (let y = currentSeason - 1; y >= 2020; y--) probes.push(y);
  const metas = await Promise.all(probes.map((y) => readArchiveMeta(db, y).catch(() => null)));
  probes.forEach((y, i) => { if (metas[i]?.phase === "done") years.push(y); });
  return years;
}

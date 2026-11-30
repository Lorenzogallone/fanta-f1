/**
 * @file NewSeason.jsx
 * @description Admin "new season" page, as simple as the final standings:
 * 1. checks (every race calculated, final standings published) — no override;
 * 2. "Archive and verify" into seasons/{year};
 * 3. one typed confirmation, then "Clear and start {year+1}";
 * 4. next steps with live status: calendar, drivers/teams, participants,
 *    championship picks deadline.
 * No download and no manual backup: the verified archive is the save
 * (nothing live is deleted without an identical archived copy). Every step
 * resumes where it stopped. All the data-safety logic lives in
 * services/seasonArchive.js.
 */

import React, { useState, useEffect, useCallback } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { Button, Form, Alert, Badge, ProgressBar } from "react-bootstrap";
import { db } from "../../services/firebase";
import { useLanguage } from "../../hooks/useLanguage";
import { error } from "../../utils/logger";
import LogoLoader from "../../components/LogoLoader";
import {
  checkPreconditions,
  checkSeasonSetup,
  copyAndVerify,
  clearAndSwitch,
  GROUPS,
} from "../../services/seasonArchive";

/**
 * Emulator only: smaller batches (`?chunk=20`) and a pause after each batch
 * (`?slow=500`, ms) so an interruption and resume can be tested on a small
 * dataset. Ignored in production.
 */
const testParam = (name) => {
  if (import.meta.env.VITE_USE_EMULATORS !== "true") return undefined;
  const n = Number(new URLSearchParams(window.location.search).get(name));
  return Number.isInteger(n) && n > 0 ? n : undefined;
};
const testChunk = () => testParam("chunk");
const testPause = () => {
  const ms = testParam("slow");
  return ms ? new Promise((r) => setTimeout(r, ms)) : null;
};

/** Step header with number and state */
function StepTitle({ n, title, state }) {
  const bg = state === "done" ? "success" : state === "active" ? "primary" : "secondary";
  return (
    <h6 className="mb-2 fw-bold d-flex align-items-center gap-2" style={{ color: "var(--text-primary)" }}>
      <Badge bg={bg} pill>{state === "done" ? "✓" : n}</Badge>
      {title}
    </h6>
  );
}
StepTitle.propTypes = { n: PropTypes.number.isRequired, title: PropTypes.string.isRequired, state: PropTypes.string.isRequired };

/** Plain "season saved" confirmation with the archived document counts */
function SavedSummary({ counts }) {
  const { t } = useLanguage();
  if (!counts) return null;
  const parts = GROUPS.filter((g) => counts[g] != null)
    .map((g) => `${counts[g]} ${t(`seasons.group_${g}`)}`);
  return (
    <Alert variant="success" className="py-2 small">
      ✓ {t("seasons.savedSummary")} {parts.join(" · ")}
    </Alert>
  );
}
SavedSummary.propTypes = { counts: PropTypes.object };

/** List of documents that blocked a step */
function Problems({ problems }) {
  const { t } = useLanguage();
  if (!problems?.length) return null;
  return (
    <Alert variant="danger" className="py-2 small">
      <strong>{t("seasons.mismatchTitle")}</strong>
      <div className="mb-1">{t("seasons.mismatchText")}</div>
      <ul className="mb-0 ps-3" style={{ maxHeight: 180, overflowY: "auto" }}>
        {problems.slice(0, 50).map((p, i) => (
          <li key={i}><code>{p.rel || p.group}</code> — {p.issue}</li>
        ))}
      </ul>
    </Alert>
  );
}
Problems.propTypes = { problems: PropTypes.array };

/** One line of a checklist: ✅/⚠️, text, optional action button */
function CheckRow({ ok, text, action, onAction }) {
  return (
    <div className="d-flex align-items-center justify-content-between gap-2 py-2 border-bottom">
      <span>{ok ? "✅" : "⚠️"} {text}</span>
      {action && (
        <Button size="sm" variant={ok ? "outline-secondary" : "primary"} className="flex-shrink-0" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}
CheckRow.propTypes = { ok: PropTypes.bool, text: PropTypes.node.isRequired, action: PropTypes.string, onAction: PropTypes.func };

/** After the switch: what the admin still has to set up, with live status */
function NextSteps({ year, onNavigate }) {
  const { t } = useLanguage();
  const [setup, setSetup] = useState(null);
  const [checking, setChecking] = useState(false);

  const refresh = useCallback(async () => {
    setChecking(true);
    try { setSetup(await checkSeasonSetup(db)); } catch (err) { error(err); } finally { setChecking(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  if (!setup) return <div className="text-center py-3"><LogoLoader /></div>;
  const deadline = setup.picksDeadline
    ? new Date(setup.picksDeadline).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : null;
  return (
    <div className="mb-4">
      <StepTitle n={4} title={t("seasons.nextStepsTitle", { year: String(year) })} state="active" />
      <div className="admin-box small">
        <p className="mb-1">{t("seasons.nextStepsText", { year: String(year) })}</p>
        <CheckRow ok={setup.races > 0}
          text={setup.races > 0 ? t("seasons.setupRaces", { n: String(setup.races) }) : t("seasons.setupNoRaces", { year: String(year) })}
          action={t("seasons.goCalendar")} onAction={() => onNavigate?.("calendar")} />
        <CheckRow ok={setup.drivers > 0 && setup.teams > 0}
          text={t("seasons.setupDrivers", { drivers: String(setup.drivers), teams: String(setup.teams) })}
          action={t("seasons.goDrivers")} onAction={() => onNavigate?.("drivers")} />
        <CheckRow ok={setup.participants > 0}
          text={<>
            {t("seasons.setupParticipants", { n: String(setup.participants) })}
            {setup.usersWithoutRanking > 0 && (
              <span className="text-muted"> · {t("seasons.setupRejoin", { n: String(setup.usersWithoutRanking) })}</span>
            )}
          </>}
          action={t("seasons.goUsers")} onAction={() => onNavigate?.("users")} />
        <CheckRow ok={!!deadline}
          text={deadline ? t("seasons.setupPicksOpen", { date: deadline }) : t("seasons.setupPicksClosed")} />
        <div className="d-flex justify-content-between align-items-center mt-2">
          <span className="text-muted">{t("seasons.jollyHint")}</span>
          <Button size="sm" variant="link" onClick={refresh} disabled={checking}>{t("seasons.recheck")}</Button>
        </div>
      </div>
    </div>
  );
}
NextSteps.propTypes = { year: PropTypes.number.isRequired, onNavigate: PropTypes.func };

export default function NewSeason({ onDataChange, onNavigate }) {
  const { t } = useLanguage();
  const [pre, setPre] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null); // "copy" | "clear"
  const [progress, setProgress] = useState(null);
  const [message, setMessage] = useState(null);
  const [copyResult, setCopyResult] = useState(null);
  const [clearResult, setClearResult] = useState(null);
  const [confirmText, setConfirmText] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setPre(await checkPreconditions(db));
    } catch (err) {
      error(err);
      setMessage({ type: "danger", text: `${t("common.error")}: ${err.message}` });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  if (loading && !pre) return <div className="text-center py-4"><LogoLoader /></div>;
  if (!pre) return message ? <Alert variant={message.type}>{message.text}</Alert> : null;

  // Season just switched (this run), or switched earlier and not started yet
  // (previous season archived, no race of this one calculated)
  const switched = clearResult?.ok
    || (!pre.meta && pre.previousMeta?.phase === "done" && !pre.anyCalculated);
  const year = pre.year;
  const next = year + 1;
  const phase = pre.meta?.phase || null;
  const clearing = phase === "clearing";
  const verified = phase === "verified" || clearing;
  const racesOk = pre.totalRaces > 0 && pre.pending.length === 0;
  const checksOk = (racesOk && pre.standingsPublished) || !!phase; // once started, the checks were passed
  // archived counts: from this run, or from the saved manifest after a reload
  const savedCounts = copyResult?.ok
    ? Object.fromEntries(Object.entries(copyResult.report).map(([g, r]) => [g, r.archive]))
    : pre.meta?.manifest ? Object.fromEntries(Object.entries(pre.meta.manifest).map(([g, m]) => [g, m.count])) : null;
  const confirmWord = `${t("seasons.confirmWord")} ${next}`;
  const onProgress = (p) => { setProgress(p); return testPause(); };

  const handleCopy = async () => {
    setBusy("copy"); setMessage(null); setProgress(null); setCopyResult(null);
    try {
      const res = await copyAndVerify(db, { onProgress, chunk: testChunk() });
      setCopyResult(res);
      setMessage(res.ok
        ? { type: "success", text: t("seasons.copyOk") }
        : { type: "danger", text: t("seasons.copyMismatch") });
    } catch (err) {
      error(err);
      setMessage({ type: "danger", text: `${t("seasons.interrupted")}: ${err.message}` });
    } finally { setBusy(null); setProgress(null); await load(); }
  };

  const handleClear = async () => {
    if (confirmText.trim().toUpperCase() !== confirmWord.toUpperCase()) return;
    setBusy("clear"); setMessage(null); setProgress(null); setClearResult(null);
    try {
      const res = await clearAndSwitch(db, { onProgress, chunk: testChunk() });
      setClearResult(res);
      if (res.ok) {
        setMessage({ type: "success", text: t("seasons.switchOk", { year: String(res.nextSeason) }) });
        onDataChange?.();
      } else {
        const open = res.problems?.some((p) => p.issue === "deadlineOpen");
        setMessage({ type: "danger", text: open ? t("seasons.deadlineOpen") : t("seasons.clearStopped") });
      }
    } catch (err) {
      error(err);
      setMessage({ type: "danger", text: `${t("seasons.interrupted")}: ${err.message}` });
    } finally { setBusy(null); setProgress(null); setConfirmText(""); await load(); }
  };

  const progressBar = progress?.total ? (
    <div className="mb-2">
      <div className="small text-muted mb-1">{t(`seasons.progress_${progress.step}`)} {progress.done}/{progress.total}</div>
      <ProgressBar now={(progress.done / progress.total) * 100} animated />
    </div>
  ) : progress ? <div className="small text-muted mb-2"><LogoLoader size="sm" className="me-2" />{t(`seasons.progress_${progress.step}`)}</div> : null;

  const alert = message && (
    <Alert variant={message.type} dismissible onClose={() => setMessage(null)} className="py-2 mb-3 small">
      {message.text}
    </Alert>
  );

  if (switched) {
    return (
      <>
        <h5 className="fw-bold mb-3" style={{ color: "var(--text-primary)" }}>
          {t("seasons.adminTitleSwitched", { year: String(year) })}
        </h5>
        {alert}
        <NextSteps year={year} onNavigate={onNavigate} />
      </>
    );
  }

  if (pre.totalRaces === 0 && !phase) {
    // Nothing live to archive and no previous archive (e.g. a fresh install)
    return <Alert variant="info" className="small">{t("seasons.nothingToArchive", { year: String(year) })}</Alert>;
  }

  return (
    <>
      <div className="mb-3">
        <h5 className="fw-bold mb-1" style={{ color: "var(--text-primary)" }}>
          {t("seasons.adminTitle", { year: String(year), next: String(next) })}
        </h5>
        <p className="small text-muted mb-0">{t("seasons.adminIntro")}</p>
      </div>

      {alert}

      {/* ── 1. Checks ── */}
      <div className="mb-4">
        <StepTitle n={1} title={t("seasons.step1")} state={checksOk ? "done" : "active"} />
        <div className="admin-box small">
          <CheckRow ok={racesOk}
            text={t("seasons.racesCalculated", { done: String(pre.totalRaces - pre.pending.length), total: String(pre.totalRaces) })}
            action={racesOk || phase ? null : t("seasons.goCalculate")} onAction={() => onNavigate?.("calculate")} />
          {pre.pending.length > 0 && !phase && (
            <ul className="mb-2 mt-2 ps-3 text-muted">
              {pre.pending.map((r) => (
                <li key={r.id}>{r.round}. {r.name}{r.future ? ` (${t("seasons.notRunYet")})` : ""}</li>
              ))}
            </ul>
          )}
          <div className="d-flex align-items-center justify-content-between gap-2 py-2">
            <span>
              {pre.standingsPublished ? "✅ " : "⚠️ "}
              {pre.standingsPublished ? t("seasons.standingsPublished")
                : pre.pendingChanges ? t("seasons.standingsPending")
                  : t("seasons.standingsMissing")}
            </span>
            {!pre.standingsPublished && !phase && (
              <Link to="/admin?tab=champ" className="btn btn-primary btn-sm flex-shrink-0">{t("seasons.goFinalStandings")}</Link>
            )}
          </div>
          {!checksOk && <div className="text-muted mt-1">{t("seasons.checksBlock")}</div>}
        </div>
      </div>

      {/* ── 2. Archive + verify ── */}
      <div className="mb-4">
        <StepTitle n={2} title={t("seasons.step2", { year: String(year) })} state={verified ? "done" : checksOk ? "active" : "pending"} />
        <div className="admin-box small">
          <p className="mb-2">{t("seasons.copyText", { year: String(year) })}</p>
          {phase === "copying" && !busy && <Alert variant="info" className="py-2 small">{t("seasons.resumeHint")}</Alert>}
          {busy === "copy" && progressBar}
          {verified && <SavedSummary counts={savedCounts} />}
          <Problems problems={copyResult && !copyResult.ok ? copyResult.problems : null} />
          {copyResult?.warnings?.length > 0 && (
            <Alert variant="info" className="py-2 small">
              {t("seasons.onlyInArchive", { n: String(copyResult.warnings.length) })}
            </Alert>
          )}
          {!clearing && !verified && (
            <Button variant="primary" className="w-100" onClick={handleCopy} disabled={!checksOk || !!busy}>
              {busy === "copy" ? <LogoLoader size="sm" /> : phase === "copying" ? t("seasons.copyResume") : t("seasons.copyStart")}
            </Button>
          )}
          {verified && !clearing && (
            <Button size="sm" variant="link" className="p-0" onClick={handleCopy} disabled={!!busy}>
              {t("seasons.copyAgain")}
            </Button>
          )}
          {clearing && <div className="text-muted">{t("seasons.copyLocked")}</div>}
        </div>
      </div>

      {/* ── 3. Clear + switch ── */}
      <div className="mb-4">
        <StepTitle n={3} title={t("seasons.step3", { next: String(next) })} state={verified ? "active" : "pending"} />
        <div className="admin-box small">
          <p className="mb-1">{t("seasons.clearText")}</p>
          <ul className="ps-3 mb-2 text-muted">
            <li>{t("seasons.clearItem1")}</li>
            <li>{t("seasons.clearItem2")}</li>
            <li>{t("seasons.clearItem3", { next: String(next) })}</li>
            <li>{t("seasons.clearItem4")}</li>
          </ul>
          {clearing && !busy && <Alert variant="warning" className="py-2 small">{t("seasons.clearResumeHint")}</Alert>}
          {busy === "clear" && progressBar}
          <Problems problems={clearResult && !clearResult.ok ? clearResult.problems : null} />
          {verified && (
            <>
              <Form.Label className="small fw-semibold" htmlFor="season-confirm">
                {t("seasons.typeToConfirm", { word: confirmWord })}
              </Form.Label>
              <Form.Control id="season-confirm" className="mb-2" value={confirmText} autoComplete="off"
                autoCapitalize="characters" placeholder={confirmWord} disabled={!!busy}
                onChange={(e) => setConfirmText(e.target.value)} />
            </>
          )}
          <Button variant="danger" className="w-100" onClick={handleClear}
            disabled={!verified || !!busy || confirmText.trim().toUpperCase() !== confirmWord.toUpperCase()}>
            {busy === "clear" ? <LogoLoader size="sm" /> : clearing ? t("seasons.clearResume") : t("seasons.clearStart", { next: String(next) })}
          </Button>
        </div>
      </div>
    </>
  );
}

NewSeason.propTypes = {
  onDataChange: PropTypes.func,
  onNavigate: PropTypes.func,
};

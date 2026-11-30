/**
 * @file NewSeason.jsx
 * @description Admin "start new season" flow: preconditions → backup →
 * copy + verify into seasons/{year} → clear live data and switch
 * config/season to the next year → next steps (calendar, drivers).
 * All the data-safety logic lives in services/seasonArchive.js.
 */

import React, { useState, useEffect, useCallback } from "react";
import PropTypes from "prop-types";
import { Button, Form, Alert, Badge, ProgressBar, Table } from "react-bootstrap";
import { db } from "../../services/firebase";
import { useLanguage } from "../../hooks/useLanguage";
import { error } from "../../utils/logger";
import LogoLoader from "../../components/LogoLoader";
import {
  checkPreconditions,
  exportSeasonJson,
  copyAndVerify,
  clearAndSwitch,
  GROUPS,
} from "../../services/seasonArchive";

/** Saves an object as a JSON file */
function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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

/** Live vs archive comparison table */
function VerifyTable({ report }) {
  const { t } = useLanguage();
  if (!report) return null;
  return (
    <Table size="sm" responsive className="small mb-2">
      <thead>
        <tr>
          <th>{t("seasons.colCollection")}</th>
          <th className="text-end">{t("seasons.colLive")}</th>
          <th className="text-end">{t("seasons.colArchive")}</th>
          <th className="text-center">{t("seasons.colChecksum")}</th>
        </tr>
      </thead>
      <tbody>
        {GROUPS.map((g) => {
          const r = report[g];
          if (!r) return null;
          const same = r.liveChecksum === r.archiveChecksum;
          return (
            <tr key={g}>
              <td>{g}</td>
              <td className="text-end">{r.live}</td>
              <td className="text-end">{r.archive}</td>
              <td className="text-center" title={r.archiveChecksum}>
                {same ? "✓" : "≠"} <code style={{ fontSize: "0.65rem" }}>{r.archiveChecksum.slice(0, 8)}</code>
              </td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
VerifyTable.propTypes = { report: PropTypes.object };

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

export default function NewSeason({ onDataChange, onNavigate }) {
  const { t } = useLanguage();
  const [pre, setPre] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null); // "export" | "copy" | "clear"
  const [progress, setProgress] = useState(null);
  const [message, setMessage] = useState(null);
  const [override, setOverride] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [scriptBackup, setScriptBackup] = useState(false);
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

  const year = clearResult?.ok ? clearResult.year : pre.year;
  const next = year + 1;
  const phase = clearResult?.ok ? "done" : pre.meta?.phase || null;
  const clearing = phase === "clearing";
  const verified = phase === "verified" || clearing;
  const preOk = pre.pending.length === 0 && pre.standingsPublished;
  const step1Done = preOk || override || verified || phase === "done";
  const step2Done = downloaded && scriptBackup;
  const confirmWord = `${t("seasons.confirmWord")} ${next}`;
  const onProgress = (p) => setProgress(p);

  const handleExport = async () => {
    setBusy("export"); setMessage(null);
    try {
      // Once clearing has started the live data is partial: export the archive
      const data = await exportSeasonJson(db, year, clearing ? "archive" : "live");
      downloadJson(data, `fanta-f1-season-${year}-${data.source}-${Date.now()}.json`);
      setDownloaded(true);
    } catch (err) {
      error(err);
      setMessage({ type: "danger", text: `${t("common.error")}: ${err.message}` });
    } finally { setBusy(null); }
  };

  const handleCopy = async () => {
    setBusy("copy"); setMessage(null); setProgress(null);
    try {
      const res = await copyAndVerify(db, { onProgress });
      setCopyResult(res);
      setMessage(res.ok
        ? { type: "success", text: t("seasons.copyOk", { written: String(res.written) }) }
        : { type: "danger", text: t("seasons.copyMismatch") });
    } catch (err) {
      error(err);
      setMessage({ type: "danger", text: `${t("seasons.interrupted")}: ${err.message}` });
    } finally { setBusy(null); setProgress(null); await load(); }
  };

  const handleClear = async () => {
    if (confirmText !== confirmWord) return;
    setBusy("clear"); setMessage(null); setProgress(null);
    try {
      const res = await clearAndSwitch(db, { onProgress });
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

  return (
    <>
      <div className="mb-3">
        <h5 className="fw-bold mb-1" style={{ color: "var(--text-primary)" }}>
          {t("seasons.adminTitle", { year: String(year), next: String(next) })}
        </h5>
        <p className="small text-muted mb-0">{t("seasons.adminIntro")}</p>
      </div>

      {message && (
        <Alert variant={message.type} dismissible onClose={() => setMessage(null)} className="py-2 mb-3 small">
          {message.text}
        </Alert>
      )}

      {phase === "done" ? (
        /* ── 5. Next steps ── */
        <div className="mb-4">
          <StepTitle n={5} title={t("seasons.nextStepsTitle")} state="active" />
          <div className="admin-box">
            <p className="small mb-2">{t("seasons.nextStepsText", { year: String(next) })}</p>
            <div className="d-flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => onNavigate?.("calendar")}>{t("seasons.goCalendar")}</Button>
              <Button size="sm" variant="outline-primary" onClick={() => onNavigate?.("drivers")}>{t("seasons.goDrivers")}</Button>
              <Button size="sm" variant="outline-secondary" onClick={() => onNavigate?.("users")}>{t("seasons.goUsers")}</Button>
            </div>
            <p className="small text-muted mt-2 mb-0">{t("seasons.jollyHint")}</p>
          </div>
        </div>
      ) : pre.totalRaces === 0 && !phase ? (
        /* Nothing live to archive (e.g. right after a switch) */
        <Alert variant="info" className="small">{t("seasons.nothingToArchive", { year: String(year) })}</Alert>
      ) : (
        <>
          {/* ── 1. Preconditions ── */}
          <div className="mb-4">
            <StepTitle n={1} title={t("seasons.step1")} state={step1Done ? "done" : "active"} />
            <div className="admin-box small">
              <div className="mb-1">
                {pre.pending.length === 0 ? "✅ " : "⚠️ "}
                {t("seasons.racesCalculated", { done: String(pre.totalRaces - pre.pending.length), total: String(pre.totalRaces) })}
              </div>
              {pre.pending.length > 0 && (
                <ul className="mb-2 ps-3 text-muted">
                  {pre.pending.map((r) => (
                    <li key={r.id}>{r.round}. {r.name}{r.future ? ` (${t("seasons.notRunYet")})` : ""}</li>
                  ))}
                </ul>
              )}
              <div className="mb-2">
                {pre.standingsPublished ? "✅ " : "⚠️ "}
                {pre.standingsPublished ? t("seasons.standingsPublished") : t("seasons.standingsMissing", { status: pre.seasonStatus || "—" })}
              </div>
              {!preOk && !verified && (
                <>
                  <Alert variant="warning" className="py-2 small mb-2">{t("seasons.overrideWarning")}</Alert>
                  <Form.Check
                    id="season-override"
                    type="checkbox"
                    label={t("seasons.overrideLabel")}
                    checked={override}
                    onChange={(e) => setOverride(e.target.checked)}
                  />
                </>
              )}
            </div>
          </div>

          {/* ── 2. Backup ── */}
          <div className="mb-4">
            <StepTitle n={2} title={t("seasons.step2")} state={step2Done ? "done" : step1Done ? "active" : "pending"} />
            <div className="admin-box small">
              <p className="mb-2">{t("seasons.backupText")}</p>
              <pre className="admin-inset mb-2" style={{ whiteSpace: "pre-wrap" }}>node scripts/backup.js</pre>
              <Form.Check
                id="season-script-backup"
                type="checkbox"
                className="mb-2"
                label={t("seasons.scriptBackupDone")}
                checked={scriptBackup}
                disabled={!step1Done}
                onChange={(e) => setScriptBackup(e.target.checked)}
              />
              <Button size="sm" variant={downloaded ? "outline-success" : "primary"} className="w-100"
                onClick={handleExport} disabled={!step1Done || !!busy}>
                {busy === "export" ? <LogoLoader size="sm" /> : downloaded ? `✓ ${t("seasons.downloadAgain")}` : t("seasons.downloadJson")}
              </Button>
            </div>
          </div>

          {/* ── 3. Copy + verify ── */}
          <div className="mb-4">
            <StepTitle n={3} title={t("seasons.step3", { year: String(year) })} state={verified ? "done" : step2Done ? "active" : "pending"} />
            <div className="admin-box small">
              <p className="mb-2">{t("seasons.copyText", { year: String(year) })}</p>
              {phase === "copying" && !busy && <Alert variant="info" className="py-2 small">{t("seasons.resumeHint")}</Alert>}
              {busy === "copy" && progressBar}
              <VerifyTable report={copyResult?.report} />
              <Problems problems={copyResult && !copyResult.ok ? copyResult.problems : null} />
              {copyResult?.warnings?.length > 0 && (
                <Alert variant="info" className="py-2 small">
                  {t("seasons.onlyInArchive", { n: String(copyResult.warnings.length) })}
                </Alert>
              )}
              {!clearing && (
                <Button size="sm" variant="primary" className="w-100" onClick={handleCopy} disabled={!step2Done || !!busy}>
                  {busy === "copy" ? <LogoLoader size="sm" /> : phase ? t("seasons.copyAgain") : t("seasons.copyStart")}
                </Button>
              )}
              {clearing && <div className="text-muted">{t("seasons.copyLocked")}</div>}
            </div>
          </div>

          {/* ── 4. Clear + switch ── */}
          <div className="mb-4">
            <StepTitle n={4} title={t("seasons.step4", { next: String(next) })} state={verified && step2Done ? "active" : "pending"} />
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
              <Form.Label className="small fw-semibold" htmlFor="season-confirm">
                {t("seasons.typeToConfirm", { word: confirmWord })}
              </Form.Label>
              <Form.Control id="season-confirm" size="sm" className="mb-2" value={confirmText} autoComplete="off"
                placeholder={confirmWord} disabled={!verified || !step2Done || !!busy}
                onChange={(e) => setConfirmText(e.target.value)} />
              <Button size="sm" variant="danger" className="w-100" onClick={handleClear}
                disabled={!verified || !step2Done || !!busy || confirmText !== confirmWord}>
                {busy === "clear" ? <LogoLoader size="sm" /> : clearing ? t("seasons.clearResume") : t("seasons.clearStart", { next: String(next) })}
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

NewSeason.propTypes = {
  onDataChange: PropTypes.func,
  onNavigate: PropTypes.func,
};

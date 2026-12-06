/**
 * @file FinalStandingsManager.jsx
 * @description Admin: end-of-season championship. Same shape as the race
 * calculation: the top 3 drivers and constructors (prefilled from the F1
 * standings when available), the prizes, one "Publish" button. Publishing runs
 * the championship calculation and closes the season (see seasonFinalService).
 * After the publish the top 3 can still be corrected: «Ricalcola» re-runs the
 * same publish, which applies only the difference to points and jolly, updates
 * the frozen ranking and sends no second notification (deduplicated server-side).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Form, InputGroup } from "react-bootstrap";
import Select from "react-select";
import { useF1Data } from "../../hooks/useF1Data";
import { useLanguage } from "../../hooks/useLanguage";
import { buildDriverOptions, buildTeamOptions, findOptionOrCreate } from "../../utils/f1SelectOptions";
import { fetchDriverStandings, fetchConstructorStandings } from "../../services/f1SessionsFetcher";
import {
  readSeasonConfig, readSeason, saveSeasonDraft, savePrizes, publishSeason, validateStandings,
} from "../../services/seasonFinalService";
import { load, loadChampionship, loadStatistics } from "../../services/warmup";
import { createAndSaveBackup } from "../../services/backupService";
import { error } from "../../utils/logger";
import LogoLoader from "../../components/LogoLoader";
import { StatusDot, StatusPill } from "../../components/status";
import { BusyButton, ConfirmStep, SectionTitle, SummaryList } from "./ui/AdminUi";
import { useAdminAction } from "./ui/feedback";
import "../../styles/customSelect.css";

const EMPTY3 = [null, null, null];
const STATUS_TONE = { success: "positive", warning: "warning", info: "info", danger: "negative" };
const top3 = (list) => [0, 1, 2].map((i) => (list && list[i]) || null);

/** Three fixed positions, one select each (like the race podium). */
function PodiumPicks({ title, prefix, rows, setRows, options, disabled, placeholder }) {
  return (
    <>
      <div className="admin-label">{title}</div>
      {rows.map((name, i) => (
        <div key={i} className="admin-pick">
          <span className="admin-pick-label" aria-hidden="true">{prefix}{i + 1}</span>
          <Select
            options={options}
            value={findOptionOrCreate(options, name)}
            onChange={(sel) => setRows((r) => r.map((x, j) => (j === i ? sel?.value || null : x)))}
            isDisabled={disabled}
            classNamePrefix="react-select"
            placeholder={placeholder}
            aria-label={`${title} ${prefix}${i + 1}`}
          />
        </div>
      ))}
    </>
  );
}

PodiumPicks.propTypes = {
  title: PropTypes.string.isRequired,
  prefix: PropTypes.string.isRequired,
  rows: PropTypes.array.isRequired,
  setRows: PropTypes.func.isRequired,
  options: PropTypes.array.isRequired,
  disabled: PropTypes.bool,
  placeholder: PropTypes.string,
};

/**
 * Admin › Classifica finale e premi.
 * @param {Object} props
 * @param {Array<Object>} props.races - all races (the season is over after the last non-cancelled one)
 * @param {Function} [props.onDataChange] - reload shared admin data (publishing changes the totals)
 */
export default function FinalStandingsManager({ races, onDataChange }) {
  const { t } = useLanguage();
  const { busy, run } = useAdminAction(); // "publish" | "prizes"
  // Same rule as before: open once the last non-cancelled race has started
  const playable = races.filter((r) => !r.cancelledMain && r.raceUTC);
  const lastRaceUTCms = playable.length ? Math.max(...playable.map((r) => r.raceUTC.seconds * 1000)) : 0;
  const seasonOver = Date.now() > lastRaceUTCms;
  const { drivers, teams, getDriverTeam, getTeamLogo } = useF1Data();
  const driverOptions = useMemo(() => buildDriverOptions(drivers, getDriverTeam, getTeamLogo), [drivers, getDriverTeam, getTeamLogo]);
  const teamOptions = useMemo(() => buildTeamOptions(teams), [teams]);
  const driverNames = useMemo(() => new Set(drivers.map((d) => d.name)), [drivers]);
  const teamNames = useMemo(() => new Set(teams.map((x) => x.name)), [teams]);

  const [year, setYear] = useState(null);
  const [season, setSeason] = useState(null);
  const [driverRows, setDriverRows] = useState(EMPTY3);
  const [teamRows, setTeamRows] = useState(EMPTY3);
  const [prizes, setPrizes] = useState({ first: "", second: "", third: "" });
  const [loading, setLoading] = useState(true);
  const [confirmPublish, setConfirmPublish] = useState(false);
  // Quiet one-line status, as on the race page (prefilled / enter by hand / published)
  const [status, setStatus] = useState(null);
  const prefilled = useRef(false);

  const applySeason = useCallback((s) => {
    setSeason(s);
    if (!s) return;
    if (s.driverStandings?.length) setDriverRows(top3(s.driverStandings));
    if (s.constructorStandings?.length) setTeamRows(top3(s.constructorStandings));
    const p = s.prizes || {};
    setPrizes({ first: p.first ?? "", second: p.second ?? "", third: p.third ?? "" });
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const cfg = await readSeasonConfig();
        const s = await readSeason(cfg.currentSeason);
        if (!alive) return;
        setYear(cfg.currentSeason);
        applySeason(s);
      } catch (err) {
        error(err);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [applySeason]);

  const isPublished = season?.status === "published";
  const hasSaved = Boolean(season?.driverStandings?.length);
  // Published top 3 versus what is on screen: a correction can be recalculated
  const publishedDrivers = top3(season?.driverStandings);
  const publishedTeams = top3(season?.constructorStandings);
  const changes = isPublished
    ? [
      ...driverRows.map((n, i) => (n !== publishedDrivers[i] ? [`P${i + 1}`, publishedDrivers[i], n] : null)),
      ...teamRows.map((n, i) => (n !== publishedTeams[i] ? [`C${i + 1}`, publishedTeams[i], n] : null)),
    ].filter(Boolean)
    : [];

  // After the last race, fill the top 3 from the F1 standings once (the admin only checks them)
  useEffect(() => {
    if (loading || !seasonOver || !year || hasSaved || prefilled.current) return;
    prefilled.current = true;
    (async () => {
      try {
        const [d, c] = await Promise.all([fetchDriverStandings(year), fetchConstructorStandings(year)]);
        const dn = top3((d || []).map((x) => x.driver));
        const cn = top3((c || []).map((x) => x.constructor));
        if (dn.some(Boolean)) setDriverRows(dn);
        if (cn.some(Boolean)) setTeamRows(cn);
        const unknown = [...dn.filter((n) => n && !driverNames.has(n)), ...cn.filter((n) => n && !teamNames.has(n))];
        if (unknown.length) setStatus({ variant: "warning", msg: t("finalStandings.prefillUnknown", { names: unknown.join(", ") }) });
        else if (dn.some(Boolean) || cn.some(Boolean)) setStatus({ variant: "success", msg: t("finalStandings.prefillDone") });
        else setStatus({ variant: "info", msg: t("finalStandings.prefillEmpty") });
      } catch (err) {
        error(err);
        setStatus({ variant: "info", msg: t("finalStandings.prefillEmpty") });
      }
    })();
  }, [loading, seasonOver, year, hasSaved, driverNames, teamNames, t]);

  const validationError =
    validateStandings(driverRows, driverNames) || validateStandings(teamRows, teamNames);

  const reload = async () => applySeason(await readSeason(year));

  // L1: plain save, toast
  const saveOnlyPrizes = () =>
    run("prizes", async () => {
      await savePrizes(year, prizes);
      await reload();
      load(`season:${year}`, () => readSeason(year), true).catch(error);
    }, { success: t("finalStandings.prizesSaved"), error: t("finalStandings.saveError") });

  // L2: the confirmation step (summary + «Pubblica classifica …») runs this
  const publish = async () => {
    if (validationError) { setConfirmPublish(false); return; }
    const result = await run("publish", async () => {
      // Transparent internal save of the pre-publish state: if it fails, nothing is published
      await createAndSaveBackup("auto_championship", {
        createdBy: "auto_calculation",
        description: "Backup automatico prima della pubblicazione della classifica finale",
      });
      // Save what is on screen first, so the published standings are exactly these
      await saveSeasonDraft(year, { drivers: driverRows, constructors: teamRows, prizes });
      await publishSeason(year);
      await reload();
      loadChampionship(true);
      loadStatistics(true);
      // Home (admin banner, next-race card, recap) reads these from the warm-up cache
      load("seasonConfig", readSeasonConfig, true).catch(error);
      load(`season:${year}`, () => readSeason(year), true).catch(error);
    }, {
      success: t(isPublished ? "finalStandings.recalculated" : "finalStandings.published"),
      error: t("finalStandings.publishError"),
    });
    setConfirmPublish(false);
    if (!result.ok) return;
    setStatus(null);
    // Totals changed: the participant sheet must not write back stale puntiTotali
    onDataChange?.();
    createAndSaveBackup("auto_championship", {
      createdBy: "auto_calculation",
      description: "Backup automatico dopo la pubblicazione della classifica finale",
    }).catch((err) => error("[Backup] Failed to create automatic backup:", err));
  };

  if (loading) return <div className="py-4 text-center"><LogoLoader /></div>;

  const locked = !seasonOver || !!busy;
  const shownStatus = !seasonOver
    ? { variant: "warning", msg: t("calculate.championshipAvailableAfterEnd") }
    : isPublished
      ? changes.length
        ? { variant: "warning", msg: t("finalStandings.correctionPending") }
        : { variant: "success", msg: t("finalStandings.publishedStatus") }
      : status;
  const pill = isPublished
    ? { tone: "positive", icon: "check", label: t("adminHub.published") }
    : seasonOver
      ? { tone: "warning", label: t("adminHub.draft") }
      : { tone: "neutral", icon: "clock", label: t("adminHub.afterLastRace") };
  const names = (rows) => rows.filter(Boolean).join(" · ") || "—";

  if (confirmPublish && isPublished) {
    return (
      <div className="fx-card admin-card">
        <ConfirmStep
          title={t("finalStandings.recalcTitle", { year })}
          summary={
            <>
              <SummaryList items={changes.map(([pos, from, to]) => [pos, `${from || "—"} → ${to || "—"}`])} />
              <p className="admin-note mb-0">{t("finalStandings.recalcHint")}</p>
            </>
          }
          verb={t("finalStandings.recalcVerb")}
          busy={busy === "publish"}
          onConfirm={publish}
          onBack={() => setConfirmPublish(false)}
        />
      </div>
    );
  }

  if (confirmPublish) {
    return (
      <div className="fx-card admin-card">
        <ConfirmStep
          title={t("finalStandings.title", { year })}
          summary={
            <>
              <SummaryList items={[
                [t("calculate.drivers"), names(driverRows)],
                [t("calculate.constructors"), names(teamRows)],
                [t("finalStandings.prizes"), ["first", "second", "third"].map((k) => (prizes[k] !== "" ? `${prizes[k]} €` : "—")).join(" · ")],
              ]} />
              <p className="admin-note mb-0">{t("finalStandings.publishHint")}</p>
            </>
          }
          verb={t("adminHub.publishFor", { year })}
          busy={busy === "publish"}
          onConfirm={publish}
          onBack={() => setConfirmPublish(false)}
        />
      </div>
    );
  }

  return (
    <>
      <SectionTitle action={<StatusPill {...pill} />}>{t("finalStandings.title", { year })}</SectionTitle>
      <div className="fx-card admin-card">
        {shownStatus && (
          <p className="admin-status-line" role="status">
            <StatusDot tone={STATUS_TONE[shownStatus.variant] || "neutral"} label={shownStatus.msg} />
          </p>
        )}

        <PodiumPicks title={t("calculate.drivers")} prefix="P" rows={driverRows} setRows={setDriverRows}
          options={driverOptions} disabled={locked} placeholder={t("common.select")} />
        <div className="mt-3" />
        <PodiumPicks title={t("calculate.constructors")} prefix="C" rows={teamRows} setRows={setTeamRows}
          options={teamOptions} disabled={locked} placeholder={t("common.select")} />

        <div className="admin-label mt-3">{t("finalStandings.prizes")}</div>
        {["first", "second", "third"].map((k, i) => (
          <div key={k} className="admin-pick">
            <span className="admin-pick-label" aria-hidden="true">{i + 1}°</span>
            <InputGroup>
              <InputGroup.Text>€</InputGroup.Text>
              <Form.Control
                type="number" min="0" step="1" inputMode="decimal"
                value={prizes[k]}
                onChange={(e) => setPrizes((p) => ({ ...p, [k]: e.target.value }))}
                disabled={!!busy}
                aria-label={`${t("finalStandings.prizes")} ${i + 1}`}
              />
            </InputGroup>
          </div>
        ))}

        <div className="admin-actions mt-3">
          {isPublished ? (
            <>
              {changes.length > 0 && validationError && <p className="admin-form-error" role="alert">{t(validationError)}</p>}
              {changes.length > 0 && (
                <BusyButton className="w-100" disabled={locked || !!validationError} onClick={() => setConfirmPublish(true)}>
                  {t("finalStandings.recalculate")}
                </BusyButton>
              )}
              <BusyButton className="w-100" variant={changes.length ? "outline-secondary" : "primary"}
                busy={busy === "prizes"} disabled={!!busy} onClick={saveOnlyPrizes}>
                {t("finalStandings.savePrizes")}
              </BusyButton>
            </>
          ) : (
            <>
              {validationError && seasonOver && <p className="admin-form-error" role="alert">{t(validationError)}</p>}
              <BusyButton className="w-100" disabled={locked || !!validationError} onClick={() => setConfirmPublish(true)}>
                {t("finalStandings.publish")}
              </BusyButton>
            </>
          )}
        </div>
      </div>
    </>
  );
}

FinalStandingsManager.propTypes = {
  races: PropTypes.arrayOf(PropTypes.object).isRequired,
  onDataChange: PropTypes.func,
};

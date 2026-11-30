/**
 * @file FinalStandingsManager.jsx
 * @description Admin: end-of-season championship. Same shape as the race
 * calculation: the top 3 drivers and constructors (prefilled from the F1
 * standings when available), the prizes, one "Publish" button. Publishing runs
 * the championship calculation and closes the season (see seasonFinalService).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Card, Form, Button, InputGroup, Badge } from "react-bootstrap";
import Select from "react-select";
import { useF1Data } from "../../hooks/useF1Data";
import { useLanguage } from "../../hooks/useLanguage";
import { useToast } from "../../hooks/useToast";
import { buildDriverOptions, buildTeamOptions, findOptionOrCreate } from "../../utils/f1SelectOptions";
import { fetchDriverStandings, fetchConstructorStandings } from "../../services/f1SessionsFetcher";
import {
  readSeasonConfig, readSeason, saveSeasonDraft, savePrizes, publishSeason, validateStandings,
} from "../../services/seasonFinalService";
import { load, loadChampionship, loadStatistics } from "../../services/warmup";
import { createAndSaveBackup } from "../../services/backupService";
import { error } from "../../utils/logger";
import LogoLoader from "../../components/LogoLoader";
import "../../styles/customSelect.css";

const EMPTY3 = [null, null, null];
const top3 = (list) => [0, 1, 2].map((i) => (list && list[i]) || null);

/** Three fixed positions, one select each (like the race podium). */
function PodiumPicks({ title, prefix, rows, setRows, options, disabled }) {
  return (
    <>
      <div className="calc-section-title">{title}</div>
      {rows.map((name, i) => (
        <Form.Group key={i} className="calc-pick">
          <Form.Label className="calc-pick-label">{prefix}{i + 1}</Form.Label>
          <Select
            options={options}
            value={findOptionOrCreate(options, name)}
            onChange={(sel) => setRows((r) => r.map((x, j) => (j === i ? sel?.value || null : x)))}
            isDisabled={disabled}
            classNamePrefix="react-select"
            aria-label={`${title} ${prefix}${i + 1}`}
          />
        </Form.Group>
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
};

/**
 * Championship tab of the admin "Calculate" section.
 * @param {Object} props
 * @param {boolean} props.seasonOver - true after the last race
 * @param {Function} [props.onPublished] - called after a successful publish
 */
export default function FinalStandingsManager({ seasonOver, onPublished }) {
  const { t } = useLanguage();
  const toast = useToast();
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
  const [busy, setBusy] = useState(null); // "publish" | "prizes"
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

  const saveOnlyPrizes = async () => {
    setBusy("prizes");
    try {
      await savePrizes(year, prizes);
      await reload();
      load(`season:${year}`, () => readSeason(year), true).catch(error);
      toast.success(t("finalStandings.prizesSaved"));
    } catch (err) {
      error(err);
      toast.error(t("finalStandings.saveError"));
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    setConfirmPublish(false);
    if (validationError) { toast.error(t(validationError)); return; }
    setBusy("publish");
    try {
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
      setStatus(null);
      toast.success(t("finalStandings.published"));
      onPublished?.();
      createAndSaveBackup("auto_championship", {
        createdBy: "auto_calculation",
        description: "Backup automatico dopo la pubblicazione della classifica finale",
      }).catch((err) => error("[Backup] Failed to create automatic backup:", err));
    } catch (err) {
      error(err);
      toast.error(t("finalStandings.publishError"));
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <div className="py-4 text-center"><LogoLoader /></div>;

  const locked = !seasonOver || !!busy;
  const shownStatus = !seasonOver
    ? { variant: "warning", msg: t("calculate.championshipAvailableAfterEnd") }
    : isPublished
      ? { variant: "success", msg: t("finalStandings.publishedStatus") }
      : status;

  return (
    <Card className="fx-card calc-card">
      <div className="calc-card-head">
        <span className="calc-card-title">{t("finalStandings.title", { year })}</span>
        <Badge bg={isPublished || seasonOver ? "success" : "danger"}>
          {isPublished ? t("finalStandings.status.published") : seasonOver ? t("calculate.ready") : t("calculate.locked")}
        </Badge>
      </div>
      <Card.Body>
        {shownStatus && (
          <div className={`calc-status is-${shownStatus.variant}`} role="status">{shownStatus.msg}</div>
        )}

        <PodiumPicks title={t("calculate.drivers")} prefix="P" rows={driverRows} setRows={setDriverRows}
          options={driverOptions} disabled={locked} />
        <div className="mt-3" />
        <PodiumPicks title={t("calculate.constructors")} prefix="C" rows={teamRows} setRows={setTeamRows}
          options={teamOptions} disabled={locked} />

        <div className="calc-section-title mt-3">{t("finalStandings.prizes")}</div>
        {["first", "second", "third"].map((k, i) => (
          <Form.Group key={k} className="calc-pick">
            <Form.Label className="calc-pick-label">{i + 1}°</Form.Label>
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
          </Form.Group>
        ))}

        {isPublished ? (
          <Button variant="danger" className="w-100 mt-3" disabled={!!busy} onClick={saveOnlyPrizes}>
            {busy === "prizes" ? t("common.loading") : t("finalStandings.savePrizes")}
          </Button>
        ) : !confirmPublish ? (
          <Button variant="danger" className="w-100 mt-3" disabled={locked || !!validationError}
            onClick={() => setConfirmPublish(true)}>
            {busy === "publish" ? t("common.loading") : t("finalStandings.publish")}
          </Button>
        ) : (
          <>
            <div className="d-flex gap-2 mt-3">
              <Button variant="danger" className="flex-fill" disabled={!!busy} onClick={publish}>{t("finalStandings.confirmPublish")}</Button>
              <Button variant="secondary" onClick={() => setConfirmPublish(false)}>{t("common.cancel")}</Button>
            </div>
            <div className="small text-muted mt-2">{t("finalStandings.publishHint")}</div>
          </>
        )}
      </Card.Body>
    </Card>
  );
}

FinalStandingsManager.propTypes = {
  seasonOver: PropTypes.bool,
  onPublished: PropTypes.func,
};

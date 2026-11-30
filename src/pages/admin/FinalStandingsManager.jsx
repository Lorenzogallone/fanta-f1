/**
 * @file FinalStandingsManager.jsx
 * @description Admin: definitive end-of-season standings (drivers and
 * constructors), prizes, draft and publish. Publishing runs the championship
 * calculation from the top 3 and closes the season (see seasonFinalService).
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Card, Form, Button, Row, Col, Badge, InputGroup } from "react-bootstrap";
import Select from "react-select";
import { useF1Data } from "../../hooks/useF1Data";
import { useLanguage } from "../../hooks/useLanguage";
import { useToast } from "../../hooks/useToast";
import { buildDriverOptions, buildTeamOptions, findOptionOrCreate } from "../../utils/f1SelectOptions";
import { fetchDriverStandings, fetchConstructorStandings } from "../../services/f1SessionsFetcher";
import {
  readSeasonConfig, readSeason, saveSeasonDraft, savePrizes, publishSeason, validateStandings,
} from "../../services/seasonFinalService";
import { loadChampionship, loadStatistics } from "../../services/warmup";
import { createAndSaveBackup } from "../../services/backupService";
import { error } from "../../utils/logger";
import LogoLoader from "../../components/LogoLoader";
import "../../styles/customSelect.css";

/**
 * Editable ordered list (one select per position).
 */
function StandingsList({ title, rows, setRows, options, disabled, prefix }) {
  const { t } = useLanguage();
  const setAt = (i, v) => setRows((r) => r.map((x, j) => (j === i ? v : x)));
  const move = (i, d) => setRows((r) => {
    const j = i + d;
    if (j < 0 || j >= r.length) return r;
    const c = [...r];
    [c[i], c[j]] = [c[j], c[i]];
    return c;
  });
  return (
    <div className="mb-3">
      <div className="calc-section-title">{title}</div>
      {rows.map((name, i) => (
        <div key={i} className="calc-pick d-flex align-items-center gap-2">
          <span className="calc-pick-label" style={{ minWidth: 32 }}>{prefix}{i + 1}</span>
          <div className="flex-grow-1">
            <Select
              options={options}
              value={findOptionOrCreate(options, name)}
              onChange={(sel) => setAt(i, sel?.value || null)}
              isDisabled={disabled}
              classNamePrefix="react-select"
              aria-label={`${title} ${prefix}${i + 1}`}
            />
          </div>
          <Button size="sm" variant="outline-secondary" disabled={disabled || i === 0}
            onClick={() => move(i, -1)} aria-label={t("finalStandings.moveUp")}>↑</Button>
          <Button size="sm" variant="outline-secondary" disabled={disabled || i === rows.length - 1}
            onClick={() => move(i, 1)} aria-label={t("finalStandings.moveDown")}>↓</Button>
          <Button size="sm" variant="outline-danger" disabled={disabled}
            onClick={() => setRows((r) => r.filter((_, j) => j !== i))}
            aria-label={t("finalStandings.removeRow")}>×</Button>
        </div>
      ))}
      <Button size="sm" variant="outline-secondary" disabled={disabled}
        onClick={() => setRows((r) => [...r, null])}>
        + {t("finalStandings.addRow")}
      </Button>
    </div>
  );
}

StandingsList.propTypes = {
  title: PropTypes.string.isRequired,
  rows: PropTypes.array.isRequired,
  setRows: PropTypes.func.isRequired,
  options: PropTypes.array.isRequired,
  disabled: PropTypes.bool,
  prefix: PropTypes.string,
};

/**
 * Final standings section shown in the "Championship" tab of the admin panel.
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
  const [driverRows, setDriverRows] = useState([null, null, null]);
  const [teamRows, setTeamRows] = useState([null, null, null]);
  const [prizes, setPrizes] = useState({ first: "", second: "", third: "" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null); // "prefill" | "save" | "prizes" | "publish"
  const [confirmPublish, setConfirmPublish] = useState(false);

  const applySeason = useCallback((s) => {
    setSeason(s);
    if (!s) return;
    if (s.driverStandings?.length) setDriverRows(s.driverStandings);
    if (s.constructorStandings?.length) setTeamRows(s.constructorStandings);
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

  const prefill = async () => {
    setBusy("prefill");
    try {
      const [d, c] = await Promise.all([fetchDriverStandings(year), fetchConstructorStandings(year)]);
      if (!d?.length && !c?.length) {
        toast.error(t("finalStandings.prefillEmpty"));
        return;
      }
      if (d?.length) setDriverRows(d.map((x) => x.driver));
      if (c?.length) setTeamRows(c.map((x) => x.constructor));
      // Names not in the app's lists would never match a player's pick
      const unknown = [
        ...(d || []).map((x) => x.driver).filter((n) => !driverNames.has(n)),
        ...(c || []).map((x) => x.constructor).filter((n) => !teamNames.has(n)),
      ];
      if (unknown.length) toast.warning(t("finalStandings.prefillUnknown", { names: unknown.join(", ") }));
      else toast.success(t("finalStandings.prefillDone"));
    } catch (err) {
      error(err);
      toast.error(t("finalStandings.prefillEmpty"));
    } finally {
      setBusy(null);
    }
  };

  const validationError =
    validateStandings(driverRows, driverNames) || validateStandings(teamRows, teamNames);

  const reload = async () => applySeason(await readSeason(year));

  const save = async () => {
    if (validationError) { toast.error(t(validationError)); return; }
    setBusy("save");
    try {
      await saveSeasonDraft(year, { drivers: driverRows, constructors: teamRows, prizes });
      await reload();
      toast.success(t("finalStandings.saved"));
    } catch (err) {
      error(err);
      toast.error(t("finalStandings.saveError"));
    } finally {
      setBusy(null);
    }
  };

  const saveOnlyPrizes = async () => {
    setBusy("prizes");
    try {
      await savePrizes(year, prizes);
      await reload();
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

  const status = season?.status || "none";
  const isPublished = status === "published";
  const locked = !seasonOver || !!busy;

  return (
    <Card className="fx-card calc-card">
      <div className="calc-card-head d-flex justify-content-between align-items-center">
        <span className="calc-card-title">{t("finalStandings.title", { year })}</span>
        <Badge bg={isPublished ? "success" : status === "draft" ? "warning" : "secondary"} text={status === "draft" ? "dark" : undefined}>
          {t(`finalStandings.status.${status}`)}
        </Badge>
      </div>
      <Card.Body>
        {!seasonOver && (
          <div className="calc-status is-warning" role="status">{t("calculate.championshipAvailableAfterEnd")}</div>
        )}
        <div className="calc-status is-info mb-3" role="note">{t("finalStandings.intro")}</div>
        {isPublished && season?.pendingChanges && (
          <div className="calc-status is-warning mb-3" role="status">{t("finalStandings.pendingChanges")}</div>
        )}

        <Button variant="outline-secondary" size="sm" className="mb-3" disabled={locked} onClick={prefill}>
          {busy === "prefill" ? t("common.loading") : t("finalStandings.prefill")}
        </Button>

        <Row>
          <Col xs={12} md={6}>
            <StandingsList title={t("calculate.drivers")} rows={driverRows} setRows={setDriverRows}
              options={driverOptions} disabled={locked} prefix="P" />
          </Col>
          <Col xs={12} md={6}>
            <StandingsList title={t("calculate.constructors")} rows={teamRows} setRows={setTeamRows}
              options={teamOptions} disabled={locked} prefix="C" />
          </Col>
        </Row>

        <div className="calc-section-title mt-2">{t("finalStandings.prizes")}</div>
        <div className="small text-muted mb-2">{t("finalStandings.prizesHint")}</div>
        <Row className="g-2 mb-2">
          {["first", "second", "third"].map((k, i) => (
            <Col xs={4} key={k}>
              <Form.Label className="calc-pick-label">{i + 1}°</Form.Label>
              <InputGroup size="sm">
                <InputGroup.Text>€</InputGroup.Text>
                <Form.Control
                  type="number" min="0" step="1" inputMode="decimal"
                  value={prizes[k]}
                  onChange={(e) => setPrizes((p) => ({ ...p, [k]: e.target.value }))}
                  disabled={!!busy}
                  aria-label={`${t("finalStandings.prizes")} ${i + 1}`}
                />
              </InputGroup>
            </Col>
          ))}
        </Row>
        {isPublished && (
          <Button size="sm" variant="outline-secondary" className="mb-3" disabled={!!busy} onClick={saveOnlyPrizes}>
            {busy === "prizes" ? t("common.loading") : t("finalStandings.savePrizes")}
          </Button>
        )}

        {validationError && seasonOver && (
          <div className="calc-status is-danger mb-2" role="alert">{t(validationError)}</div>
        )}

        <div className="d-flex flex-column flex-sm-row gap-2 mt-3">
          <Button variant="outline-light" className="flex-fill" disabled={locked || !!validationError} onClick={save}>
            {busy === "save" ? t("common.loading") : t("finalStandings.saveDraft")}
          </Button>
          {!confirmPublish ? (
            <Button variant="danger" className="flex-fill" disabled={locked || !!validationError}
              onClick={() => setConfirmPublish(true)}>
              {busy === "publish" ? t("common.loading") : isPublished ? t("finalStandings.republish") : t("finalStandings.publish")}
            </Button>
          ) : (
            <div className="flex-fill d-flex gap-2">
              <Button variant="danger" className="flex-fill" disabled={!!busy} onClick={publish}>{t("finalStandings.confirmPublish")}</Button>
              <Button variant="secondary" onClick={() => setConfirmPublish(false)}>{t("common.cancel")}</Button>
            </div>
          )}
        </div>
        {confirmPublish && (
          <div className="small text-muted mt-2">{t("finalStandings.publishHint")}</div>
        )}

        {isPublished && season?.fantaRanking?.length > 0 && (
          <div className="mt-4">
            <div className="calc-section-title">{t("finalStandings.frozenRanking")}</div>
            <ol className="mb-0 ps-3 small">
              {season.fantaRanking.slice(0, 10).map((r) => (
                <li key={r.userId} value={r.position}>{r.name} — {r.points} {t("common.points").toLowerCase()}</li>
              ))}
            </ol>
          </div>
        )}
      </Card.Body>
    </Card>
  );
}

FinalStandingsManager.propTypes = {
  seasonOver: PropTypes.bool,
  onPublished: PropTypes.func,
};

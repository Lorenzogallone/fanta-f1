/**
 * @file CalculatePoints.jsx
 * @description «Gara corrente» card on top of the admin page: race points
 * calculation. Opens on the first race that has started and is not calculated
 * yet (the same one the Home banner points to), otherwise on the last one
 * calculated; a selector picks any other race. Results are prefilled from the
 * F1 API. Calculating is an L2 action: a summary step with an explicit verb.
 * The championship (final standings) has its own section.
 */

import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Form } from "react-bootstrap";
import {
  collection, query, orderBy, getDocs,
  doc, getDoc, Timestamp
} from "firebase/firestore";
import Select from "react-select";
import { db } from "../services/firebase";
import { isLastRace, calculatePointsForRace } from "../services/pointsCalculator";
import { saveRankingSnapshot } from "../services/rankingSnapshot";
import { fetchRaceResults } from "../services/f1ResultsFetcher";
import { createAndSaveBackup } from "../services/backupService";
import { useF1Data } from "../hooks/useF1Data";
import { buildDriverOptions, findOptionOrCreate } from "../utils/f1SelectOptions";
import { useLanguage } from "../hooks/useLanguage";
import { error } from "../utils/logger";
import { StatusPill, StatusDot } from "../components/status";
import { BusyButton, ConfirmStep, SectionTitle, SummaryList } from "./admin/ui/AdminUi";
import { useAdminDates } from "./admin/ui/dates";
import { useAdminAction } from "./admin/ui/feedback";
import { pickCurrentRace } from "./admin/ui/currentRace";
import "../styles/customSelect.css";
import LogoLoader from "../components/LogoLoader";
import { loadRaces, loadStatistics } from "../services/warmup";

const EMPTY_FORM = { P1: null, P2: null, P3: null, SP1: null, SP2: null, SP3: null };
const HOUR = 60 * 60 * 1000;
const STATUS_TONE = { success: "positive", warning: "warning", info: "info", danger: "negative" };

/**
 * @param {Object} props
 * @param {Array<Object>} props.participants - ranking docs (everyone gets points or the −3)
 * @param {Function} [props.onCalculated] - reload shared admin data after a calculation
 * @param {Function} [props.onNavigate] - open an admin section (key, params)
 */
export default function CalculatePoints({ participants, onCalculated, onNavigate }) {
  const { t } = useLanguage();
  const { short } = useAdminDates();
  const { busy, run } = useAdminAction();
  // Results accept every active driver: a reserve can finish on the podium
  const { activeDrivers, getDriverTeam, getTeamLogo, getDriverLogo } = useF1Data();
  const driverOptions = useMemo(
    () => buildDriverOptions(activeDrivers, getDriverTeam, getTeamLogo),
    [activeDrivers, getDriverTeam, getTeamLogo]
  );

  const [races, setRaces] = useState([]);
  const [race, setRace] = useState(null);
  const [loadingRace, setLoadingRace] = useState(true);
  // Quiet one-line status under the selector (results source, race not finished...)
  const [status, setStatus] = useState(null);
  const [formRace, setFormRace] = useState(EMPTY_FORM);
  const [subsCount, setSubsCount] = useState(null);
  const [confirming, setConfirming] = useState(false);
  // True until the selected race's results and lineup count are loaded: «Calcola» stays off
  const [loadingResults, setLoadingResults] = useState(true);

  /** Load race list (non-cancelled, by date) and pick the current one */
  useEffect(() => {
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, "races"), orderBy("raceUTC", "asc")));
        // Cancelled races can't be calculated
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((r) => !r.cancelledMain);
        setRaces(list);
        setRace(pickCurrentRace(list));
      } catch (err) {
        error(err);
        setStatus({ variant: "danger", msg: t("calculate.errorLoadingRaces") });
      } finally {
        setLoadingRace(false);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Results (DB, else F1 API once the race or sprint should be over) and lineup count */
  useEffect(() => {
    if (!race) return;
    // Results that arrive after the admin picked another race are dropped
    let cancelled = false;
    const guard = (fn) => (...args) => { if (!cancelled) fn(...args); };
    const setForm = guard(setFormRace);
    const setStat = guard(setStatus);
    const setCount = guard(setSubsCount);
    const setLoaded = guard(() => setLoadingResults(false));
    // Never show (or confirm) the previous race's podium for this race
    setFormRace(EMPTY_FORM);
    setLoadingResults(true);
    setConfirming(false);
    setStat(null);
    setCount(null);

    (async () => {
      const snap = await getDoc(doc(db, "races", race.id));
      const off = snap.exists() ? snap.data().officialResults ?? null : null;
      const toOpt = (name) => findOptionOrCreate(driverOptions, name, getDriverLogo);

      if (off) {
        setForm({
          P1: toOpt(off.P1), P2: toOpt(off.P2), P3: toOpt(off.P3),
          SP1: toOpt(off.SP1), SP2: toOpt(off.SP2), SP3: toOpt(off.SP3) });
      } else {
        const raceStartMs = race.raceUTC.seconds * 1000;
        const weekendHasSprint = Boolean(race.qualiSprintUTC) && !race.cancelledSprint;
        const sprintFinished = weekendHasSprint && race.sprintUTC
          && Date.now() > race.sprintUTC.seconds * 1000 + HOUR;

        if (Date.now() < raceStartMs + HOUR && !sprintFinished) {
          setForm(EMPTY_FORM);
          setStat({ variant: "info", msg: t("calculate.raceNotFinished") });
        } else {
          try {
            const raceDate = new Date(raceStartMs);
            setStat({ variant: "info", msg: t("calculate.fetchingFromAPI", { race: race.name }).replace("{race}", race.name) });
            const apiResults = await fetchRaceResults(raceDate.getFullYear(), race.round, raceDate, race.officialRound, weekendHasSprint);
            if (apiResults) {
              // Race and sprint are independent: prefill whatever is there
              const { main, sprint } = apiResults;
              setForm({
                P1: main ? toOpt(main.P1) : null,
                P2: main ? toOpt(main.P2) : null,
                P3: main ? toOpt(main.P3) : null,
                SP1: sprint ? toOpt(sprint.SP1) : null,
                SP2: sprint ? toOpt(sprint.SP2) : null,
                SP3: sprint ? toOpt(sprint.SP3) : null });
              setStat(
                !main
                  ? { variant: "info", msg: t("calculate.apiSprintOnly") }
                  : weekendHasSprint && !sprint
                    ? { variant: "warning", msg: t("calculate.apiMainOnly") }
                    : { variant: "success", msg: t("calculate.apiResultsLoaded") }
              );
            } else {
              setForm(EMPTY_FORM);
              setStat({ variant: "warning", msg: t("calculate.apiNoResults") });
            }
          } catch (err) {
            error("Errore fetch API:", err);
            setForm(EMPTY_FORM);
            setStat({ variant: "warning", msg: t("calculate.apiError") });
          }
        }
      }

      const subSnap = await getDocs(collection(db, "races", race.id, "submissions"));
      setCount(subSnap.size);
      setLoaded();
    })().catch((err) => {
      error(err);
      setStat({ variant: "danger", msg: t("calculate.errorLoadingSubmissions") });
      setLoaded();
    });

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race]);

  const nowMS = Date.now();
  const allowedRace = race && nowMS > race.raceUTC.seconds * 1000 + HOUR; // 1h after the start
  const mainFilled = formRace.P1 && formRace.P2 && formRace.P3;
  const hasSprint = Boolean(race?.qualiSprintUTC);
  const sprintFilled = !hasSprint || (formRace.SP1 && formRace.SP2 && formRace.SP3);
  const isLast = isLastRace(races, race?.id);
  const canSubmitRace = allowedRace && mainFilled && sprintFilled && !busy && !loadingResults;
  const onSelRace = (sel, f) => setFormRace((s) => ({ ...s, [f]: sel }));

  const saveRace = async () => {
    if (!canSubmitRace) return;
    const result = await run("calc", async () => {
      // Results, points and ranking are saved together (all-or-nothing)
      const res = await calculatePointsForRace(race.id, {
        P1: formRace.P1.value, P2: formRace.P2.value, P3: formRace.P3.value,
        SP1: formRace.SP1?.value || null, SP2: formRace.SP2?.value || null, SP3: formRace.SP3?.value || null,
        doublePoints: isLast, savedAt: Timestamp.now()
      });
      // Save ranking snapshot after calculation
      await saveRankingSnapshot("race", race.id);
      return res;
    }, { success: (res) => res, error: t("calculate.saveError") });
    if (!result.ok) return;

    setConfirming(false);
    // Refresh the race so the card shows it as calculated
    try {
      const updatedRace = { ...race, ...(await getDoc(doc(db, "races", race.id))).data() };
      setRace(updatedRace);
      setRaces((prev) => prev.map((r) => (r.id === race.id ? updatedRace : r)));
    } catch (err) {
      error(err);
    }
    loadRaces(true); loadStatistics(true); // the other pages read these from the warm-up cache
    onCalculated?.(); // fresh ranking for the sections (participants, lineups)

    // Create automatic backup after successful calculation (non-blocking)
    createAndSaveBackup("auto_race", {
      raceName: race.name,
      raceId: race.id,
      round: race.round,
      createdBy: "auto_calculation"
    }).catch(err => {
      // Silent error handling - backup failures don't affect points calculation
      error("[Backup] Failed to create automatic backup:", err);
    });
  };

  if (loadingRace) return <div className="py-5 text-center"><LogoLoader /></div>;

  const raceStatus = !race ? null
    : race.officialResults ? { tone: "positive", icon: "check", label: t("status.calculated") }
      : allowedRace ? { tone: "warning", label: t("status.toCalculate") }
        : { tone: "neutral", icon: "clock", label: t("adminHub.waitingResults") };

  const players = participants.length;
  const missing = subsCount == null ? null : Math.max(players - subsCount, 0);

  return (
    <section className="admin-current" aria-labelledby="admin-current-title">
      <SectionTitle id="admin-current-title">{t("adminHub.currentRace")}</SectionTitle>
      <div className="fx-card admin-card">
        {!race ? (
          <p className="admin-note mb-0">{t("leaderboard.noData")}</p>
        ) : confirming ? (
          <ConfirmStep
            title={`R${race.round} · ${race.name}`}
            summary={
              <>
                <SummaryList items={[
                  [t("calculate.mainRace"), [formRace.P1, formRace.P2, formRace.P3].map((o) => o?.value).join(" · ")],
                  hasSprint && [t("calculate.sprint"), [formRace.SP1, formRace.SP2, formRace.SP3].map((o) => o?.value).join(" · ")],
                  [t("adminHub.lineups"), t("adminHub.lineupsCount", { count: subsCount ?? "…", total: players })],
                  isLast && [t("status.doublePoints"), t("f1Sync.yes")],
                ]} />
                <p className="admin-note mb-0">
                  {race.officialResults ? t("adminHub.recalcHint") : t("adminHub.calcHint", { missing: missing ?? "…" })}
                </p>
              </>
            }
            verb={t("adminHub.calculateFor", { count: players })}
            busy={busy === "calc"}
            onConfirm={saveRace}
            onBack={() => setConfirming(false)}
          />
        ) : (
          <>
            <div className="admin-card-head">
              <div className="admin-card-title">
                <span className="admin-card-eyebrow">R{race.round} · {short(race.raceUTC)}</span>
                <span className="admin-card-name">{race.name}</span>
              </div>
              <div className="admin-card-pills">
                {isLast && <StatusPill tone="warning" icon="bolt" label={t("status.double")} ariaLabel={t("status.doublePoints")} />}
                {raceStatus && <StatusPill {...raceStatus} />}
              </div>
            </div>

            <Form.Group className="mb-3" controlId="admin-current-race">
              <Form.Label className="admin-label">{t("calculate.race")}</Form.Label>
              <Form.Select
                value={race.id}
                onChange={(e) => setRace(races.find((x) => x.id === e.target.value))}
                disabled={Boolean(busy)}
              >
                {races.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.round}. {r.name} · {short(r.raceUTC)}{r.officialResults ? ` · ${t("status.calculatedSuffix")}` : ""}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>

            {status && (
              <p className="admin-status-line" role="status">
                <StatusDot tone={STATUS_TONE[status.variant] || "neutral"} label={status.msg} />
              </p>
            )}

            <div className="admin-label">{t("calculate.mainRace")}</div>
            {["P1", "P2", "P3"].map((f) => (
              <div key={f} className="admin-pick">
                <span className="admin-pick-label" aria-hidden="true">{f}</span>
                <Select
                  options={driverOptions}
                  value={formRace[f]}
                  onChange={(sel) => onSelRace(sel, f)}
                  isDisabled={!allowedRace || loadingResults}
                  classNamePrefix="react-select"
                  aria-label={`${t("calculate.mainRace")} ${f}`}
                  placeholder={t("common.select")}
                />
              </div>
            ))}

            {hasSprint && (
              <>
                <div className="admin-label mt-3">{t("calculate.sprint")}</div>
                {["SP1", "SP2", "SP3"].map((f) => (
                  <div key={f} className="admin-pick">
                    <span className="admin-pick-label" aria-hidden="true">{f}</span>
                    <Select
                      options={driverOptions}
                      value={formRace[f]}
                      onChange={(sel) => onSelRace(sel, f)}
                      isDisabled={!allowedRace || loadingResults}
                      classNamePrefix="react-select"
                      aria-label={`${t("calculate.sprint")} ${f}`}
                      placeholder={t("common.select")}
                    />
                  </div>
                ))}
              </>
            )}

            <div className="admin-actions mt-3">
              <BusyButton
                className="w-100"
                disabled={!canSubmitRace}
                onClick={() => setConfirming(true)}
              >
                {race.officialResults ? t("adminHub.recalculate") : t("adminHub.calculate")}
              </BusyButton>
              <button
                type="button"
                className="admin-link"
                onClick={() => onNavigate?.("formations", { race: race.id })}
              >
                {t("adminHub.seeLineups")}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

CalculatePoints.propTypes = {
  participants: PropTypes.arrayOf(PropTypes.object).isRequired,
  onCalculated: PropTypes.func,
  onNavigate: PropTypes.func };

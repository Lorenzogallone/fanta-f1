/**
 * @file FormationApp.jsx
 * @description Race formation submission form with advanced UX and theme support
 * Main formation management for races and sprints with late submission handling
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Container, Row, Col, Form, Button, Alert, Table, Modal } from "react-bootstrap";
import {
  doc,
  getDoc,
  increment,
  deleteField,
  writeBatch,
  FieldPath,
  Timestamp,
} from "firebase/firestore";
import Select from "react-select";
import { Link } from "react-router-dom";
import { db } from "../services/firebase";
import RaceHistoryCard from "../components/RaceHistoryCard";
import { TIME_CONSTANTS } from "../constants/racing";
import { loadRaces } from "../services/warmup";
import { useF1Data } from "../hooks/useF1Data";
import { buildDriverOptions, findOptionOrCreate } from "../utils/f1SelectOptions";
import { useThemeColors } from "../hooks/useThemeColors";
import { useLanguage } from "../hooks/useLanguage";
import { useTimezone } from "../hooks/useTimezone";
import { useAuth } from "../hooks/useAuth";
import { error } from "../utils/logger";
import { getLateWindowInfo } from "../utils/lateSubmissionHelper";
import { bilingual, bilingualWithSuffix } from "../utils/bilingualMessages";
import "../styles/customSelect.css";
import "../styles/cards.css";
import "../styles/lineup.css";
import LogoLoader from "../components/LogoLoader";
import { peek, put, subscribe, watchRanking, submissionKey } from "../services/warmup";
import { LineupLockedIn } from "../components/Celebration";
import { StatusPill } from "../components/status";
import { useOnlineStatus } from "../hooks/useOnlineStatus";

// On touch screens the driver pickers don't open the keyboard (it would cover the list)
const COARSE_POINTER = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/**
 * Formation management component for race and sprint submissions
 * @returns {JSX.Element} Formation form with deadline tracking and late submission handling
 */
/** One driver pick row. Module-level so React keeps the Select mounted across renders. */
function DriverSelect({ t, label, field, required, clearable, disabled, form, onSelectChange, touched, driverOpts, helpText }) {
  const value = form[field];
  const isEmpty = required && !value && touched;

  return (
    <div className={`lineup-pick${isEmpty ? " is-invalid" : ""}`}>
      <div className="lineup-pick-row">
        <span className="lineup-pick-label">
          {label}
          {required && <span className="lineup-pick-required">*</span>}
        </span>
        <div className="lineup-pick-field">
          <Select
            isDisabled={disabled}
            options={driverOpts}
            value={value}
            onChange={(sel) => onSelectChange(sel, field)}
            placeholder={clearable && !required ? t("formations.optional") : `${t("common.select")} ${label}`}
            classNamePrefix="react-select"
            isClearable={clearable}
            isSearchable={!COARSE_POINTER}
            menuPlacement="auto"
            blurInputOnSelect
            aria-label={`Select driver for ${label}`}
          />
        </div>
      </div>
      {isEmpty && <div className="lineup-pick-error">{t("formations.required")}</div>}
      {helpText && <div className="lineup-pick-help">{helpText}</div>}
    </div>
  );
}

export default function FormationApp() {
  const colors = useThemeColors();
  const { t, currentLanguage } = useLanguage();
  const online = useOnlineStatus();
  const { timezone } = useTimezone();
  const { user } = useAuth();
  // Only selectable drivers (reserves can't be picked in formations)
  const { selectableDrivers, getDriverTeam, getTeamLogo, getDriverLogo } = useF1Data();
  const driverOpts = useMemo(
    () => buildDriverOptions(selectableDrivers, getDriverTeam, getTeamLogo),
    [selectableDrivers, getDriverTeam, getTeamLogo]
  );
  const dateLocale = currentLanguage === "en" ? "en-GB" : "it-IT";

  // Main state
  // Upcoming races from the warm-up cache: the form is there at first render
  const cachedFuture = useMemo(() => {
    const now = Date.now();
    return (peek("races") || []).filter((r) => r.raceUTC.toMillis() > now && !r.cancelledMain);
  }, []);
  const [ranking, setRanking] = useState(() => peek("ranking") || []);
  const [races, setRaces] = useState(cachedFuture);
  const [race, setRace] = useState(cachedFuture[0] || null);

  const [busy, setBusy] = useState(() => !peek("races"));
  const [permError, setPermError] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false); // calendar not loaded: don't claim the season is over
  const [flash, setFlash] = useState(null);
  // "Lineup locked in" moment after a successful save: { picks, mode, isLate, raceName }
  const [lockedIn, setLockedIn] = useState(null);
  const closeLockedIn = useCallback(() => setLockedIn(null), []);
  const [inlineError, setInlineError] = useState(/** @type {Array<{it:string,en:string}>|null} */ (null));
  const [touched, setTouched] = useState(false); // For visual feedback

  const [savingMode, setSavingMode] = useState/** @type{"main"|"sprint"|null} */(null);

  const [showLateModal, setShowLateModal] = useState(false);
  const [userUsedLateSubmission, setUserUsedLateSubmission] = useState(false);
  const [currentLateMode, setCurrentLateMode] = useState(null);

  const [userJolly, setUserJolly] = useState(0);
  const [existingJolly2, setExistingJolly2] = useState(false); // Track if existing submission had jolly2
  const [form, setForm] = useState({
    userId: user?.uid || "",
    raceId: cachedFuture[0]?.id || "",
    P1: null,
    P2: null,
    P3: null,
    jolly: null,
    jolly2: null,
    sprintP1: null,
    sprintP2: null,
    sprintP3: null,
    sprintJolly: null,
  });
  const [isEditMode, setIsEditMode] = useState(false);

  /**
   * Load live ranking and upcoming races from Firestore.
   * The unSub variable is declared outside the IIFE so the useEffect cleanup
   * can call it reliably even if the component unmounts before the async work finishes.
   */
  useEffect(() => {
    let unSub = null;

    (async () => {
      try {
        // Live ranking through the shared warm-up listener (no second listener per page)
        watchRanking();
        const onRanking = (docsList) => {
          const list = docsList.map((d) => ({ ...d, jolly: d.jolly ?? 0 }));
          setRanking(list);
          if (form.userId) {
            const me = list.find((u) => u.id === form.userId);
            setUserJolly(me?.jolly ?? 0);
          }
        };
        unSub = subscribe("ranking", onRanking);
        if (peek("ranking")) onRanking(peek("ranking"));

        // Calendar from the shared cache at once, then the fresh copy (the
        // refresh started by loadRaces(true) is still in flight): a changed
        // deadline or a cancellation shows up without losing the form
        const upcoming = (list) => {
          const now = Date.now();
          return list
            .filter((r) => r.raceUTC.toMillis() > now)
            .filter((r) => !r.cancelledMain); // exclude fully cancelled races
        };
        const future = upcoming(await loadRaces(true));
        setRaces(future);
        if (future.length) {
          setRace(future[0]);
          setForm((f) => ({ ...f, raceId: future[0].id }));
        }
        loadRaces().then((fresh) => {
          const list = upcoming(fresh);
          setRaces(list);
          setRace((cur) => (cur && list.find((r) => r.id === cur.id)) || cur);
        }).catch(error);
      } catch (e) {
        error(e);
        if (e.code === "permission-denied") setPermError(true);
        else setLoadFailed(true);
      } finally {
        setBusy(false);
      }
    })();

    return () => { if (unSub) unSub(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-set userId from authenticated user
  useEffect(() => {
    if (user?.uid && form.userId !== user.uid) {
      setForm(f => ({ ...f, userId: user.uid }));
      const me = ranking.find(u => u.id === user.uid);
      setUserJolly(me?.jolly ?? 0);
    }
  }, [user, ranking]);

  /**
   * Load user's late submission status
   */
  useEffect(() => {
    if (form.userId) {
      const user = ranking.find(u => u.id === form.userId);
      setUserUsedLateSubmission(user?.usedLateSubmission ?? false);
    }
  }, [form.userId, ranking]);

  // Race and sprint deadline status helpers
  const now = Date.now();
  const qualiMs = race?.qualiUTC?.seconds * 1000;
  const sprMs = race?.qualiSprintUTC?.seconds * 1000;
  const mainOpen = Boolean(race?.qualiUTC) && now < qualiMs;
  const sprOpen = race?.qualiSprintUTC && now < sprMs;
  const isSprintRace = Boolean(race?.qualiSprintUTC);

  const fullMain = form.P1 && form.P2 && form.P3 && form.jolly;
  const fullSpr = form.sprintP1 && form.sprintP2 && form.sprintP3 && form.sprintJolly;

  // Buttons are kept enabled for "soft" validation errors (missing fields,
  // duplicate drivers) so that the click can surface a visible bilingual
  // error message near the button. Hard-blocking states (no auth, no race
  // selected, deadline closed, cancelled race) still disable the buttons.
  // Offline: nothing is sent until the connection is back (hint above the buttons)
  const disabledMain = !(form.userId && form.raceId && mainOpen) || Boolean(race?.cancelledMain) || !online;
  const disabledSprint = !(form.userId && form.raceId && sprOpen && isSprintRace) || Boolean(race?.cancelledSprint) || !online;

  /**
   * Get duplicate drivers in main race selection
   * @returns {string[]} Array of duplicate driver names
   */
  const getMainDuplicates = () => {
    const selected = [form.P1?.value, form.P2?.value, form.P3?.value, form.jolly?.value, form.jolly2?.value].filter(
      Boolean
    );
    const duplicates = selected.filter((item, index) => selected.indexOf(item) !== index);
    return [...new Set(duplicates)];
  };

  /**
   * Get duplicate drivers in sprint selection
   * @returns {string[]} Array of duplicate driver names
   */
  const getSprintDuplicates = () => {
    const selected = [
      form.sprintP1?.value,
      form.sprintP2?.value,
      form.sprintP3?.value,
      form.sprintJolly?.value,
    ].filter(Boolean);
    const duplicates = selected.filter((item, index) => selected.indexOf(item) !== index);
    return [...new Set(duplicates)];
  };

  const mainDuplicates = getMainDuplicates();
  const sprintDuplicates = getSprintDuplicates();
  const hasMainDuplicates = mainDuplicates.length > 0;
  const hasSprintDuplicates = sprintDuplicates.length > 0;

  /**
   * Handle race selection change
   * @param {Event} e - Change event
   */
  const onChangeSimple = (e) => {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));

    if (name === "raceId") {
      const r = races.find((r) => r.id === value);
      setRace(r ?? null);
      // reset selezioni
      setForm((f) => ({
        ...f,
        raceId: value,
        P1: null,
        P2: null,
        P3: null,
        jolly: null,
        jolly2: null,
        sprintP1: null,
        sprintP2: null,
        sprintP3: null,
        sprintJolly: null,
      }));
      setIsEditMode(false);
      setTouched(false);
      setInlineError(null);
    }
  };

  /**
   * Handle driver selection changes
   * @param {Object} sel - Selected option
   * @param {string} field - Form field name
   */
  const onSelectChange = (sel, field) => {
    setForm((f) => ({ ...f, [field]: sel }));
    if (touched && !sel) setTouched(true); // Maintain feedback if already touched
  };

  /**
   * Pre-fill form if existing submission found
   */
  useEffect(() => {
    const { userId, raceId } = form;
    if (!userId || !raceId) {
      setIsEditMode(false);
      setExistingJolly2(false);
      return;
    }

    let active = true; // a slower read for a previous race must not fill this one
    (async () => {
      const snap = await getDoc(doc(db, "races", raceId, "submissions", userId));
      if (!active) return;
      if (!snap.exists()) {
        setIsEditMode(false);
        setExistingJolly2(false);
        return;
      }
      const d = snap.data();
      const opt = (v) => findOptionOrCreate(driverOpts, v, getDriverLogo);

      // Track if existing submission had jolly2
      const hadJolly2 = Boolean(d.mainJolly2);
      setExistingJolly2(hadJolly2);

      setForm((f) => ({
        ...f,
        P1: opt(d.mainP1),
        P2: opt(d.mainP2),
        P3: opt(d.mainP3),
        jolly: opt(d.mainJolly),
        jolly2: opt(d.mainJolly2),
        sprintP1: opt(d.sprintP1),
        sprintP2: opt(d.sprintP2),
        sprintP3: opt(d.sprintP3),
        sprintJolly: opt(d.sprintJolly),
      }));
      setIsEditMode(true);
    })().catch(error);
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.userId, form.raceId]);

  /**
   * Validate formation before submission. Each error is returned as a
   * bilingual `{ it, en }` entry so it can be rendered in both Italian and
   * English near the submit buttons (where mobile users will actually see it).
   * @param {string} mode - Submission mode ("main" or "sprint")
   * @param {number} timestamp - Current timestamp
   * @returns {Array<{it:string,en:string}>} Bilingual validation errors
   */
  const validate = (mode, timestamp) => {
    const err = [];
    if (!form.userId || !form.raceId) err.push(bilingual("errors.incompleteForm"));

    // Use helper to get late window info with shared timestamp
    const lateInfo = getLateWindowInfo(mode, race, timestamp);

    if (mode === "main") {
      if (race.cancelledMain) {
        err.push(bilingual("errors.raceCancelled"));
        return err;
      }

      // Allow if: deadline open OR in late window AND hasn't used it yet
      if (!lateInfo.isOpen && !lateInfo.isInLateWindow) {
        err.push(bilingual("errors.deadlineClosed"));
      } else if (lateInfo.isInLateWindow && userUsedLateSubmission) {
        err.push(bilingual("errors.lateSubmissionUsed"));
      }

      if (!fullMain) err.push(bilingual("errors.incompleteForm"));
      if (hasMainDuplicates)
        err.push(bilingualWithSuffix("formations.duplicateWarning", mainDuplicates.join(", ")));
    } else {
      // SPRINT
      if (!isSprintRace) err.push(bilingual("errors.incompleteForm"));

      if (race.cancelledSprint) {
        err.push(bilingual("errors.raceCancelled"));
        return err;
      }

      if (!lateInfo.isOpen && !lateInfo.isInLateWindow) {
        err.push(bilingual("errors.deadlineClosed"));
      } else if (lateInfo.isInLateWindow && userUsedLateSubmission) {
        err.push(bilingual("errors.lateSubmissionUsed"));
      }

      if (!fullSpr) err.push(bilingual("errors.incompleteForm"));
      if (hasSprintDuplicates)
        err.push(bilingualWithSuffix("formations.duplicateWarning", sprintDuplicates.join(", ")));
    }
    return err;
  };

  /**
   * Handle form submission
   * @param {Event} e - Form submit event
   */
  const save = async (e) => {
    e.preventDefault();
    setFlash(null);
    setInlineError(null);
    setTouched(true);
    const mode = savingMode;
    if (!mode || !race) return;

    // Capture timestamp ONCE to avoid race conditions
    const timestamp = Date.now();

    // Validate with the same timestamp
    const errs = validate(mode, timestamp);
    if (errs.length) {
      setInlineError(errs);
      // Scroll the error into view — buttons sit at the bottom of the form
      // so this lands the alert just above them on mobile too.
      requestAnimationFrame(() => {
        document
          .getElementById("formation-inline-error")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return;
    }

    // Get late window info with the same timestamp
    const lateInfo = getLateWindowInfo(mode, race, timestamp);

    // If in late window and hasn't used it yet → show modal
    if (lateInfo.isInLateWindow && !userUsedLateSubmission && !isEditMode) {
      setCurrentLateMode(mode);
      setShowLateModal(true);
      return;
    }

    // Proceed with save
    await performSave(mode, lateInfo.isInLateWindow);
  };

  /**
   * Perform the actual save operation
   * @param {string} mode - Submission mode ("main" or "sprint")
   * @param {boolean} isLate - Whether this is a late submission
   */
  const performSave = async (mode, isLate = false) => {
    const me = ranking.find((u) => u.id === form.userId);
    const payload = {
      userId: form.userId,
      user: me?.name ?? "",
    };

    if (mode === "main") {
      Object.assign(payload, {
        mainP1: form.P1.value,
        mainP2: form.P2.value,
        mainP3: form.P3.value,
        mainJolly: form.jolly.value,
        // Removing the double joker must delete the field, otherwise the merge
        // keeps the old value (and the joker would be refunded while still in use)
        mainJolly2: form.jolly2 ? form.jolly2.value : deleteField(),
      });
    } else {
      Object.assign(payload, {
        sprintP1: form.sprintP1.value,
        sprintP2: form.sprintP2.value,
        sprintP3: form.sprintP3.value,
        sprintJolly: form.sprintJolly.value,
      });
    }

    // Track submission time for ordering (only on new submission, not edit)
    if (!isEditMode) {
      payload.submittedAt = Timestamp.now();
    }

    // Aggiungi flag late submission se necessario
    // The late penalty applies only to the race it was submitted late for
    if (isLate && mode === "main") {
      payload.isLate = true;
      payload.latePenalty = TIME_CONSTANTS.LATE_SUBMISSION_PENALTY;
    } else if (isLate) {
      payload.isLateSprint = true;
      payload.latePenaltySprint = TIME_CONSTANTS.LATE_SUBMISSION_PENALTY;
    }

    try {
      // Submission, late flag and double joker are saved together (one batch):
      // the security rules check the joker against the saved submission.
      const subRef = doc(db, "races", form.raceId, "submissions", form.userId);
      const rankRef = doc(db, "ranking", form.userId);
      const batch = writeBatch(db);
      batch.set(subRef, payload, { merge: true });

      // Ranking changes go in a single update: [fieldPath, value, ...]
      const rankUpdate = [];

      // Se late submission, marca utente come "ha usato"
      if (isLate) {
        rankUpdate.push("usedLateSubmission", true);
      }

      // Gestione jolly2 - ledger ranking.jolly2Races = { raceId: true }
      let jollyChange = 0;
      if (mode === "main") {
        const hasJolly2Now = Boolean(form.jolly2);
        const hadJolly2Before = existingJolly2;
        const jollyRace = new FieldPath("jolly2Races", form.raceId);

        if (hasJolly2Now && !hadJolly2Before) {
          // Adding jolly2 → spend a joker for this race
          rankUpdate.push(jollyRace, true, "jolly", increment(-1), "jollyRaceId", form.raceId);
          jollyChange = -1;
        } else if (!hasJolly2Now && hadJolly2Before) {
          // Removing jolly2 → refund the joker spent for this race. Lineups
          // saved before the ledger existed have no entry: plain refund.
          const rankSnap = await getDoc(rankRef);
          if (rankSnap.data()?.jolly2Races?.[form.raceId]) {
            rankUpdate.push(jollyRace, deleteField(), "jolly", increment(1), "jollyRaceId", form.raceId);
          } else {
            rankUpdate.push("jolly", increment(1), "jollyRaceId", form.raceId);
          }
          jollyChange = 1;
        }
      }

      if (rankUpdate.length > 0) {
        const [firstField, firstValue, ...rest] = rankUpdate;
        batch.update(rankRef, firstField, firstValue, ...rest);
      }

      await batch.commit();
      // Home reads the lineup from the warm-up cache: keep it current
      put(submissionKey(form.raceId, form.userId), { ...(peek(submissionKey(form.raceId, form.userId)) || {}), ...payload });

      if (isLate) setUserUsedLateSubmission(true);
      if (mode === "main") {
        setUserJolly((p) => p + jollyChange);
        setExistingJolly2(Boolean(form.jolly2));
      }

      setSavingMode(null);
      setShowLateModal(false);
      setCurrentLateMode(null);
      setTouched(false);
      setIsEditMode(true); // the next save is an edit
      // The save is done: the "locked in" moment only celebrates it (it covers
      // the page wherever it is scrolled, and closes by itself or on tap)
      const picks = mode === "main"
        ? [form.P1?.value, form.P2?.value, form.P3?.value]
        : [form.sprintP1?.value, form.sprintP2?.value, form.sprintP3?.value];
      setLockedIn({ picks, mode, isLate, raceName: race?.name || "" });
    } catch (err) {
      error(err);
      setFlash({ type: "danger", msg: `❌ ${t("common.error")}: ${err.message}` });
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Handler conferma modal late
  const handleConfirmLateSubmission = () => {
    performSave(currentLateMode, true);
  };

  /* ─────────────── UI stato busy / errori permessi ─────────────── */
  if (busy) return <SpinnerScreen />;
  if (permError) return <PermError />;
  // No open or upcoming race (season over): a message instead of an empty form
  if (!races.length && !loadFailed) return <SeasonOver />;

  /* ─────────────── helpers UI ─────────────── */
  const DeadlineBadgeLocal = ({ open }) =>
    open ? (
      <StatusPill tone="positive" label={t("status.open")} />
    ) : (
      <StatusPill tone="neutral" icon="lock" label={t("status.closed")} />
    );

  const isDoubleRace = Boolean(race) && races.length > 0 && race.round === Math.max(...races.map((r) => r.round));

  /* ─────────────────────────────── JSX ───────────────────────────── */
  return (
    <div className="fx lineup-page">
      <Row className="g-3 g-lg-4 align-items-start">
        {/* ---------- FORM ---------- */}
        <Col xs={12} lg={6}>
          <div className="fx-card lineup-card">
              {flash && (
                <Alert variant={flash.type} dismissible onClose={() => setFlash(null)}>
                  {flash.msg}
                </Alert>
              )}

              {/* Submit unico, ma savingMode viene impostato dal bottone */}
              <Form onSubmit={save}>
                {/* Gara */}
                <div className="lineup-race">
                  <label className="fx-eyebrow" htmlFor="lineup-race-select">{t("formations.selectRace")}</label>
                  <Form.Select id="lineup-race-select" className="lineup-race-select" name="raceId" value={form.raceId} onChange={onChangeSimple} required aria-label={t("a11y.selectRaceLineup")}>
                    <option value="">{t("formations.selectRace")}</option>
                    {races.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.round}. {r.name}
                      </option>
                    ))}
                  </Form.Select>
                </div>

                {/* Jolly and double points */}
                <div className="lineup-meta">
                  {form.userId && (
                    <StatusPill tone="joker" icon="star" label={t("status.jokers", { count: userJolly })} title={t("formations.jokersAvailable")} />
                  )}
                  {isDoubleRace && (
                    <StatusPill
                      tone="info"
                      label={`${t("status.double")} ${t("status.doublePoints").toLowerCase()}`}
                      title={t("formations.doublePointsRace")}
                    />
                  )}
                </div>

                {/* Cancelled race alert */}
                {race?.cancelledMain && (
                  <Alert variant="danger" className="py-2 d-flex align-items-center gap-2">
                    <span>⛔</span>
                    <span><strong>{t("errors.raceCancelled")}</strong></span>
                  </Alert>
                )}

                {/* Render sections dynamically: show the one with the closest open deadline first */}
                {race && (() => {
                  // Sprint section shows first if sprint is open and its deadline is before main
                  const showSprintFirst = isSprintRace && sprOpen && (!mainOpen || sprMs < qualiMs);

                  const mainSection = (
                    <section className="lineup-section">
                      <SectionHeader title={t("formations.mainRace")} open={mainOpen} deadlineMs={qualiMs} accentColor={colors.accent} />

                      {hasMainDuplicates && touched && (
                        <Alert variant="warning" className="py-2 small">
                          ⚠️ {t("formations.duplicateWarning")}: <strong>{mainDuplicates.join(", ")}</strong>
                        </Alert>
                      )}

                      {["P1", "P2", "P3"].map((l) => (
                        <DriverSelect
                          t={t}
                          key={l}
                          label={l}
                          field={l}
                          required
                          disabled={!mainOpen}
                          form={form}
                          onSelectChange={onSelectChange}
                          touched={touched}
                          driverOpts={driverOpts}
                        />
                      ))}
                      <DriverSelect
                          t={t}
                        label="Jolly"
                        field="jolly"
                        required
                        disabled={!mainOpen}
                        form={form}
                        onSelectChange={onSelectChange}
                        touched={touched}
                        driverOpts={driverOpts}
                      />
                      {(userJolly > 0 || existingJolly2) && (
                        <DriverSelect
                          t={t}
                          label="Jolly 2"
                          field="jolly2"
                          clearable
                          disabled={!mainOpen}
                          form={form}
                          onSelectChange={onSelectChange}
                          touched={touched}
                          driverOpts={driverOpts}
                          helpText={existingJolly2 && !form.jolly2 ? t("formations.jolly2RefundHint") : t("formations.jolly2Hint")}
                        />
                      )}
                    </section>
                  );

                  const sprintSection = isSprintRace ? (
                    <section className="lineup-section">
                      <SectionHeader title={t("formations.sprintOptional")} open={sprOpen} deadlineMs={sprMs} accentColor={colors.accent} />

                      {hasSprintDuplicates && touched && (
                        <Alert variant="warning" className="py-2 small">
                          ⚠️ {t("formations.duplicateWarning")}: <strong>{sprintDuplicates.join(", ")}</strong>
                        </Alert>
                      )}

                      {["sprintP1", "sprintP2", "sprintP3", "sprintJolly"].map((f) => (
                        <DriverSelect
                          t={t}
                          key={f}
                          label={f === "sprintJolly" ? "Jolly SP" : f.replace("sprintP", "SP")}
                          field={f}
                          clearable
                          disabled={!sprOpen}
                          form={form}
                          onSelectChange={onSelectChange}
                          touched={touched}
                          driverOpts={driverOpts}
                        />
                      ))}
                    </section>
                  ) : null;

                  return showSprintFirst ? <>{sprintSection}{mainSection}</> : <>{mainSection}{sprintSection}</>;
                })()}

                {/* Inline bilingual validation error — anchored right above
                    the buttons so it remains visible on mobile, where the
                    submit row is at the bottom of the screen. */}
                {inlineError && inlineError.length > 0 && (
                  <Alert
                    id="formation-inline-error"
                    variant="danger"
                    dismissible
                    onClose={() => setInlineError(null)}
                    className="mt-3 mb-0"
                    role="alert"
                    aria-live="assertive"
                  >
                    {inlineError.map((e, i) => (
                      <div key={i} className={i > 0 ? "mt-2" : ""}>
                        <div>
                          <span className="me-2" aria-hidden="true">🇮🇹</span>
                          {e.it}
                        </div>
                        <div>
                          <span className="me-2" aria-hidden="true">🇬🇧</span>
                          {e.en}
                        </div>
                      </div>
                    ))}
                  </Alert>
                )}

                {/* BOTTONI */}
                {!online && <p className="lineup-offline-hint" role="status">{t("status.offlineHint")}</p>}
                <div className="lineup-actions">
                  <Button
                    variant="danger"
                    className="lineup-btn"
                    type="submit"
                    formNoValidate
                    disabled={disabledMain}
                    onClick={() => setSavingMode("main")}
                    aria-label={isEditMode ? "Edit main race formation" : "Save main race formation"}
                  >
                    {isEditMode ? t("formations.editMain") : t("formations.save")}
                  </Button>
                  {isSprintRace && (
                    <Button
                      variant="outline-danger"
                      className="lineup-btn"
                      type="submit"
                      formNoValidate
                      disabled={disabledSprint}
                      onClick={() => setSavingMode("sprint")}
                      aria-label={isEditMode ? "Edit sprint formation" : "Save sprint formation"}
                    >
                      {isEditMode ? t("formations.editSprint") : t("formations.saveSprint")}
                    </Button>
                  )}
                </div>
              </Form>
          </div>
        </Col>

        {/* ---------- LISTA FORMAZIONI ---------- */}
        <Col xs={12} lg={6}>
          {race && <RaceHistoryCard race={race} showOfficialResults={false} showPoints={false} compact={true} cardsOnly currentUserId={user?.uid} reactive />}
        </Col>
      </Row>

      {/* Modal conferma late submission */}
      <Modal show={showLateModal} onHide={() => {
        setShowLateModal(false);
        setSavingMode(null);
        setCurrentLateMode(null);
      }}>
        <Modal.Header closeButton>
          <Modal.Title>⚠️ {t("formations.lateSubmission")}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Alert variant="warning">
            <strong>{t("common.warning")}!</strong>
            <br />
            {t("formations.lateWarning")}.
            <br /><br />
            <strong>{t("formations.latePenalty")}</strong>
          </Alert>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => {
            setShowLateModal(false);
            setSavingMode(null);
            setCurrentLateMode(null);
          }} aria-label={t("a11y.cancelLate")}>
            {t("common.cancel")}
          </Button>
          <Button variant="warning" onClick={handleConfirmLateSubmission} aria-label={t("a11y.confirmLate")}>
            {t("formations.lateConfirm")}
          </Button>
        </Modal.Footer>
      </Modal>

      <LineupLockedIn
        open={lockedIn != null}
        picks={lockedIn?.picks}
        title={lockedIn?.mode === "sprint" ? t("motion.sprintLockedIn") : t("motion.lockedIn")}
        subtitle={[lockedIn?.raceName, lockedIn?.isLate && `${t("motion.lateNote")} · ${t("formations.latePenalty")}`].filter(Boolean).join(" · ")}
        hint={t("motion.tapToClose")}
        onClose={closeLockedIn}
      />
    </div>
  );

  /* ─────────────── componenti ausiliari inline ─────────────── */
  function SpinnerScreen() {
    return (
      <Container className="py-5 text-center">
        <LogoLoader label={t("common.loading")} />
      </Container>
    );
  }
  function PermError() {
    return (
      <Container className="py-5">
        <Alert variant="danger">{t("errors.permissionDenied")}</Alert>
      </Container>
    );
  }
  function SeasonOver() {
    return (
      <div className="fx lineup-page">
        <div className="fx-card lineup-card lineup-season-over">
          <h2 className="lineup-season-over-title">{t("formations.seasonOverTitle")}</h2>
          <p className="lineup-season-over-text">{t("formations.seasonOverText")}</p>
          <Link to="/" className="btn btn-danger">{t("formations.seasonOverCta")}</Link>
        </div>
      </div>
    );
  }

  function SectionHeader({ title, open, deadlineMs }) {
    return (
      <>
        <div className="lineup-section-head">
          <span className="lineup-section-title">{title}</span>
          <DeadlineBadgeLocal open={open} />
        </div>
        <div className="lineup-section-deadline">
          {t("formations.submitBy")}{" "}
          {new Date(deadlineMs).toLocaleDateString(dateLocale, { weekday: "short", day: "numeric", month: "long", timeZone: timezone })}
          {" · "}
          {new Date(deadlineMs).toLocaleTimeString(dateLocale, { hour: "2-digit", minute: "2-digit", timeZone: timezone })}
        </div>
      </>
    );
  }



}

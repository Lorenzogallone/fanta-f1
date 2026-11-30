/**
 * @file CalendarManager.jsx
 * @description Admin › Calendario: race list; tapping a race opens the race
 * sheet: name and dates (saving shows the round reordering first, L2), the
 * race photo (its own step), «Annulla gara» / «Ripristina gara» and the same
 * for the sprint (L2). Fields edited by hand are added to the race's `locked`
 * list, so the sync won't overwrite them. `round` is only the display order.
 * The sync is in Avanzate › Sync calendario, deleting a race in Avanzate ›
 * Elimina gara. ICS import and manual «Aggiungi gara» are gone (D2, D4): the
 * sync creates races.
 */

import React, { useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Form } from "react-bootstrap";
import {
  doc,
  updateDoc,
  writeBatch,
  Timestamp,
  arrayUnion } from "firebase/firestore";
import { db } from "../../services/firebase";
import { useLanguage } from "../../hooks/useLanguage";
import { StatusPill } from "../../components/status";
import RacePhotoEditor from "./RacePhotoEditor";
import "../../styles/racephoto.css";
import {
  AdminList, AdminNote, AdminRow, AdminSheet, BusyButton, ConfirmStep, SectionTitle } from "./ui/AdminUi";
import { useAdminDates } from "./ui/dates";
import { useAdminAction } from "./ui/feedback";
import { useRacePills } from "./ui/racePills";
import LogoLoader from "../../components/LogoLoader";

/** Seconds of a Timestamp/Date (null if missing), to detect edited fields */
const toSec = (v) => {
  if (!v) return null;
  if (typeof v.seconds === "number") return v.seconds;
  return Math.floor(new Date(v).getTime() / 1000);
};

const tsToLocal = (ts) => {
  if (!ts) return "";
  const d = new Date(ts.seconds * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function CalendarManager({ races, loading, onDataChange }) {
  const { t } = useLanguage();
  const { short, dateTime } = useAdminDates();
  const { busy, run } = useAdminAction();
  const racePills = useRacePills();

  // Sheet: the race + step ("form" | "preview" | "photo" | "cancel-main" | "cancel-sprint" | "restore-main" | "restore-sprint")
  const [editingRace, setEditingRace] = useState(null);
  const [step, setStep] = useState("form");
  const [formError, setFormError] = useState(null);
  const [editFormData, setEditFormData] = useState({
    name: "", raceDateTimeUTC: "", qualiDateTimeUTC: "",
    sprintQualiDateTimeUTC: "", sprintDateTimeUTC: "" });
  const [showSprintFields, setShowSprintFields] = useState(false);

  // ─── Preview data (round reordering by the new date) ───
  const previewData = useMemo(() => {
    if (step !== "preview" || !editingRace || !editFormData.raceDateTimeUTC) return null;
    const newRaceDate = new Date(editFormData.raceDateTimeUTC);
    if (isNaN(newRaceDate.getTime())) return null;

    const updated = races.map((r) => ({
      ...r,
      name: r.id === editingRace.id ? (editFormData.name || r.name) : r.name,
      _newRaceMs: r.id === editingRace.id ? newRaceDate.getTime() : (r.raceUTC ? r.raceUTC.seconds * 1000 : 0) }));
    updated.sort((a, b) => a._newRaceMs - b._newRaceMs);
    return updated.map((r, i) => ({
      id: r.id,
      name: r.name,
      oldRound: r.round,
      newRound: i + 1,
      raceDate: r.id === editingRace.id ? dateTime(newRaceDate) : dateTime(r.raceUTC),
      isEdited: r.id === editingRace.id,
      changed: r.round !== i + 1 || r.id === editingRace.id }));
  }, [step, editingRace, editFormData.raceDateTimeUTC, editFormData.name, races, dateTime]);

  // ─── Edit Race ───
  const handleEditRace = (race) => {
    setEditingRace(race);
    setShowSprintFields(Boolean(race.qualiSprintUTC));
    setEditFormData({
      name: race.name,
      raceDateTimeUTC: tsToLocal(race.raceUTC),
      qualiDateTimeUTC: tsToLocal(race.qualiUTC),
      sprintQualiDateTimeUTC: tsToLocal(race.qualiSprintUTC),
      sprintDateTimeUTC: tsToLocal(race.sprintUTC) });
    setFormError(null);
    setStep("form");
  };
  const closeSheet = () => setEditingRace(null);

  // L2: cancel main race / sprint
  const confirmCancelRace = async (cancelType) => {
    if (!editingRace || !cancelType) return;
    const updates = cancelType === "main" ? { cancelledMain: true } : { cancelledSprint: true };
    const result = await run("state", async () => {
      await updateDoc(doc(db, "races", editingRace.id), updates);
    }, { success: t("admin.raceUpdated") });
    if (!result.ok) return;
    await onDataChange();
    setEditingRace((prev) => ({ ...prev, ...updates }));
    setStep("form");
  };

  // L2: restore main race / sprint
  const handleRestoreRace = async (type) => {
    if (!editingRace) return;
    const updates = type === "main" ? { cancelledMain: false } : { cancelledSprint: false };
    const result = await run("state", async () => {
      await updateDoc(doc(db, "races", editingRace.id), updates);
    }, { success: t("admin.raceUpdated") });
    if (!result.ok) return;
    await onDataChange();
    setEditingRace((prev) => ({ ...prev, ...updates }));
    setStep("form");
  };

  const handleShowPreview = () => {
    if (!editFormData.name || !editFormData.raceDateTimeUTC || !editFormData.qualiDateTimeUTC) {
      setFormError(t("errors.incompleteForm"));
      return;
    }
    setFormError(null);
    setStep("preview");
  };

  const handleConfirmSave = async () => {
    if (!editingRace) return;
    const result = await run("save", async () => {
      const newRaceDate = new Date(editFormData.raceDateTimeUTC);
      const newQualiDate = new Date(editFormData.qualiDateTimeUTC);
      const newSprintQualiDate = editFormData.sprintQualiDateTimeUTC ? new Date(editFormData.sprintQualiDateTimeUTC) : null;
      const newSprintDate = editFormData.sprintDateTimeUTC ? new Date(editFormData.sprintDateTimeUTC) : null;

      const allRaces = races.map((r) => ({
        ...r, _sortMs: r.id === editingRace.id ? newRaceDate.getTime() : (r.raceUTC ? r.raceUTC.seconds * 1000 : 0) }));
      allRaces.sort((a, b) => a._sortMs - b._sortMs);
      const newRounds = {};
      allRaces.forEach((r, i) => { newRounds[r.id] = i + 1; });

      const batch = writeBatch(db);
      const raceUpdates = {
        name: editFormData.name,
        raceUTC: Timestamp.fromDate(newRaceDate),
        qualiUTC: Timestamp.fromDate(newQualiDate),
        round: newRounds[editingRace.id] };
      if (showSprintFields && newSprintQualiDate) raceUpdates.qualiSprintUTC = Timestamp.fromDate(newSprintQualiDate);
      else if (!showSprintFields || !newSprintQualiDate) raceUpdates.qualiSprintUTC = null;
      if (showSprintFields && newSprintDate) raceUpdates.sprintUTC = Timestamp.fromDate(newSprintDate);
      else if (!showSprintFields || !newSprintDate) raceUpdates.sprintUTC = null;

      // Fields changed by hand are locked: the sync won't overwrite them
      const editedFields = [];
      if (raceUpdates.name !== editingRace.name) editedFields.push("name");
      for (const f of ["raceUTC", "qualiUTC", "qualiSprintUTC", "sprintUTC"]) {
        if (toSec(raceUpdates[f]) !== toSec(editingRace[f])) editedFields.push(f);
      }
      if (editedFields.length) raceUpdates.locked = arrayUnion(...editedFields);

      batch.update(doc(db, "races", editingRace.id), raceUpdates);
      for (const r of races) {
        if (r.id !== editingRace.id && r.round !== newRounds[r.id]) {
          batch.update(doc(db, "races", r.id), { round: newRounds[r.id] });
        }
      }
      await batch.commit();
    }, { success: t("admin.raceUpdated") });
    if (!result.ok) return;
    closeSheet();
    await onDataChange();
  };

  if (loading && races.length === 0) {
    return <div className="text-center py-5"><LogoLoader /></div>;
  }

  const now = Date.now();
  const hasResults = Boolean(editingRace?.officialResults);
  const sprintShown = Boolean(editingRace?.qualiSprintUTC || showSprintFields);
  // Same rule as the save below: the sprint stays only with its quali date filled
  const hadSprint = Boolean(editingRace?.qualiSprintUTC);
  const willHaveSprint = showSprintFields && Boolean(editFormData.sprintQualiDateTimeUTC);
  const field = (key, label, { required, disabled, hint } = {}) => (
    <Form.Group className="mb-3" controlId={`admin-race-${key}`}>
      <Form.Label className="admin-label">{label}{required && <span aria-hidden="true"> *</span>}</Form.Label>
      <Form.Control
        type={key === "name" ? "text" : "datetime-local"}
        value={editFormData[key]}
        onChange={(e) => setEditFormData({ ...editFormData, [key]: e.target.value })}
        required={required}
        disabled={disabled}
      />
      {hint && <Form.Text className="admin-hint">{hint}</Form.Text>}
    </Form.Group>
  );

  const confirmTexts = {
    "cancel-main": { title: t("adminHub.cancelRace"), text: t("admin.cancelRaceWarning"), verb: t("adminHub.cancelRaceVerb", { name: editingRace?.name }), run: () => confirmCancelRace("main") },
    "cancel-sprint": { title: t("adminHub.cancelSprint"), text: t("admin.cancelSprintWarning"), verb: t("adminHub.cancelSprintVerb", { name: editingRace?.name }), run: () => confirmCancelRace("sprint") },
    "restore-main": { title: t("adminHub.restoreRace"), text: t("adminHub.restoreRaceText"), verb: t("adminHub.restoreRaceVerb", { name: editingRace?.name }), run: () => handleRestoreRace("main") },
    "restore-sprint": { title: t("adminHub.restoreSprint"), text: t("adminHub.restoreSprintText"), verb: t("adminHub.restoreSprintVerb", { name: editingRace?.name }), run: () => handleRestoreRace("sprint") } };

  return (
    <>
      <SectionTitle action={<StatusPill tone="neutral" label={String(races.length)} ariaLabel={t("admin.racesCount")} />}>
        {t("admin.raceCalendar")}
      </SectionTitle>

      {races.length === 0 ? (
        <AdminNote>{t("leaderboard.noData")}</AdminNote>
      ) : (
        <AdminList label={t("admin.raceCalendar")}>
          {races.map((r) => {
            const started = r.raceUTC && r.raceUTC.seconds * 1000 <= now;
            return (
              <AdminRow
                key={r.id}
                title={<><span className="admin-round">R{r.round}</span>{r.name}</>}
                onClick={() => handleEditRace(r)}
                chevron
                muted={r.cancelledMain}
                meta={
                  <>
                    <span className="admin-row-sub">{short(r.raceUTC)}</span>
                    {racePills(r).map(({ key, ...p }) => <StatusPill key={key} compact {...p} />)}
                  </>
                }
                trailing={
                  r.officialResults ? <StatusPill compact tone="positive" icon="check" label={t("status.calculated")} />
                    : started && !r.cancelledMain ? <StatusPill compact tone="warning" label={t("status.toCalculate")} />
                      : null
                }
              />
            );
          })}
        </AdminList>
      )}

      {/* ── Race sheet ── */}
      <AdminSheet
        show={Boolean(editingRace)}
        onHide={closeSheet}
        busy={Boolean(busy)}
        title={step === "photo" ? t("admin.racePhoto") : t("admin.editRace")}
        subtitle={editingRace ? `R${editingRace.round} · ${editingRace.name}` : null}
        footer={step === "form" && editingRace ? (
          <div className="admin-actions">
            {formError && <p className="admin-form-error" role="alert">{formError}</p>}
            <BusyButton className="w-100" onClick={handleShowPreview} disabled={editingRace.cancelledMain}>
              {t("common.save")}
            </BusyButton>
            {!editingRace.cancelledMain ? (
              <BusyButton danger className="w-100" onClick={() => setStep("cancel-main")}>{t("adminHub.cancelRace")}</BusyButton>
            ) : (
              <BusyButton variant="outline-secondary" className="w-100" onClick={() => setStep("restore-main")}>{t("adminHub.restoreRace")}</BusyButton>
            )}
            {sprintShown && (!editingRace.cancelledSprint ? (
              <BusyButton danger className="w-100" onClick={() => setStep("cancel-sprint")}>{t("adminHub.cancelSprint")}</BusyButton>
            ) : (
              <BusyButton variant="outline-secondary" className="w-100" onClick={() => setStep("restore-sprint")}>{t("adminHub.restoreSprint")}</BusyButton>
            ))}
          </div>
        ) : step === "photo" ? (
          <div className="admin-actions">
            <BusyButton variant="outline-secondary" className="w-100" onClick={() => setStep("form")}>{t("common.back")}</BusyButton>
          </div>
        ) : null}
      >
        {editingRace && step === "form" && (
          <Form onSubmit={(e) => { e.preventDefault(); handleShowPreview(); }}>
            {racePills(editingRace).length > 0 && (
              <div className="admin-pills mb-3">
                {racePills(editingRace).map(({ key, ...p }) => <StatusPill key={key} {...p} />)}
              </div>
            )}

            <AdminList className="mb-3">
              <AdminRow title={t("admin.racePhoto")} onClick={() => setStep("photo")} chevron />
            </AdminList>

            {hasResults && <AdminNote>{t("admin.datesLockedHint")}</AdminNote>}
            {field("name", t("admin.raceName"), { required: true })}
            {field("raceDateTimeUTC", t("admin.raceDateTimeUTC"), { required: true, disabled: hasResults })}
            {field("qualiDateTimeUTC", t("admin.qualiDateTimeUTC"), { required: true, disabled: hasResults, hint: t("admin.qualiDeadlineHint") })}

            {!showSprintFields ? (
              <BusyButton variant="outline-secondary" className="w-100 mb-3" disabled={hasResults} onClick={() => setShowSprintFields(true)}>
                {t("admin.addSprint")}
              </BusyButton>
            ) : (
              <>
                <div className="admin-group-head">
                  <span className="admin-label mb-0">{t("status.sprint")}</span>
                  {/* Like the dates: a calculated race keeps its weekend format */}
                  <BusyButton danger disabled={hasResults} onClick={() => {
                    setShowSprintFields(false);
                    setEditFormData({ ...editFormData, sprintQualiDateTimeUTC: "", sprintDateTimeUTC: "" });
                  }}>{t("admin.removeSprint")}</BusyButton>
                </div>
                {field("sprintQualiDateTimeUTC", t("admin.sprintQualiDateTimeUTC"), { disabled: hasResults })}
                {field("sprintDateTimeUTC", t("admin.sprintDateTimeUTC"), { disabled: hasResults })}
              </>
            )}
          </Form>
        )}

        {editingRace && step === "photo" && <RacePhotoEditor race={editingRace} />}

        {editingRace && step === "preview" && (
          <ConfirmStep
            title={t("admin.previewChanges")}
            summary={
              <>
                <AdminNote>{t("f1Sync.editLocksHint")}</AdminNote>
                <dl className="admin-summary">
                  <div className="admin-summary-row">
                    <dt>{t("admin.raceName")}</dt>
                    <dd>{editFormData.name}{editFormData.name !== editingRace.name && <> <StatusPill compact tone="info" label={t("admin.nameChanged")} /></>}</dd>
                  </div>
                  <div className="admin-summary-row">
                    <dt>{t("admin.raceDateTimeUTC")}</dt>
                    <dd>{dateTime(editingRace.raceUTC)} → {dateTime(new Date(editFormData.raceDateTimeUTC))}</dd>
                  </div>
                  <div className="admin-summary-row">
                    <dt>{t("admin.qualiDateTimeUTC")}</dt>
                    <dd>{dateTime(editingRace.qualiUTC)} → {dateTime(new Date(editFormData.qualiDateTimeUTC))}</dd>
                  </div>
                  {(hadSprint || willHaveSprint) && (
                    <div className="admin-summary-row">
                      <dt>{t("status.sprint")}</dt>
                      <dd>
                        {!hadSprint ? <StatusPill compact tone="info" label={t("adminHub.sprintAdded")} />
                          : !willHaveSprint ? <StatusPill compact tone="negative" label={t("adminHub.sprintRemoved")} />
                            : null}
                        {willHaveSprint && <> {dateTime(new Date(editFormData.sprintDateTimeUTC || editFormData.sprintQualiDateTimeUTC))}</>}
                      </dd>
                    </div>
                  )}
                </dl>
                {previewData && previewData.some((r) => r.changed && !r.isEdited) ? (
                  <>
                    <AdminNote>{t("admin.roundReorderPreview")}</AdminNote>
                    <AdminList>
                      {previewData.filter((r) => r.changed).map((r) => (
                        <AdminRow
                          key={r.id}
                          title={<>{r.oldRound !== r.newRound ? <span className="admin-round">R{r.oldRound} → R{r.newRound}</span> : <span className="admin-round">R{r.newRound}</span>}{r.name}</>}
                          meta={<span className="admin-row-sub">{r.raceDate}</span>}
                          trailing={r.isEdited
                            ? <StatusPill compact tone="positive" label={t("admin.edited")} />
                            : <StatusPill compact tone="warning" label={t("admin.shifted")} />}
                        />
                      ))}
                    </AdminList>
                  </>
                ) : (
                  <AdminNote>{t("admin.noRoundChanges")}</AdminNote>
                )}
              </>
            }
            verb={t("adminHub.saveRaceVerb", { round: editingRace.round })}
            busy={busy === "save"}
            onConfirm={handleConfirmSave}
            onBack={() => setStep("form")}
          />
        )}

        {editingRace && confirmTexts[step] && (
          <ConfirmStep
            title={confirmTexts[step].title}
            summary={<p>{confirmTexts[step].text}</p>}
            verb={confirmTexts[step].verb}
            busy={busy === "state"}
            onConfirm={confirmTexts[step].run}
            onBack={() => setStep("form")}
          />
        )}
      </AdminSheet>
    </>
  );
}

CalendarManager.propTypes = {
  races: PropTypes.arrayOf(PropTypes.object).isRequired,
  loading: PropTypes.bool,
  onDataChange: PropTypes.func.isRequired };

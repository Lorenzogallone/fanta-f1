/**
 * @file FormationsManager.jsx
 * @description Admin › Formazioni: race selector, then one row per player with
 * the lineup state (and the race points once calculated). Tapping a row opens
 * the lineup sheet: edit/add (late penalties, jolly 2), delete. Saving and
 * deleting are L2: the confirmation replaces the sheet content.
 * ?race=<id> opens a given race (link from the «Gara corrente» card).
 */

import React, { useState, useEffect, useMemo, useRef } from "react";
import PropTypes from "prop-types";
import { Form } from "react-bootstrap";
import { useSearchParams } from "react-router-dom";
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  deleteField,
  FieldPath,
  Timestamp,
} from "firebase/firestore";
import Select from "react-select";
import { db } from "../../services/firebase";
import { useF1Data } from "../../hooks/useF1Data";
import { buildDriverOptions, findOptionOrCreate } from "../../utils/f1SelectOptions";
import { useLanguage } from "../../hooks/useLanguage";
import { error } from "../../utils/logger";
import { StatusDot, StatusPill, LatePill, Delta } from "../../components/status";
import {
  AdminList, AdminNote, AdminRow, AdminSheet, BusyButton, ConfirmStep, SectionTitle, SummaryList,
} from "./ui/AdminUi";
import { notifyError, useAdminAction } from "./ui/feedback";
import "../../styles/customSelect.css";
import LogoLoader from "../../components/LogoLoader";

const EMPTY_FORM = {
  mainP1: null, mainP2: null, mainP3: null,
  mainJolly: null, mainJolly2: null,
  sprintP1: null, sprintP2: null, sprintP3: null,
  sprintJolly: null,
};
const mainFields = ["mainP1", "mainP2", "mainP3", "mainJolly", "mainJolly2"];
const sprintFields = ["sprintP1", "sprintP2", "sprintP3", "sprintJolly"];

export default function FormationsManager({ participants, races, loading, onDataChange }) {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const { busy, run } = useAdminAction();
  // Admin can pick any active driver (reserves included)
  const { activeDrivers, getDriverTeam, getTeamLogo, getDriverLogo } = useF1Data();
  const driverOptions = useMemo(
    () => buildDriverOptions(activeDrivers, getDriverTeam, getTeamLogo),
    [activeDrivers, getDriverTeam, getTeamLogo]
  );

  const [selectedRace, setSelectedRace] = useState(null);
  const [submissions, setSubmissions] = useState({}); // userId → submission data
  const [loadingSubs, setLoadingSubs] = useState(false);

  // Sheet: editing user, the race and lineup state captured at open, step ("form" | "save" | "delete")
  const [editingUser, setEditingUser] = useState(null);
  const [sheetRace, setSheetRace] = useState(null);
  const [sheetHadLineup, setSheetHadLineup] = useState(false);
  const [step, setStep] = useState("form");
  const [formError, setFormError] = useState(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [isLateSubmission, setIsLateSubmission] = useState(false);
  const [isLateSprint, setIsLateSprint] = useState(false);

  // ?race= wins; otherwise the first race without results and not cancelled
  const requestedRaceId = searchParams.get("race");
  const defaultRace = useMemo(() => {
    return races.find((r) => r.id === requestedRaceId)
      || races.find((r) => !r.officialResults && !r.cancelledMain)
      || (races.length > 0 ? races[0] : null);
  }, [races, requestedRaceId]);

  useEffect(() => {
    if (!selectedRace && defaultRace) setSelectedRace(defaultRace);
  }, [defaultRace, selectedRace]);

  // Load all submissions when race changes
  useEffect(() => {
    if (!selectedRace) return;
    loadSubmissions(selectedRace);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRace]);

  // Race of the latest request: a slower response for a race no longer selected is dropped
  const latestRaceId = useRef(null);

  const loadSubmissions = async (race) => {
    if (!race) return;
    latestRaceId.current = race.id;
    const isCurrent = () => latestRaceId.current === race.id;
    setLoadingSubs(true);
    setSubmissions({});
    try {
      const results = {};
      const docs = await Promise.all(
        participants.map((p) => getDoc(doc(db, "races", race.id, "submissions", p.id)))
      );
      docs.forEach((d, i) => {
        if (d.exists()) {
          results[participants[i].id] = d.data();
        }
      });
      if (isCurrent()) setSubmissions(results);
    } catch (err) {
      error(err);
      if (isCurrent()) notifyError(`${t("calculate.errorLoadingSubmissions")}: ${err.message}`);
    } finally {
      if (isCurrent()) setLoadingSubs(false);
    }
  };

  const hasSprint = Boolean(sheetRace?.qualiSprintUTC);
  const findOpt = (name) => findOptionOrCreate(driverOptions, name, getDriverLogo);

  // ─── Sheet ───
  const openEdit = (participant) => {
    if (loadingSubs || !selectedRace) return;
    const sub = submissions[participant.id];
    setEditingUser(participant);
    setSheetRace(selectedRace);
    setSheetHadLineup(Boolean(sub));
    setStep("form");
    setFormError(null);
    if (sub) {
      setFormData({
        mainP1: findOpt(sub.mainP1), mainP2: findOpt(sub.mainP2), mainP3: findOpt(sub.mainP3),
        mainJolly: findOpt(sub.mainJolly), mainJolly2: findOpt(sub.mainJolly2),
        sprintP1: findOpt(sub.sprintP1), sprintP2: findOpt(sub.sprintP2), sprintP3: findOpt(sub.sprintP3),
        sprintJolly: findOpt(sub.sprintJolly),
      });
      setIsLateSubmission(sub.isLate ?? false);
      setIsLateSprint(sub.isLateSprint ?? false);
    } else {
      setFormData(EMPTY_FORM);
      setIsLateSubmission(false);
      setIsLateSprint(false);
    }
  };
  const closeSheet = () => setEditingUser(null);

  const getAvailableOptions = (field, fields) => {
    const selected = fields.map((f) => formData[f]?.value).filter(Boolean);
    const current = formData[field]?.value;
    return driverOptions.filter((o) => !selected.includes(o.value) || o.value === current);
  };

  const requestSave = () => {
    const errs = [];
    if (!formData.mainP1 || !formData.mainP2 || !formData.mainP3 || !formData.mainJolly) {
      errs.push(t("errors.incompleteForm"));
    }
    const mainDrivers = mainFields.map((f) => formData[f]?.value).filter(Boolean);
    if (new Set(mainDrivers).size !== mainDrivers.length) {
      errs.push(t("errors.duplicateDriver"));
    }
    if (errs.length) {
      setFormError(errs.join(" "));
      return;
    }
    setFormError(null);
    setStep("save");
  };

  /**
   * Keeps the player's double joker ledger (ranking.jolly2Races) in line with
   * the lineup edited by the admin, so the player can still spend / get back
   * the joker for this race. Joker counts are managed by the admin manually.
   */
  const syncJollyLedger = async (userId, raceId, hasJolly2) => {
    try {
      await updateDoc(
        doc(db, "ranking", userId),
        new FieldPath("jolly2Races", raceId),
        hasJolly2 ? true : deleteField()
      );
    } catch (err) {
      error("Failed to update jolly ledger:", err);
    }
  };

  const handleSave = async () => {
    const isNew = !sheetHadLineup;
    const race = sheetRace; // the race the sheet was opened for
    const result = await run("save", async () => {
      const payload = {
        user: editingUser.name,
        userId: editingUser.id,
        mainP1: formData.mainP1.value,
        mainP2: formData.mainP2.value,
        mainP3: formData.mainP3.value,
        mainJolly: formData.mainJolly.value,
        mainJolly2: formData.mainJolly2?.value || null,
        sprintP1: formData.sprintP1?.value || null,
        sprintP2: formData.sprintP2?.value || null,
        sprintP3: formData.sprintP3?.value || null,
        sprintJolly: formData.sprintJolly?.value || null,
        submittedAt: Timestamp.now(),
      };

      // Late penalties are per race (main / sprint); unchecking removes them
      payload.isLate = isLateSubmission;
      payload.latePenalty = isLateSubmission ? -3 : deleteField();
      payload.isLateSprint = isLateSprint;
      payload.latePenaltySprint = isLateSprint ? -3 : deleteField();
      if (isLateSubmission || isLateSprint) {
        await updateDoc(doc(db, "ranking", editingUser.id), { usedLateSubmission: true });
      }

      await setDoc(doc(db, "races", race.id, "submissions", editingUser.id), payload, { merge: true });
      await syncJollyLedger(editingUser.id, race.id, Boolean(payload.mainJolly2));
    }, { success: isNew ? t("admin.formationAdded") : t("admin.formationUpdated") });
    if (!result.ok) return;
    closeSheet();
    onDataChange?.(); // usedLateSubmission / jolly2Races changed on the ranking doc
    await loadSubmissions(selectedRace);
  };

  const handleDelete = async () => {
    if (!editingUser || !sheetRace) return;
    const race = sheetRace; // the race the sheet was opened for
    const result = await run("delete", async () => {
      await deleteDoc(doc(db, "races", race.id, "submissions", editingUser.id));
      await syncJollyLedger(editingUser.id, race.id, false);
    }, { success: t("admin.formationDeleted") });
    if (!result.ok) return;
    closeSheet();
    onDataChange?.(); // jolly2Races changed on the ranking doc
    await loadSubmissions(selectedRace);
  };

  if (loading && !participants.length) {
    return <div className="text-center py-5"><LogoLoader /></div>;
  }

  const renderDriverSelect = (field, label, required, fieldGroup) => (
    <Form.Group className="mb-2" key={field}>
      <Form.Label className="admin-label">
        {label}{required && <span aria-hidden="true"> *</span>}
      </Form.Label>
      <Select
        options={getAvailableOptions(field, fieldGroup)}
        value={formData[field]}
        onChange={(sel) => setFormData({ ...formData, [field]: sel })}
        placeholder={t("common.select")}
        classNamePrefix="react-select"
        isClearable={!required}
        menuPortalTarget={document.body}
        menuPosition="fixed"
        aria-label={label}
      />
    </Form.Group>
  );

  const sub = editingUser ? sheetHadLineup : false;
  const calculated = Boolean(selectedRace?.officialResults);
  const sheetCalculated = Boolean(sheetRace?.officialResults);
  const pickNames = (fields) => fields.map((f) => formData[f]?.value).filter(Boolean).join(" · ") || "—";

  return (
    <>
      {/* Race selector */}
      <Form.Group className="mb-3" controlId="admin-formations-race">
        <Form.Label className="admin-label">{t("formations.selectRace")}</Form.Label>
        <Form.Select
          value={selectedRace?.id || ""}
          onChange={(e) => setSelectedRace(races.find((r) => r.id === e.target.value) || null)}
        >
          {races.map((r) => {
            const tags = [];
            if (r.qualiSprintUTC) tags.push(t("status.sprint"));
            if (r.officialResults) tags.push(t("status.calculatedSuffix"));
            if (r.cancelledMain) tags.push(t("status.cancelledSuffix"));
            return (
              <option key={r.id} value={r.id}>
                R{r.round} · {r.name}{tags.length ? ` · ${tags.join(", ")}` : ""}
              </option>
            );
          })}
        </Form.Select>
      </Form.Group>

      {selectedRace && (
        <>
          <SectionTitle
            action={
              <StatusPill
                tone="neutral"
                label={`${Object.keys(submissions).length}/${participants.length}`}
                ariaLabel={t("adminHub.lineupsCount", { count: Object.keys(submissions).length, total: participants.length })}
              />
            }
          >
            {t("adminHub.lineups")}
          </SectionTitle>

          {loadingSubs ? (
            <div className="text-center py-4"><LogoLoader /></div>
          ) : (
            <AdminList label={t("adminHub.lineups")}>
              {participants.map((p) => {
                const s = submissions[p.id];
                const pts = p.pointsByRace?.[selectedRace.id];
                return (
                  <AdminRow
                    key={p.id}
                    title={p.name}
                    onClick={() => openEdit(p)}
                    disabled={loadingSubs}
                    chevron
                    meta={
                      <>
                        {s
                          ? <StatusDot tone="positive" label={t("status.submitted")} />
                          : <StatusDot tone="neutral" label={t("status.missed")} />}
                        {(s?.isLate || s?.isLateSprint) && <LatePill compact />}
                        {s?.mainJolly2 && <StatusPill compact tone="joker" label={t("status.jokerN", { n: 2 })} />}
                      </>
                    }
                    trailing={calculated && pts ? <Delta value={(pts.mainPts || 0) + (pts.sprintPts || 0)} suffix=" pt" /> : null}
                  />
                );
              })}
            </AdminList>
          )}
        </>
      )}

      {/* Lineup sheet: form → confirm save / confirm delete */}
      <AdminSheet
        show={Boolean(editingUser)}
        onHide={closeSheet}
        busy={Boolean(busy)}
        title={sub ? t("admin.editFormationTitle") : t("admin.addFormation")}
        subtitle={editingUser && sheetRace ? `${editingUser.name} · R${sheetRace.round} ${sheetRace.name}` : null}
        footer={step === "form" ? (
          <div className="admin-actions">
            {formError && <p className="admin-form-error" role="alert">{formError}</p>}
            <BusyButton className="w-100" onClick={requestSave}>{t("common.save")}</BusyButton>
            {sub && (
              <BusyButton danger className="w-100" onClick={() => setStep("delete")}>
                {t("adminHub.deleteLineup")}
              </BusyButton>
            )}
          </div>
        ) : null}
      >
        {editingUser && step === "form" && (
          <>
            <div className="admin-label">{t("calculate.mainRace")}</div>
            {renderDriverSelect("mainP1", "P1", true, mainFields)}
            {renderDriverSelect("mainP2", "P2", true, mainFields)}
            {renderDriverSelect("mainP3", "P3", true, mainFields)}
            {renderDriverSelect("mainJolly", t("formations.joker"), true, mainFields)}
            {renderDriverSelect("mainJolly2", t("formations.joker2"), false, mainFields)}

            <Form.Check
              type="switch"
              id="admin-late-main"
              className="admin-switch-row"
              label={`${t("formations.lateSubmission")} (${t("formations.latePenalty")})`}
              checked={isLateSubmission}
              onChange={(e) => setIsLateSubmission(e.target.checked)}
            />

            {hasSprint && (
              <>
                <div className="admin-label mt-3">{t("formations.sprintOptional")}</div>
                {renderDriverSelect("sprintP1", "SP1", false, sprintFields)}
                {renderDriverSelect("sprintP2", "SP2", false, sprintFields)}
                {renderDriverSelect("sprintP3", "SP3", false, sprintFields)}
                {renderDriverSelect("sprintJolly", `${t("formations.joker")} Sprint`, false, sprintFields)}

                <Form.Check
                  type="switch"
                  id="admin-late-sprint"
                  className="admin-switch-row"
                  label={`${t("formations.lateSubmission")} Sprint (${t("formations.latePenalty")})`}
                  checked={isLateSprint}
                  onChange={(e) => setIsLateSprint(e.target.checked)}
                />
              </>
            )}
          </>
        )}

        {editingUser && step === "save" && (
          <ConfirmStep
            title={editingUser.name}
            summary={
              <>
                <SummaryList items={[
                  [t("calculate.mainRace"), pickNames(["mainP1", "mainP2", "mainP3"])],
                  [t("formations.joker"), pickNames(["mainJolly", "mainJolly2"])],
                  hasSprint && [t("calculate.sprint"), pickNames(sprintFields)],
                  (isLateSubmission || isLateSprint) && [t("formations.lateSubmission"), t("formations.latePenalty")],
                ]} />
                {sheetCalculated && <AdminNote>{t("adminHub.lineupAfterCalcHint")}</AdminNote>}
              </>
            }
            verb={t("adminHub.saveLineupOf", { name: editingUser.name })}
            busy={busy === "save"}
            onConfirm={handleSave}
            onBack={() => setStep("form")}
          />
        )}

        {editingUser && step === "delete" && (
          <ConfirmStep
            title={t("adminHub.deleteLineup")}
            summary={
              <>
                <p>{t("adminHub.deleteLineupSummary", { name: editingUser.name, race: sheetRace?.name })}</p>
                {sheetCalculated && <AdminNote>{t("adminHub.lineupAfterCalcHint")}</AdminNote>}
              </>
            }
            verb={t("adminHub.deleteLineupOf", { name: editingUser.name })}
            busy={busy === "delete"}
            onConfirm={handleDelete}
            onBack={() => setStep("form")}
          />
        )}
      </AdminSheet>
    </>
  );
}

FormationsManager.propTypes = {
  participants: PropTypes.arrayOf(PropTypes.object).isRequired,
  races: PropTypes.arrayOf(PropTypes.object).isRequired,
  loading: PropTypes.bool,
};

/**
 * @file ParticipantsManager.jsx
 * @description Admin › Partecipanti: list of players; tapping one opens the
 * player sheet (name, jolly, «ritardo già usato», password reset, delete).
 * Total points are not edited by hand (D1): they come from the calculation.
 * Add / delete stay here until PR #80's «Utenti» section takes them over.
 */

import React, { useState } from "react";
import PropTypes from "prop-types";
import { Form } from "react-bootstrap";
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  updateDoc,
} from "firebase/firestore";
import { sendPasswordResetEmail } from "firebase/auth";
import { db, auth } from "../../services/firebase";
import { useLanguage } from "../../hooks/useLanguage";
import { StatusPill } from "../../components/status";
import {
  AdminList, AdminNote, AdminRow, AdminSheet, BusyButton, ConfirmStep, SectionTitle, SummaryList,
} from "./ui/AdminUi";
import { notifyError, useAdminAction } from "./ui/feedback";
import { buildParticipantUpdate } from "./ui/participantUpdate";
import LogoLoader from "../../components/LogoLoader";

const EMPTY = { id: "", name: "", puntiTotali: 0, jolly: 0, usedLateSubmission: false }; // add: always 0 points

export default function ParticipantsManager({ participants, loading, onDataChange }) {
  const { t } = useLanguage();
  const { busy, run } = useAdminAction();
  // Sheet: { mode: "add" | "edit", step: "form" | "reset" | "delete" }
  const [sheet, setSheet] = useState(null);
  const [currentParticipant, setCurrentParticipant] = useState(null);
  const [formData, setFormData] = useState(EMPTY);
  const [formError, setFormError] = useState(null);

  /**
   * Readable name of the auth provider stored in the users collection.
   * @param {string|null} providerId - Firebase provider id (e.g. "google.com", "password")
   * @returns {string|null}
   */
  const renderProvider = (providerId) => {
    if (providerId === "google.com") return "Google";
    if (providerId === "password") return t("admin.providerPassword");
    return null;
  };

  const openAddDialog = () => {
    setCurrentParticipant(null);
    setFormData(EMPTY);
    setFormError(null);
    setSheet({ mode: "add", step: "form" });
  };

  const openEditDialog = (participant) => {
    setCurrentParticipant(participant);
    // Total points are not edited by hand (D1): only shown, never written back
    setFormData({
      id: participant.id,
      name: participant.name,
      jolly: participant.jolly || 0,
      usedLateSubmission: participant.usedLateSubmission || false,
    });
    setFormError(null);
    setSheet({ mode: "edit", step: "form" });
  };

  const closeSheet = () => setSheet(null);
  const setStep = (step) => setSheet((s) => ({ ...s, step }));

  const handleAdd = async (e) => {
    e?.preventDefault();
    if (!formData.id || !formData.name) {
      setFormError(t("errors.incompleteForm"));
      return;
    }
    const id = formData.id.trim();
    // setDoc would silently replace an existing player's ranking (points, picks…)
    const taken = () => notifyError(t("adminHub.idTaken", { id }));
    if (participants.some((p) => p.id === id)) { taken(); return; }
    const result = await run("add", async () => {
      // Not in the loaded list but already in Firestore (e.g. added meanwhile)
      if ((await getDoc(doc(db, "ranking", id))).exists()) throw new Error(t("adminHub.idTaken", { id }));
      await setDoc(doc(db, "ranking", id), {
        name: formData.name,
        puntiTotali: parseInt(formData.puntiTotali) || 0,
        jolly: parseInt(formData.jolly) || 0,
        usedLateSubmission: false,
        pointsByRace: {},
        championshipPiloti: [],
        championshipCostruttori: [],
        championshipPts: 0,
      });
    }, { success: t("admin.participantAdded") });
    if (!result.ok) return;
    closeSheet();
    onDataChange();
  };

  // L1: plain save, toast
  const handleUpdate = async (e) => {
    e?.preventDefault();
    if (!formData.name) {
      setFormError(t("errors.incompleteForm"));
      return;
    }
    const result = await run("update", async () => {
      // Only what the admin changed (a rename never overwrites jolly / late flag)
      await updateDoc(
        doc(db, "ranking", currentParticipant.id),
        buildParticipantUpdate(currentParticipant, formData)
      );
    }, { success: t("admin.participantUpdated") });
    if (!result.ok) return;
    closeSheet();
    onDataChange();
  };

  const handlePasswordReset = async () => {
    if (!currentParticipant?.email) return;
    const result = await run("reset", async () => {
      await sendPasswordResetEmail(auth, currentParticipant.email);
    }, {
      success: `${t("admin.passwordResetSent")} ${currentParticipant.email}`,
      error: t("admin.passwordResetError"),
    });
    if (result.ok) setStep("form");
  };

  const handleDelete = async () => {
    const result = await run("delete", async () => {
      await deleteDoc(doc(db, "ranking", currentParticipant.id));
    }, { success: t("admin.participantDeleted") });
    if (!result.ok) return;
    closeSheet();
    onDataChange();
  };

  // While shared data reloads (e.g. right after «Calcola») the list is stale:
  // no sheet can be opened or saved from it
  if (loading) {
    return <div className="text-center py-5"><LogoLoader /></div>;
  }

  const isAdd = sheet?.mode === "add";
  const step = sheet?.step;
  const deleteWord = t("adminHub.wordDelete");

  return (
    <>
      <SectionTitle action={<StatusPill tone="neutral" label={String(participants.length)} ariaLabel={t("admin.participantsCount")} />}>
        {t("admin.participants")}
      </SectionTitle>

      {participants.length === 0 ? (
        <AdminNote>{t("leaderboard.noData")}</AdminNote>
      ) : (
        <AdminList label={t("admin.participants")}>
          {participants.map((p) => {
            const provider = renderProvider(p.authProvider);
            return (
              <AdminRow
                key={p.id}
                title={p.name}
                onClick={() => openEditDialog(p)}
                chevron
                meta={
                  <>
                    {p.email && <span className="admin-row-sub" title={p.email}>{p.email}</span>}
                    <span className="admin-row-sub">
                      {t("status.jokers", { count: p.jolly || 0 })}
                      {provider && <> · {provider}</>}
                    </span>
                    {p.usedLateSubmission && <StatusPill compact tone="warning" icon="clock" label={t("adminHub.lateUsed")} />}
                  </>
                }
              />
            );
          })}
        </AdminList>
      )}

      <div className="admin-actions mt-3">
        <BusyButton variant="outline-secondary" className="w-100" onClick={openAddDialog}>
          {t("admin.addParticipant")}
        </BusyButton>
      </div>

      {/* Player sheet: form → password reset (L2) / delete (L3) */}
      <AdminSheet
        show={Boolean(sheet)}
        onHide={closeSheet}
        busy={Boolean(busy)}
        title={isAdd ? t("admin.addParticipant") : t("admin.editParticipant")}
        subtitle={!isAdd ? currentParticipant?.name : null}
        footer={step === "form" ? (
          <div className="admin-actions">
            {formError && <p className="admin-form-error" role="alert">{formError}</p>}
            <BusyButton
              className="w-100"
              type="submit"
              form="admin-participant-form"
              busy={busy === "add" || busy === "update"}
            >
              {isAdd ? t("admin.addParticipant") : t("common.save")}
            </BusyButton>
            {!isAdd && (
              <BusyButton danger className="w-100" onClick={() => setStep("delete")} disabled={Boolean(busy)}>
                {t("admin.deleteParticipant")}
              </BusyButton>
            )}
          </div>
        ) : null}
      >
        {sheet && step === "form" && (
          <Form id="admin-participant-form" onSubmit={isAdd ? handleAdd : handleUpdate}>
            {!isAdd && currentParticipant && (
              <SummaryList items={[
                ["ID", currentParticipant.id],
                currentParticipant.email && [t("admin.email"), currentParticipant.email],
                [t("admin.authProvider"), renderProvider(currentParticipant.authProvider) || t("admin.providerUnknown")],
                [t("admin.totalPoints"), currentParticipant.puntiTotali || 0],
              ]} />
            )}

            {isAdd && (
              <Form.Group className="mb-3" controlId="admin-participant-id">
                <Form.Label className="admin-label">ID *</Form.Label>
                <Form.Control
                  type="text" placeholder="mario" autoCapitalize="none"
                  value={formData.id}
                  onChange={(e) => setFormData({ ...formData, id: e.target.value })}
                  required
                />
              </Form.Group>
            )}
            <Form.Group className="mb-3" controlId="admin-participant-name">
              <Form.Label className="admin-label">{t("admin.participantName")} *</Form.Label>
              <Form.Control
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
              />
            </Form.Group>
            <Form.Group className="mb-3" controlId="admin-participant-jolly">
              <Form.Label className="admin-label">{t("admin.availableJokers")}</Form.Label>
              <Form.Control
                type="number" inputMode="numeric" min="0" value={formData.jolly}
                onChange={(e) => setFormData({ ...formData, jolly: e.target.value })}
              />
            </Form.Group>

            {!isAdd && (
              <>
                <Form.Check
                  type="switch"
                  id="admin-participant-late"
                  className="admin-switch-row"
                  label={t("admin.lateSubmissionUsed")}
                  checked={formData.usedLateSubmission}
                  onChange={(e) => setFormData({ ...formData, usedLateSubmission: e.target.checked })}
                />
                {currentParticipant?.authProvider === "password" && currentParticipant.email && (
                  <BusyButton variant="outline-secondary" className="w-100 mt-3" onClick={() => setStep("reset")}>
                    {t("admin.sendPasswordReset")}
                  </BusyButton>
                )}
              </>
            )}
          </Form>
        )}

        {sheet && step === "reset" && currentParticipant && (
          <ConfirmStep
            title={t("admin.sendPasswordReset")}
            summary={<p>{t("admin.sendPasswordResetConfirm")} {currentParticipant.email}?</p>}
            verb={t("adminHub.sendResetTo", { name: currentParticipant.name })}
            busy={busy === "reset"}
            onConfirm={handlePasswordReset}
            onBack={() => setStep("form")}
          />
        )}

        {sheet && step === "delete" && currentParticipant && (
          <ConfirmStep
            level={3}
            word={deleteWord}
            title={t("admin.deleteParticipant")}
            summary={<p>{t("adminHub.deleteParticipantSummary", { name: currentParticipant.name })}</p>}
            verb={t("adminHub.deleteName", { name: currentParticipant.name })}
            busy={busy === "delete"}
            onConfirm={handleDelete}
            onBack={() => setStep("form")}
          />
        )}
      </AdminSheet>
    </>
  );
}

ParticipantsManager.propTypes = {
  participants: PropTypes.arrayOf(PropTypes.object).isRequired,
  loading: PropTypes.bool,
  onDataChange: PropTypes.func.isRequired,
};

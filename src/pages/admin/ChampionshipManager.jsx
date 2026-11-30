/**
 * @file ChampionshipManager.jsx
 * @description Admin › Pronostici campionato: every player's championship picks
 * (top 3 drivers and constructors) with the points once the final standings are
 * published. Tapping a row opens the picks sheet: edit or delete, both L2.
 * The deadline override has its own section (ChampionshipDeadline).
 */

import React, { useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Form } from "react-bootstrap";
import { doc, updateDoc, deleteField } from "firebase/firestore";
import Select from "react-select";
import { db } from "../../services/firebase";
import { useF1Data } from "../../hooks/useF1Data";
import { buildDriverOptions, buildTeamOptions, findOptionOrCreate } from "../../utils/f1SelectOptions";
import { useLanguage } from "../../hooks/useLanguage";
import { StatusDot, StatusPill, Delta } from "../../components/status";
import {
  AdminList, AdminNote, AdminRow, AdminSheet, BusyButton, ConfirmStep, SectionTitle, SummaryList,
} from "./ui/AdminUi";
import { useAdminAction } from "./ui/feedback";
import "../../styles/customSelect.css";
import LogoLoader from "../../components/LogoLoader";

const hasFormation = (p) =>
  Array.isArray(p.championshipPiloti) && p.championshipPiloti.length === 3
  && Array.isArray(p.championshipCostruttori) && p.championshipCostruttori.length === 3;

export default function ChampionshipManager({ participants, loading, onDataChange }) {
  const { t } = useLanguage();
  const { busy, run } = useAdminAction();
  // Admin can pick any active driver/team (reserves included)
  const { activeDrivers, activeTeams, getDriverTeam, getTeamLogo, getDriverLogo } = useF1Data();
  const driverOptions = useMemo(
    () => buildDriverOptions(activeDrivers, getDriverTeam, getTeamLogo),
    [activeDrivers, getDriverTeam, getTeamLogo]
  );
  const constructorOptions = useMemo(() => buildTeamOptions(activeTeams), [activeTeams]);

  const [editing, setEditing] = useState(null); // participant
  const [step, setStep] = useState("form"); // "form" | "save" | "delete"
  const [editForm, setEditForm] = useState({ pilots: [null, null, null], constructors: [null, null, null] });
  const [formError, setFormError] = useState(null);

  const startEdit = (participant) => {
    const pilots = (participant.championshipPiloti || []).map(
      (v) => findOptionOrCreate(driverOptions, v, getDriverLogo)
    );
    const constructors = (participant.championshipCostruttori || []).map(
      (v) => findOptionOrCreate(constructorOptions, v, getTeamLogo)
    );
    setEditForm({
      pilots: [pilots[0] || null, pilots[1] || null, pilots[2] || null],
      constructors: [constructors[0] || null, constructors[1] || null, constructors[2] || null],
    });
    setFormError(null);
    setStep("form");
    setEditing(participant);
  };
  const closeSheet = () => setEditing(null);

  const requestSaveFormation = () => {
    if (editForm.pilots.some((p) => !p) || editForm.constructors.some((c) => !c)) {
      setFormError(t("errors.incompleteForm"));
      return;
    }
    setFormError(null);
    setStep("save");
  };

  const handleSaveEdit = async () => {
    const result = await run("save", async () => {
      await updateDoc(doc(db, "ranking", editing.id), {
        championshipPiloti: editForm.pilots.map((p) => p.value),
        championshipCostruttori: editForm.constructors.map((c) => c.value),
      });
    }, { success: t("admin.formationUpdated") });
    if (!result.ok) return;
    closeSheet();
    onDataChange();
  };

  const handleDelete = async () => {
    const result = await run("delete", async () => {
      await updateDoc(doc(db, "ranking", editing.id), {
        championshipPiloti: deleteField(),
        championshipCostruttori: deleteField(),
      });
    }, { success: t("admin.formationDeleted") });
    if (!result.ok) return;
    closeSheet();
    onDataChange();
  };

  if (loading && !participants.length) {
    return <div className="text-center py-5"><LogoLoader /></div>;
  }

  const formationsCount = participants.filter(hasFormation).length;
  const has = editing ? hasFormation(editing) : false;

  const renderSelect = (kind, i) => {
    const isDriver = kind === "pilots";
    const options = isDriver ? driverOptions : constructorOptions;
    const label = t(isDriver ? `championshipForm.driver${i + 1}` : `championshipForm.constructor${i + 1}`);
    return (
      <Form.Group key={`${kind}${i}`} className="mb-2">
        <Form.Label className="admin-label">{label}<span aria-hidden="true"> *</span></Form.Label>
        <Select
          options={options.filter((o) => !editForm[kind].some((sel, idx) => sel?.value === o.value && idx !== i))}
          value={editForm[kind][i]}
          onChange={(sel) => {
            const next = [...editForm[kind]]; next[i] = sel;
            setEditForm((f) => ({ ...f, [kind]: next }));
          }}
          classNamePrefix="react-select"
          placeholder={t("common.select")}
          menuPortalTarget={document.body}
          menuPosition="fixed"
          aria-label={label}
        />
      </Form.Group>
    );
  };

  const names = (list) => list.map((o) => o?.label).filter(Boolean).join(" · ");

  return (
    <>
      <SectionTitle
        action={
          <StatusPill
            tone="neutral"
            label={`${formationsCount}/${participants.length}`}
            ariaLabel={t("adminHub.lineupsCount", { count: formationsCount, total: participants.length })}
          />
        }
      >
        {t("admin.manageChampionshipFormations")}
      </SectionTitle>

      {participants.length === 0 ? (
        <AdminNote>{t("admin.noChampionshipFormations")}</AdminNote>
      ) : (
        <AdminList label={t("admin.manageChampionshipFormations")}>
          {participants.map((p) => {
            const ok = hasFormation(p);
            return (
              <AdminRow
                key={p.id}
                title={p.name}
                onClick={() => startEdit(p)}
                chevron
                meta={
                  ok ? (
                    <>
                      <span className="admin-row-sub">{p.championshipPiloti.join(" · ")}</span>
                      <span className="admin-row-sub">{p.championshipCostruttori.join(" · ")}</span>
                    </>
                  ) : (
                    <StatusDot tone="neutral" label={t("status.missed")} />
                  )
                }
                trailing={ok && p.championshipPts ? <Delta value={p.championshipPts} suffix=" pt" /> : null}
              />
            );
          })}
        </AdminList>
      )}

      {/* Picks sheet: form → confirm save / confirm delete (L2) */}
      <AdminSheet
        show={Boolean(editing)}
        onHide={closeSheet}
        busy={Boolean(busy)}
        title={has ? t("admin.editFormationTitle") : t("admin.addFormation")}
        subtitle={editing?.name}
        footer={step === "form" ? (
          <div className="admin-actions">
            {formError && <p className="admin-form-error" role="alert">{formError}</p>}
            <BusyButton className="w-100" onClick={requestSaveFormation}>{t("common.save")}</BusyButton>
            {has && (
              <BusyButton danger className="w-100" onClick={() => setStep("delete")}>
                {t("adminHub.deletePicks")}
              </BusyButton>
            )}
          </div>
        ) : null}
      >
        {editing && step === "form" && (
          <>
            <div className="admin-label">{t("history.topDrivers")}</div>
            {[0, 1, 2].map((i) => renderSelect("pilots", i))}
            <div className="admin-label mt-3">{t("history.topConstructors")}</div>
            {[0, 1, 2].map((i) => renderSelect("constructors", i))}
          </>
        )}

        {editing && step === "save" && (
          <ConfirmStep
            title={editing.name}
            summary={
              <SummaryList items={[
                [t("history.topDrivers"), names(editForm.pilots)],
                [t("history.topConstructors"), names(editForm.constructors)],
              ]} />
            }
            verb={t("adminHub.savePicksOf", { name: editing.name })}
            busy={busy === "save"}
            onConfirm={handleSaveEdit}
            onBack={() => setStep("form")}
          />
        )}

        {editing && step === "delete" && (
          <ConfirmStep
            title={t("adminHub.deletePicks")}
            summary={<p>{t("admin.confirmDeleteFormation")} {editing.name}?</p>}
            verb={t("adminHub.deletePicksOf", { name: editing.name })}
            busy={busy === "delete"}
            onConfirm={handleDelete}
            onBack={() => setStep("form")}
          />
        )}
      </AdminSheet>
    </>
  );
}

ChampionshipManager.propTypes = {
  participants: PropTypes.arrayOf(PropTypes.object).isRequired,
  loading: PropTypes.bool,
  onDataChange: PropTypes.func.isRequired,
};

/**
 * @file DriversManager.jsx
 * @description Admin › Piloti e team (Firestore `drivers` and `teams`).
 * Switches save on tap (L1, toast). The name of a driver/team is the value
 * stored in formations, so it can't be changed after creation. Changing a
 * driver's team by hand protects it from the automatic sync («Protetto»).
 */

import React, { useState } from "react";
import { Form } from "react-bootstrap";
import { doc, setDoc, updateDoc, arrayUnion, arrayRemove, serverTimestamp } from "firebase/firestore";
import { db } from "../../services/firebase";
import { useLanguage } from "../../hooks/useLanguage";
import { useF1Data } from "../../hooks/useF1Data";
import { makeSlug } from "../../../functions/shared/f1Sync.mjs";
import LogoLoader from "../../components/LogoLoader";
import { Icon, StatusPill } from "../../components/status";
import { AdminList, AdminNote, AdminRow, AdminSheet, BusyButton, SectionTitle } from "./ui/AdminUi";
import { useAdminAction } from "./ui/feedback";

/** "a, b , c" → ["a", "b", "c"] */
const parseAliases = (text) => [...new Set(text.split(",").map((s) => s.trim()).filter(Boolean))];

export default function DriversManager() {
  const { t } = useLanguage();
  const { drivers, teams, source, loading, reload } = useF1Data();
  const { busy, run } = useAdminAction();
  const [editing, setEditing] = useState(null); // { kind: "driver"|"team", isNew, data }
  const [formError, setFormError] = useState(null);

  const editable = source === "firestore";

  const teamName = (id) => teams.find((tm) => tm.id === id)?.name || "—";
  const teamLogo = (id) => teams.find((tm) => tm.id === id)?.logo || null;

  const sortedDrivers = [...drivers].sort((a, b) =>
    teamName(a.teamId).localeCompare(teamName(b.teamId)) || a.name.localeCompare(b.name)
  );
  const sortedTeams = [...teams].sort((a, b) => a.name.localeCompare(b.name));

  /** Targeted update of one document, then reload (L1: toast) */
  const update = (collectionName, id, data) =>
    run(`${collectionName}:${id}`, async () => {
      await updateDoc(doc(db, collectionName, id), { ...data, updatedAt: serverTimestamp() });
      await reload();
    }, { success: t("driversAdmin.saved") });

  const openDriver = (driver) => {
    setFormError(null);
    setEditing({
      kind: "driver",
      isNew: !driver,
      data: driver
        ? { ...driver, aliasesText: (driver.apiAliases || []).join(", "), number: driver.number ?? "" }
        : { name: "", firstName: "", lastName: "", number: "", teamId: teams[0]?.id || "", aliasesText: "", selectable: false, active: true },
    });
  };

  const openTeam = (team) => {
    setFormError(null);
    setEditing({
      kind: "team",
      isNew: !team,
      data: team
        ? { ...team, aliasesText: (team.apiAliases || []).join(", "), logo: team.logo || "" }
        : { name: "", logo: "", aliasesText: "", active: true },
    });
  };

  const setField = (field, value) => setEditing((e) => ({ ...e, data: { ...e.data, [field]: value } }));

  const handleSave = async () => {
    const { kind, isNew, data } = editing;
    const name = data.name.trim();
    if (!name) {
      setFormError(t("errors.incompleteForm"));
      return;
    }
    setFormError(null);
    const result = await run("save", async () => {
      const aliases = parseAliases(data.aliasesText);
      if (kind === "driver") {
        const fields = {
          firstName: data.firstName?.trim() || "",
          lastName: data.lastName?.trim() || "",
          number: data.number === "" ? null : Number(data.number),
          teamId: data.teamId || null,
          apiAliases: aliases,
          selectable: Boolean(data.selectable),
          active: Boolean(data.active),
          updatedAt: serverTimestamp(),
        };
        if (isNew) {
          const id = makeSlug(name);
          if (drivers.some((d) => d.id === id || d.name === name)) throw new Error(t("driversAdmin.duplicate"));
          await setDoc(doc(db, "drivers", id), {
            ...fields, name, apiAliases: [...new Set([name, ...aliases])], source: "manual", locked: ["teamId"],
          });
        } else {
          const original = drivers.find((d) => d.id === data.id);
          // A team changed by hand is locked against the sync
          if (original && original.teamId !== fields.teamId) fields.locked = arrayUnion("teamId");
          await updateDoc(doc(db, "drivers", data.id), fields);
        }
      } else {
        const fields = { logo: data.logo?.trim() || null, apiAliases: aliases, active: Boolean(data.active), updatedAt: serverTimestamp() };
        if (isNew) {
          const id = makeSlug(name);
          if (teams.some((tm) => tm.id === id || tm.name === name)) throw new Error(t("driversAdmin.duplicate"));
          await setDoc(doc(db, "teams", id), { ...fields, name, apiAliases: [...new Set([name, ...aliases])], source: "manual" });
        } else {
          await updateDoc(doc(db, "teams", data.id), fields);
        }
      }
      await reload();
    }, { success: t("driversAdmin.saved") });
    if (result.ok) setEditing(null);
  };

  if (loading && drivers.length === 0) {
    return <div className="text-center py-5"><LogoLoader /></div>;
  }

  const switchCell = (collectionName, item, field, label) => (
    <Form.Check
      type="switch"
      className="admin-row-switch"
      id={`${collectionName}-${item.id}-${field}`}
      checked={item[field] !== false}
      disabled={!editable || Boolean(busy)}
      onChange={(e) => update(collectionName, item.id, { [field]: e.target.checked })}
      label={<span className="admin-row-switch-label">{label}</span>}
      aria-label={`${label} · ${item.name}`}
    />
  );

  return (
    <>
      {!editable && <AdminNote>{t("driversAdmin.notMigrated")}</AdminNote>}

      {/* ── Drivers ── */}
      <SectionTitle action={<StatusPill tone="neutral" label={String(drivers.length)} ariaLabel={t("driversAdmin.drivers")} />}>
        {t("driversAdmin.drivers")}
      </SectionTitle>
      <AdminList label={t("driversAdmin.drivers")} className="mb-3">
        {sortedDrivers.map((d) => {
          const teamLocked = (d.locked || []).includes("teamId");
          const lockLabel = teamLocked ? t("driversAdmin.unlockTeam") : t("driversAdmin.lockTeam");
          return (
            <AdminRow
              key={d.id}
              muted={d.active === false}
              onClick={editable ? () => openDriver(d) : undefined}
              title={<>{d.name}{d.number != null && d.number !== "" && <span className="admin-row-num">#{d.number}</span>}</>}
              meta={
                <>
                  <span className="admin-row-sub admin-row-team">
                    {teamLogo(d.teamId) && <img src={teamLogo(d.teamId)} alt="" className="admin-logo" />}
                    {teamName(d.teamId)}
                    {d.source === "api" && <> · {t("driversAdmin.fromApi")}</>}
                  </span>
                  {teamLocked && <StatusPill compact tone="info" icon="lock" label={t("adminHub.protected")} />}
                </>
              }
              aside={
                <>
                  <button
                    type="button"
                    className="admin-icon-btn"
                    disabled={!editable || Boolean(busy)}
                    title={lockLabel}
                    aria-label={`${lockLabel} · ${d.name}`}
                    aria-pressed={teamLocked}
                    onClick={() => update("drivers", d.id, { locked: teamLocked ? arrayRemove("teamId") : arrayUnion("teamId") })}
                  >
                    <Icon name={teamLocked ? "lock" : "unlock"} size={18} />
                  </button>
                  {switchCell("drivers", d, "selectable", t("driversAdmin.selectable"))}
                  {switchCell("drivers", d, "active", t("driversAdmin.active"))}
                </>
              }
            />
          );
        })}
      </AdminList>
      <BusyButton variant="outline-secondary" className="w-100 mb-4" onClick={() => openDriver(null)} disabled={!editable}>
        {t("driversAdmin.addDriver")}
      </BusyButton>

      {/* ── Teams ── */}
      <SectionTitle action={<StatusPill tone="neutral" label={String(teams.length)} ariaLabel={t("driversAdmin.teams")} />}>
        {t("driversAdmin.teams")}
      </SectionTitle>
      <AdminList label={t("driversAdmin.teams")} className="mb-3">
        {sortedTeams.map((tm) => (
          <AdminRow
            key={tm.id}
            muted={tm.active === false}
            onClick={editable ? () => openTeam(tm) : undefined}
            title={<span className="admin-row-team">{tm.logo && <img src={tm.logo} alt="" className="admin-logo" />}{tm.name}</span>}
            meta={
              <span className="admin-row-sub" title={(tm.apiAliases || []).join(", ")}>
                {t("driversAdmin.aliasesCount", { count: String((tm.apiAliases || []).length) })}
                {tm.source === "api" && <> · {t("driversAdmin.fromApi")}</>}
              </span>
            }
            aside={switchCell("teams", tm, "active", t("driversAdmin.active"))}
          />
        ))}
      </AdminList>
      <BusyButton variant="outline-secondary" className="w-100" onClick={() => openTeam(null)} disabled={!editable}>
        {t("driversAdmin.addTeam")}
      </BusyButton>

      {/* ── Edit / add sheet (L1 save) ── */}
      <AdminSheet
        show={Boolean(editing)}
        onHide={() => setEditing(null)}
        busy={busy === "save"}
        title={editing?.kind === "driver"
          ? (editing?.isNew ? t("driversAdmin.addDriver") : t("driversAdmin.editDriver"))
          : (editing?.isNew ? t("driversAdmin.addTeam") : t("driversAdmin.editTeam"))}
        subtitle={editing && !editing.isNew ? editing.data.name : null}
        footer={
          <div className="admin-actions">
            {formError && <p className="admin-form-error" role="alert">{formError}</p>}
            <BusyButton className="w-100" onClick={handleSave} busy={busy === "save"}>{t("common.save")}</BusyButton>
          </div>
        }
      >
        {editing && (
          <Form onSubmit={(e) => { e.preventDefault(); handleSave(); }}>
            <Form.Group className="mb-3" controlId="admin-f1-name">
              <Form.Label className="admin-label">{t("driversAdmin.name")} *</Form.Label>
              <Form.Control value={editing.data.name} disabled={!editing.isNew}
                onChange={(e) => setField("name", e.target.value)} />
              <Form.Text className="admin-hint">{t("driversAdmin.nameHint")}</Form.Text>
            </Form.Group>

            {editing.kind === "driver" ? (
              <>
                <Form.Group className="mb-3" controlId="admin-f1-first">
                  <Form.Label className="admin-label">{t("driversAdmin.firstName")}</Form.Label>
                  <Form.Control value={editing.data.firstName || ""} onChange={(e) => setField("firstName", e.target.value)} />
                </Form.Group>
                <Form.Group className="mb-3" controlId="admin-f1-last">
                  <Form.Label className="admin-label">{t("driversAdmin.lastName")}</Form.Label>
                  <Form.Control value={editing.data.lastName || ""} onChange={(e) => setField("lastName", e.target.value)} />
                </Form.Group>
                <Form.Group className="mb-3" controlId="admin-f1-number">
                  <Form.Label className="admin-label">#</Form.Label>
                  <Form.Control type="number" inputMode="numeric" min="0" value={editing.data.number} onChange={(e) => setField("number", e.target.value)} />
                </Form.Group>
                <Form.Group className="mb-3" controlId="admin-f1-team">
                  <Form.Label className="admin-label">{t("driversAdmin.team")}</Form.Label>
                  <Form.Select value={editing.data.teamId || ""} onChange={(e) => setField("teamId", e.target.value)}>
                    {sortedTeams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
                  </Form.Select>
                  <Form.Text className="admin-hint">{t("driversAdmin.teamHint")}</Form.Text>
                </Form.Group>
                <Form.Check type="switch" id="edit-selectable" className="admin-switch-row" label={t("driversAdmin.selectable")}
                  checked={editing.data.selectable !== false} onChange={(e) => setField("selectable", e.target.checked)} />
                <Form.Check type="switch" id="edit-active" className="admin-switch-row" label={t("driversAdmin.active")}
                  checked={editing.data.active !== false} onChange={(e) => setField("active", e.target.checked)} />
              </>
            ) : (
              <>
                <Form.Group className="mb-3" controlId="admin-f1-logo">
                  <Form.Label className="admin-label">{t("driversAdmin.logo")}</Form.Label>
                  <div className="admin-row-team">
                    {editing.data.logo && <img src={editing.data.logo} alt="" className="admin-logo is-large" />}
                    <Form.Control placeholder="/mclaren.webp" value={editing.data.logo || ""} onChange={(e) => setField("logo", e.target.value)} />
                  </div>
                </Form.Group>
                <Form.Check type="switch" id="edit-team-active" className="admin-switch-row" label={t("driversAdmin.active")}
                  checked={editing.data.active !== false} onChange={(e) => setField("active", e.target.checked)} />
              </>
            )}

            <Form.Group className="mt-3" controlId="admin-f1-aliases">
              <Form.Label className="admin-label">{t("driversAdmin.aliases")}</Form.Label>
              <Form.Control as="textarea" rows={2} value={editing.data.aliasesText}
                onChange={(e) => setField("aliasesText", e.target.value)} />
              <Form.Text className="admin-hint">{t("driversAdmin.aliasesHint")}</Form.Text>
            </Form.Group>
          </Form>
        )}
      </AdminSheet>
    </>
  );
}

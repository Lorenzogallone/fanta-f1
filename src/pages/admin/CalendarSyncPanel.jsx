/**
 * @file CalendarSyncPanel.jsx
 * @description Admin › Avanzate › Sync calendario: the F1 sync with Jolpica.
 * Shows the differences between the official data and the database (calendar
 * and drivers) as stacked rows (no wide tables), lets the admin accept / lock /
 * unlock single fields, and applies a full sync only after a preview (L2 in a
 * sheet). The same logic runs weekly in the Cloud Functions.
 */

import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useLanguage } from "../../hooks/useLanguage";
import { useTimezone } from "../../hooks/useTimezone";
import { useF1Data } from "../../hooks/useF1Data";
import {
  previewF1Sync,
  applyF1Sync,
  getSyncStatus,
  acceptField,
  setFieldsLocked } from "../../services/calendarSyncService";
import { toDate } from "../../../functions/shared/f1Sync.mjs";
import { error } from "../../utils/logger";
import { Icon, StatusPill } from "../../components/status";
import {
  AdminList, AdminNote, AdminRow, AdminSheet, BusyButton, ConfirmStep, SectionTitle, SummaryList } from "./ui/AdminUi";
import { useAdminDates } from "./ui/dates";
import { notifyError, useAdminAction } from "./ui/feedback";

const FIELD_LABELS = {
  name: "f1Sync.fieldName",
  raceUTC: "f1Sync.fieldRace",
  qualiUTC: "f1Sync.fieldQuali",
  sprintUTC: "f1Sync.fieldSprint",
  qualiSprintUTC: "f1Sync.fieldSprintQuali",
  officialRound: "f1Sync.fieldOfficialRound",
  cancelledMain: "f1Sync.fieldCancelled",
  teamId: "f1Sync.fieldTeam" };

export default function CalendarSyncPanel({ races, onDataChange }) {
  const { t } = useLanguage();
  const { drivers, teams, source, reload: reloadF1Data } = useF1Data();

  const { locale } = useAdminDates();
  const { timezone } = useTimezone();
  const { busy, run } = useAdminAction();
  const [status, setStatus] = useState(null);
  const [preview, setPreview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  useEffect(() => {
    getSyncStatus().then(setStatus).catch((err) => error(err));
  }, []);

  const teamName = (id) => teams.find((tm) => tm.id === id)?.name || id || "—";

  const fmtValue = (field, value) => {
    if (value === null || value === undefined || value === "") return "—";
    if (field === "teamId") return teamName(value);
    if (field === "cancelledMain") return value ? t("f1Sync.yes") : t("f1Sync.no");
    const d = field.endsWith("UTC") ? toDate(value) : null;
    if (d) {
      return d.toLocaleString(locale, {
        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: timezone });
    }
    return String(value);
  };

  const fmtTs = (ts) => {
    const d = toDate(ts);
    return d ? d.toLocaleString(locale, { timeZone: timezone }) : "—";
  };

  /** Computes the preview against the current data */
  const runCheck = async (racesOverride) => {
    setChecking(true);
    try {
      // Driver sync needs the Firestore collections (not the f1-data.json fallback)
      const useDrivers = source === "firestore";
      const result = await previewF1Sync({
        races: racesOverride || races,
        drivers: useDrivers ? drivers : [],
        teams: useDrivers ? teams : [] });
      setPreview(result);
    } catch (err) {
      error(err);
      notifyError(`${t("f1Sync.apiError")}: ${err.message}`);
    } finally {
      setChecking(false);
    }
  };

  /** Reloads data after a single-field action and refreshes the preview */
  const refreshAfterAction = async (collectionName) => {
    if (collectionName === "drivers") await reloadF1Data();
    const fresh = collectionName === "races" ? await onDataChange() : null;
    await runCheck(Array.isArray(fresh) ? fresh : undefined);
  };

  // L1: one field, toast
  const doAction = async (key, collectionName, fn, okText) => {
    const result = await run(key, fn, { success: okText });
    if (result.ok) await refreshAfterAction(collectionName);
  };

  const handleApply = async () => {
    if (!preview) return;
    const count = preview.writes.length;
    const result = await run("apply", async () => {
      await applyF1Sync(preview);
    }, { success: t("f1Sync.applied", { count }) });
    if (!result.ok) return;
    setShowConfirm(false);
    setStatus(await getSyncStatus().catch(() => null));
    await reloadF1Data();
    const fresh = await onDataChange();
    await runCheck(Array.isArray(fresh) ? fresh : undefined);
  };

  const raceName = (id) => races.find((r) => r.id === id)?.name || id;

  /** One difference: name, field, database → official value, then the actions */
  const renderDiffRow = (u, collectionName) => {
    const key = `${collectionName}:${u.id}:${u.field}`;
    const lockable = collectionName === "races"
      ? !["officialRound", "cancelledMain"].includes(u.field)
      : u.field === "teamId";
    const fieldLabel = t(FIELD_LABELS[u.field] || u.field);
    return (
      <li key={key} className="admin-diff">
        <div className="admin-diff-head">
          <span className="admin-row-title">{collectionName === "races" ? raceName(u.id) : u.name}</span>
          {u.locked
            ? <StatusPill compact tone="info" icon="lock" label={t("adminHub.protected")} />
            : <StatusPill compact tone="warning" label={t("f1Sync.willApply")} />}
        </div>
        <div className="admin-diff-values">
          <span className="admin-row-sub">{fieldLabel}</span>
          <span>
            <span className="admin-diff-from">{fmtValue(u.field, u.from)}</span>
            {" → "}
            <strong>{fmtValue(u.field, u.to)}</strong>
          </span>
        </div>
        <div className="admin-diff-actions">
          <BusyButton variant="outline-secondary" busy={busy === key} disabled={Boolean(busy)}
            onClick={() => doAction(key, collectionName, () => acceptField(collectionName, u.id, u.field, u.to), t("adminHub.accepted"))}>
            {t("f1Sync.accept")}
          </BusyButton>
          {lockable && (u.locked ? (
            <BusyButton variant="outline-secondary" disabled={Boolean(busy)}
              onClick={() => doAction(key, collectionName, () => setFieldsLocked(collectionName, u.id, [u.field], false), t("adminHub.unlocked"))}>
              {t("f1Sync.unlock")}
            </BusyButton>
          ) : (
            <BusyButton variant="outline-secondary" disabled={Boolean(busy)}
              onClick={() => doAction(key, collectionName, () => setFieldsLocked(collectionName, u.id, [u.field], true), t("adminHub.locked"))}>
              {t("f1Sync.lock")}
            </BusyButton>
          ))}
        </div>
      </li>
    );
  };

  const cal = preview?.calendar;
  const drv = preview?.drivers;
  const applicable = preview?.writes.length || 0;
  const hasDiffs = cal && (cal.updates.length || cal.creates.length || cal.cancels.length ||
    drv.driverCreates.length || drv.driverUpdates.length || drv.teamCreates.length || preview.roundChanges.length);
  const lockedSkipped = preview ? preview.summary.calendar.lockedSkipped + preview.summary.drivers.lockedSkipped : 0;

  return (
    <>
      <AdminNote>{t("f1Sync.description")}</AdminNote>
      <div className="fx-card admin-card">
        <SummaryList items={[
          [t("f1Sync.lastRun"), status?.lastRunAt
            ? `${fmtTs(status.lastRunAt)} (${status.source === "manual" ? t("f1Sync.sourceManual") : t("f1Sync.sourceScheduled")})`
            : "—"],
          status?.lastCheckAt && [t("f1Sync.lastCheck"), fmtTs(status.lastCheckAt)],
        ]} />
        <div className="admin-actions">
          <BusyButton className="w-100" busy={checking} disabled={Boolean(busy)} onClick={() => runCheck()}>
            {t("f1Sync.check")}
          </BusyButton>
          {source !== "firestore" && <AdminNote>{t("f1Sync.driversNotMigrated")}</AdminNote>}
        </div>
      </div>

      {preview && !hasDiffs && (
        <p className="admin-status-line"><Icon name="check" size={16} /> {t("f1Sync.noDiffs")}</p>
      )}

      {preview && hasDiffs && (
        <>
          {cal.updates.length > 0 && (
            <>
              <SectionTitle>{t("f1Sync.calendarDiffs")}</SectionTitle>
              <ul className="admin-list">{cal.updates.map((u) => renderDiffRow(u, "races"))}</ul>
            </>
          )}
          {drv.driverUpdates.length > 0 && (
            <>
              <SectionTitle>{t("f1Sync.driverDiffs")}</SectionTitle>
              <ul className="admin-list">{drv.driverUpdates.map((u) => renderDiffRow(u, "drivers"))}</ul>
            </>
          )}

          {(cal.creates.length > 0 || cal.cancels.length > 0 || preview.roundChanges.length > 0
            || drv.driverCreates.length > 0 || drv.teamCreates.length > 0) && (
            <>
              <SectionTitle>{t("adminHub.otherChanges")}</SectionTitle>
              <AdminList>
                {cal.creates.length > 0 && (
                  <AdminRow title={t("f1Sync.newRaces")}
                    meta={<span className="admin-row-sub">{cal.creates.map((c) => `R${c.officialRound} ${c.name} (${fmtValue("raceUTC", c.raceUTC)})`).join(", ")}</span>} />
                )}
                {cal.cancels.length > 0 && (
                  <AdminRow title={t("f1Sync.toCancel")} trailing={<StatusPill compact tone="negative" icon="ban" label={String(cal.cancels.length)} />}
                    meta={<span className="admin-row-sub">{cal.cancels.map((c) => c.name).join(", ")}</span>} />
                )}
                {preview.roundChanges.length > 0 && (
                  <AdminRow title={t("f1Sync.roundChanges")}
                    meta={<span className="admin-row-sub">{preview.roundChanges.map((c) => `${c.name} R${c.from}→R${c.to}`).join(", ")}</span>} />
                )}
                {drv.driverCreates.length > 0 && (
                  <AdminRow title={t("f1Sync.newDrivers")}
                    meta={<span className="admin-row-sub">{drv.driverCreates.map((d) => `${d.name} (${teamName(d.teamId)})`).join(", ")}</span>} />
                )}
                {drv.teamCreates.length > 0 && (
                  <AdminRow title={t("f1Sync.newTeams")}
                    meta={<span className="admin-row-sub">{drv.teamCreates.map((tm) => tm.name).join(", ")}</span>} />
                )}
              </AdminList>
            </>
          )}
          {cal.skipped.length > 0 && <AdminNote>{t("f1Sync.skippedWithResults", { count: cal.skipped.length })}</AdminNote>}

          <div className="admin-actions mt-3">
            <BusyButton variant="outline-secondary" className="w-100" disabled={Boolean(busy) || checking || applicable === 0}
              onClick={() => setShowConfirm(true)}>
              {t("f1Sync.syncNow")} ({applicable})
            </BusyButton>
          </div>
        </>
      )}

      {/* ── Sync preview / confirmation (L2) ── */}
      <AdminSheet show={showConfirm} onHide={() => setShowConfirm(false)} busy={busy === "apply"} title={t("f1Sync.confirmTitle")}>
        {preview && (
          <ConfirmStep
            summary={
              <>
                <AdminNote>{t("f1Sync.confirmHint")}</AdminNote>
                <ul className="admin-list mb-3">
                  {cal.updates.filter((u) => !u.locked).map((u) => (
                    <AdminRow key={`u-${u.id}-${u.field}`} title={raceName(u.id)}
                      meta={<span className="admin-row-sub">{t(FIELD_LABELS[u.field] || u.field)}: {fmtValue(u.field, u.from)} → {fmtValue(u.field, u.to)}</span>} />
                  ))}
                  {cal.creates.map((c) => (
                    <AdminRow key={`c-${c.officialRound}`} title={c.name}
                      meta={<span className="admin-row-sub">{t("f1Sync.newRace")} · {fmtValue("raceUTC", c.raceUTC)}</span>} />
                  ))}
                  {cal.cancels.map((c) => (
                    <AdminRow key={`x-${c.id}`} title={c.name}
                      trailing={<StatusPill compact tone="negative" icon="ban" label={t("f1Sync.cancelRace")} />} />
                  ))}
                  {preview.roundChanges.map((c) => (
                    <AdminRow key={`r-${c.id}`} title={c.name} meta={<span className="admin-row-sub">R{c.from} → R{c.to}</span>} />
                  ))}
                  {drv.driverCreates.map((d) => (
                    <AdminRow key={`d-${d.id}`} title={d.name}
                      meta={<span className="admin-row-sub">{t("f1Sync.newDriver")} · {teamName(d.teamId)}, {t("f1Sync.notSelectable")}</span>} />
                  ))}
                  {drv.teamCreates.map((tm) => (
                    <AdminRow key={`t-${tm.id}`} title={tm.name} meta={<span className="admin-row-sub">{t("f1Sync.newTeam")}</span>} />
                  ))}
                  {drv.driverUpdates.filter((u) => !u.locked).map((u) => (
                    <AdminRow key={`du-${u.id}`} title={u.name}
                      meta={<span className="admin-row-sub">{t("f1Sync.fieldTeam")}: {teamName(u.from)} → {teamName(u.to)}</span>} />
                  ))}
                </ul>
                {lockedSkipped > 0 && <AdminNote>{t("f1Sync.lockedNotApplied", { count: lockedSkipped })}</AdminNote>}
              </>
            }
            verb={t("adminHub.applySync", { count: applicable })}
            busy={busy === "apply"}
            onConfirm={handleApply}
            onBack={() => setShowConfirm(false)}
          />
        )}
      </AdminSheet>
    </>
  );
}

CalendarSyncPanel.propTypes = {
  races: PropTypes.arrayOf(PropTypes.object).isRequired,
  onDataChange: PropTypes.func.isRequired };

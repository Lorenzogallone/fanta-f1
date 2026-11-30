/**
 * @file DatabaseReset.jsx
 * @description Admin › Avanzate › Backup: manual backup (saved and downloaded),
 * the saved backups (download, restore at L3, delete at L2 from the «⋯» menu),
 * and the «Reset totale» at the bottom (L3).
 */

import React, { useState, useEffect } from "react";
import PropTypes from "prop-types";
import { Dropdown } from "react-bootstrap";
import {
  collection,
  getDocs,
  doc } from "firebase/firestore";
import { db } from "../../services/firebase";
import { commitWrites } from "../../services/pointsCalculator";
import { useLanguage } from "../../hooks/useLanguage";
import { error } from "../../utils/logger";
import {
  createAndSaveBackup,
  getAllBackups,
  deleteBackup,
  restoreFromBackup,
  downloadBackupAsJSON } from "../../services/backupService";
import { Icon, StatusPill } from "../../components/status";
import {
  AdminList, AdminNote, AdminRow, AdminSheet, BusyButton, ConfirmStep, SectionTitle, SummaryList } from "./ui/AdminUi";
import { useAdminDates } from "./ui/dates";
import { notifyError, useAdminAction } from "./ui/feedback";
import LogoLoader from "../../components/LogoLoader";

/** Backup type → pill (manual = made here, auto_* = before/after a calculation) */
const typeTone = (type) => (type === "manual" || !type ? "positive" : "info");

export default function DatabaseReset({ onDataChange }) {
  const { t } = useLanguage();
  const { dateTime } = useAdminDates();
  const { busy, run } = useAdminAction();

  const [backups, setBackups] = useState([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  // Sheet: { kind: "restore" | "delete" | "reset", backup? }
  const [sheet, setSheet] = useState(null);

  const loadBackups = async () => {
    setLoadingBackups(true);
    try {
      setBackups(await getAllBackups());
    } catch (err) {
      error("Error loading backups:", err);
      notifyError(`${t("admin.errorLoadingBackups")}: ${err.message}`);
    } finally { setLoadingBackups(false); }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadBackups(); }, []);

  const handleCreateBackup = async () => {
    const result = await run("backup", async () => {
      const backupId = await createAndSaveBackup("manual", {
        createdBy: "admin",
        description: t("admin.backupManualDescription") });
      const backupsSnap = await getDocs(collection(db, "backups"));
      const savedBackup = backupsSnap.docs.find((d) => d.id === backupId);
      if (savedBackup) downloadBackupAsJSON(savedBackup.data(), `backup-manual-${Date.now()}`);
    }, { success: t("admin.backupCreatedAndSaved") });
    if (result.ok) await loadBackups();
  };

  const handleDeleteBackup = async (backupId) => {
    const result = await run("delete", async () => {
      await deleteBackup(backupId);
    }, { success: t("admin.backupDeleted") });
    if (!result.ok) return;
    setSheet(null);
    await loadBackups();
  };

  const handleRestore = async () => {
    const result = await run("restore", async () => {
      await restoreFromBackup(sheet.backup);
    }, { success: t("admin.databaseRestored"), error: t("admin.restoreError") });
    if (!result.ok) return;
    setSheet(null);
    if (onDataChange) onDataChange();
  };

  // «Reset totale». PR #80's «Nuova stagione» replaces it: remove this block
  // (and its sheet) when that section lands.
  const handleReset = async () => {
    const resetType = "all";
    const result = await run("reset", async () => {
      // Writes are split in batches of max 450 (Firestore limit is 500)
      const writes = [];
      if (resetType === "submissions" || resetType === "all") {
        const racesSnap = await getDocs(collection(db, "races"));
        for (const raceDoc of racesSnap.docs) {
          const subsSnap = await getDocs(collection(db, "races", raceDoc.id, "submissions"));
          subsSnap.docs.forEach((subDoc) => writes.push((b) => b.delete(subDoc.ref)));
        }
      }
      if (resetType === "ranking" || resetType === "all") {
        const rankSnap = await getDocs(collection(db, "ranking"));
        rankSnap.docs.forEach((userDoc) => {
          writes.push((b) => b.update(userDoc.ref, {
            puntiTotali: 0, jolly: 0, pointsByRace: {},
            championshipPts: 0, championshipPiloti: [], championshipCostruttori: [],
            // new season: late submission available again, no jolly history
            usedLateSubmission: false, jolly2Races: {}, championshipJollyAwarded: 0 }));
        });
        // Last season's championship results must not affect the new one
        writes.push((b) => b.delete(doc(db, "championship", "results")));
      }
      await commitWrites(writes);
    }, { success: t("success.deleted") });
    if (!result.ok) return;
    setSheet(null);
    onDataChange?.(); // totals, jolly and picks changed for everyone
  };

  const backupDate = (b) => b?.metadata?.timestamp?.toDate?.() || new Date();
  const backupCounts = (b) => [
    b?.metadata?.totalRaces || b?.races?.length || 0,
    b?.metadata?.totalParticipants || b?.ranking?.length || 0,
  ];

  const sheetBackup = sheet?.backup;
  const [sheetRaces, sheetPlayers] = backupCounts(sheetBackup);

  return (
    <>
      {/* ── Manual backup ── */}
      <AdminNote>{t("admin.backupDescription")}</AdminNote>
      <BusyButton className="w-100 mb-4" busy={busy === "backup"} disabled={Boolean(busy)} onClick={handleCreateBackup}>
        {t("admin.createManualBackup")}
      </BusyButton>

      {/* ── Saved backups ── */}
      <SectionTitle
        action={
          <BusyButton variant="link" className="admin-btn-quiet" busy={loadingBackups} onClick={loadBackups}>
            {t("admin.refresh")}
          </BusyButton>
        }
      >
        {t("admin.savedBackups")} · {backups.length}
      </SectionTitle>

      {loadingBackups && !backups.length ? (
        <div className="text-center py-4"><LogoLoader /></div>
      ) : backups.length === 0 ? (
        <AdminNote>{t("admin.noBackupsAvailable")}</AdminNote>
      ) : (
        <AdminList label={t("admin.savedBackups")}>
          {backups.map((backup) => {
            const [races, players] = backupCounts(backup);
            const type = backup.metadata?.type || "manual";
            return (
              <AdminRow
                key={backup.id}
                title={dateTime(backupDate(backup))}
                meta={
                  <>
                    <StatusPill compact tone={typeTone(type)} label={type} />
                    <span className="admin-row-sub">
                      {races} {t("formations.races").toLowerCase()} · {players} {t("admin.participants").toLowerCase()}
                    </span>
                  </>
                }
                aside={
                  <Dropdown align="end">
                    <Dropdown.Toggle as="button" type="button" className="admin-icon-btn admin-menu-toggle"
                      aria-label={`${t("common.actions")} · ${dateTime(backupDate(backup))}`} disabled={Boolean(busy)}>
                      <Icon name="more" size={20} />
                    </Dropdown.Toggle>
                    <Dropdown.Menu className="admin-menu">
                      <Dropdown.Item as="button" onClick={() => downloadBackupAsJSON(backup, backup.id)}>
                        {t("admin.downloadBackup")}
                      </Dropdown.Item>
                      <Dropdown.Item as="button" onClick={() => setSheet({ kind: "restore", backup })}>
                        {t("admin.restoreBackup")}
                      </Dropdown.Item>
                      <Dropdown.Item as="button" className="is-destructive" onClick={() => setSheet({ kind: "delete", backup })}>
                        {t("common.delete")}
                      </Dropdown.Item>
                    </Dropdown.Menu>
                  </Dropdown>
                }
              />
            );
          })}
        </AdminList>
      )}

      {/* ── Reset (to be replaced by PR #80's «Nuova stagione») ── */}
      <SectionTitle>{t("admin.resetAll")}</SectionTitle>
      <AdminNote>{t("admin.confirmReset")}</AdminNote>
      <BusyButton danger className="w-100" disabled={Boolean(busy)} onClick={() => setSheet({ kind: "reset" })}>
        {t("admin.resetAll")}
      </BusyButton>

      {/* ── Confirmation sheet ── */}
      <AdminSheet
        show={Boolean(sheet)}
        onHide={() => setSheet(null)}
        busy={Boolean(busy)}
        title={sheet?.kind === "restore" ? t("admin.restoreDatabase") : sheet?.kind === "delete" ? t("adminHub.deleteBackup") : t("admin.resetAll")}
      >
        {sheet?.kind === "restore" && (
          <ConfirmStep
            level={3}
            word="RESTORE"
            summary={
              <>
                <p><strong>{t("admin.irreversibleWarning")}</strong><br />{t("admin.restoreWarningDescription")}</p>
                <SummaryList items={[
                  [t("admin.backupType"), sheetBackup?.metadata?.type || "manual"],
                  [t("admin.creationDate"), dateTime(backupDate(sheetBackup))],
                  [t("admin.racesCount"), sheetRaces],
                  [t("admin.participantsCount"), sheetPlayers],
                ]} />
              </>
            }
            verb={t("adminHub.restoreFrom", { date: dateTime(backupDate(sheetBackup)) })}
            busy={busy === "restore"}
            onConfirm={handleRestore}
            onBack={() => setSheet(null)}
          />
        )}
        {sheet?.kind === "delete" && (
          <ConfirmStep
            summary={
              <>
                <p>{t("admin.confirmDeleteBackup")}</p>
                <SummaryList items={[
                  [t("admin.creationDate"), dateTime(backupDate(sheetBackup))],
                  [t("admin.backupType"), sheetBackup?.metadata?.type || "manual"],
                ]} />
              </>
            }
            verb={t("adminHub.deleteBackupOf", { date: dateTime(backupDate(sheetBackup)) })}
            busy={busy === "delete"}
            onConfirm={() => handleDeleteBackup(sheetBackup.id)}
            onBack={() => setSheet(null)}
          />
        )}
        {sheet?.kind === "reset" && (
          <ConfirmStep
            level={3}
            word="RESET"
            summary={<p>{t("adminHub.resetSummary")}</p>}
            verb={t("admin.resetAll")}
            busy={busy === "reset"}
            onConfirm={handleReset}
            onBack={() => setSheet(null)}
          />
        )}
      </AdminSheet>
    </>
  );
}

DatabaseReset.propTypes = {
  onDataChange: PropTypes.func };

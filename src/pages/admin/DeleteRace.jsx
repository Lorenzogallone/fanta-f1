/**
 * @file DeleteRace.jsx
 * @description Admin › Avanzate › Elimina gara (D3): removes a race, its lineups
 * and its photo, then renumbers the rounds. Rarely needed (a race called off is
 * «Annulla gara» in the calendar), so it lives here behind an L3 confirmation:
 * the admin types a word. The write sequence is the one of the old race sheet.
 */

import React, { useState } from "react";
import PropTypes from "prop-types";
import { Form } from "react-bootstrap";
import {
  doc,
  writeBatch,
  deleteDoc,
  getDocs,
  collection } from "firebase/firestore";
import { db } from "../../services/firebase";
import { useLanguage } from "../../hooks/useLanguage";
import { error } from "../../utils/logger";
import { resetRacePhoto } from "../../services/racePhotoService";
import { saveRoundOrder } from "../../services/calendarSyncService";
import { StatusPill } from "../../components/status";
import { AdminNote, BusyButton, ConfirmStep, SummaryList } from "./ui/AdminUi";
import { useAdminDates } from "./ui/dates";
import { useAdminAction } from "./ui/feedback";
import { useRacePills } from "./ui/racePills";

export default function DeleteRace({ races, onDataChange }) {
  const { t } = useLanguage();
  const { dateTime } = useAdminDates();
  const { busy, run } = useAdminAction();
  const racePills = useRacePills();
  const [raceId, setRaceId] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [subsCount, setSubsCount] = useState(null);

  const race = races.find((r) => r.id === raceId) || null;

  const askConfirm = async () => {
    setSubsCount(null);
    setConfirming(true);
    try {
      setSubsCount((await getDocs(collection(db, "races", race.id, "submissions"))).size);
    } catch (err) {
      error(err);
    }
  };

  const handleDeleteRace = async () => {
    if (!race) return;
    const editingRace = race;
    const result = await run("delete", async () => {
      const subsSnap = await getDocs(collection(db, "races", editingRace.id, "submissions"));
      if (!subsSnap.empty) {
        const batch = writeBatch(db);
        subsSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, "races", editingRace.id));
      await resetRacePhoto(editingRace.id).catch((err) => error(err));
      await saveRoundOrder(races.filter((r) => r.id !== editingRace.id));
    }, { success: t("admin.raceDeleted") });
    if (!result.ok) return;
    setConfirming(false);
    setRaceId("");
    await onDataChange();
  };

  if (confirming && race) {
    return (
      <div className="fx-card admin-card">
        <ConfirmStep
          level={3}
          word={t("adminHub.wordDelete")}
          title={t("adminHub.deleteRace")}
          summary={
            <>
              <SummaryList items={[
                [t("admin.raceName"), `R${race.round} · ${race.name}`],
                [t("admin.raceDateTimeUTC"), dateTime(race.raceUTC)],
                [t("adminHub.lineups"), subsCount ?? "…"],
                race.officialResults && [t("status.calculated"), t("f1Sync.yes")],
              ]} />
              <p>{t("admin.deleteRaceConfirm")}</p>
              {race.officialResults && <AdminNote>{t("adminHub.deleteCalculatedHint")}</AdminNote>}
            </>
          }
          verb={t("adminHub.deleteName", { name: race.name })}
          busy={busy === "delete"}
          onConfirm={handleDeleteRace}
          onBack={() => setConfirming(false)}
        />
      </div>
    );
  }

  return (
    <>
      <AdminNote>{t("adminHub.deleteRaceIntro")}</AdminNote>
      <div className="fx-card admin-card">
        <Form.Group className="mb-3" controlId="admin-delete-race">
          <Form.Label className="admin-label">{t("formations.selectRace")}</Form.Label>
          <Form.Select value={raceId} onChange={(e) => setRaceId(e.target.value)}>
            <option value="">{t("common.select")}</option>
            {races.map((r) => (
              <option key={r.id} value={r.id}>R{r.round} · {r.name}</option>
            ))}
          </Form.Select>
        </Form.Group>
        {race && racePills(race).length > 0 && (
          <div className="admin-pills mb-3">
            {racePills(race).map(({ key, ...p }) => <StatusPill key={key} {...p} />)}
          </div>
        )}
        <BusyButton danger className="w-100" disabled={!race} onClick={askConfirm}>
          {race ? t("adminHub.deleteName", { name: race.name }) : t("adminHub.deleteRace")}
        </BusyButton>
      </div>
    </>
  );
}

DeleteRace.propTypes = {
  races: PropTypes.arrayOf(PropTypes.object).isRequired,
  onDataChange: PropTypes.func.isRequired };

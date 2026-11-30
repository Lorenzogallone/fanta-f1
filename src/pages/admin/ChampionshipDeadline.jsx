/**
 * @file ChampionshipDeadline.jsx
 * @description Admin › Scadenza pronostici: the deadline of the championship
 * picks. Automatic (mid-season race) unless the admin sets an override.
 * Setting or clearing the override is L2 (summary + explicit verb).
 * (Moved out of the old Campionato tab; writes unchanged.)
 */

import React, { useCallback, useEffect, useState } from "react";
import { Form } from "react-bootstrap";
import { doc, getDoc, setDoc, deleteField, Timestamp } from "firebase/firestore";
import { db } from "../../services/firebase";
import { useLanguage } from "../../hooks/useLanguage";
import { getChampionshipDeadlineAutoMs } from "../../utils/championshipDeadline";
import { error as logError } from "../../utils/logger";
import { StatusPill } from "../../components/status";
import { BusyButton, ConfirmStep, SectionTitle, SummaryList } from "./ui/AdminUi";
import { useAdminDates } from "./ui/dates";
import { notifyError, useAdminAction } from "./ui/feedback";
import LogoLoader from "../../components/LogoLoader";

const CONFIG_DOC = doc(db, "config", "championship");

function toDatetimeLocal(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ChampionshipDeadline() {
  const { t } = useLanguage();
  const { dateTime } = useAdminDates();
  const { busy, run } = useAdminAction();

  const [deadlineOverride, setDeadlineOverride] = useState(null);
  const [deadlineAutoMs, setDeadlineAutoMs] = useState(null);
  const [deadlineInput, setDeadlineInput] = useState("");
  const [loadingDeadline, setLoadingDeadline] = useState(true);
  const [step, setStep] = useState(null); // null | "save" | "reset"

  const loadDeadline = useCallback(async () => {
    setLoadingDeadline(true);
    try {
      const [configSnap, autoMs] = await Promise.all([getDoc(CONFIG_DOC), getChampionshipDeadlineAutoMs()]);
      setDeadlineAutoMs(autoMs);
      if (configSnap.exists()) {
        const ov = configSnap.data().deadlineOverride || null;
        setDeadlineOverride(ov);
        setDeadlineInput(ov ? toDatetimeLocal(ov) : autoMs ? toDatetimeLocal(new Date(autoMs)) : "");
      } else {
        setDeadlineOverride(null);
        setDeadlineInput(autoMs ? toDatetimeLocal(new Date(autoMs)) : "");
      }
    } catch (e) {
      logError(e);
      notifyError(`${t("common.error")}: ${e.message}`);
    } finally { setLoadingDeadline(false); }
  }, [t]);

  useEffect(() => { loadDeadline(); }, [loadDeadline]);

  const handleSaveDeadline = async () => {
    if (!deadlineInput) return;
    const result = await run("save", async () => {
      const ts = Timestamp.fromDate(new Date(deadlineInput));
      await setDoc(CONFIG_DOC, { deadlineOverride: ts }, { merge: true });
      return ts;
    }, { success: t("admin.deadlineSaved") });
    if (!result.ok) return;
    setDeadlineOverride(result.value);
    setStep(null);
  };

  const handleResetDeadline = async () => {
    const result = await run("reset", async () => {
      await setDoc(CONFIG_DOC, { deadlineOverride: deleteField() }, { merge: true });
    }, { success: t("admin.deadlineReset") });
    if (!result.ok) return;
    setDeadlineOverride(null);
    setDeadlineInput(deadlineAutoMs ? toDatetimeLocal(new Date(deadlineAutoMs)) : "");
    setStep(null);
  };

  if (loadingDeadline) return <div className="text-center py-5"><LogoLoader /></div>;

  const effectiveDeadlineMs = deadlineOverride ? deadlineOverride.toDate().getTime() : deadlineAutoMs;
  const isOpen = effectiveDeadlineMs ? Date.now() < effectiveDeadlineMs : true;

  if (step) {
    return (
      <div className="fx-card admin-card">
        {step === "save" ? (
          <ConfirmStep
            title={t("adminHub.deadline")}
            summary={
              <SummaryList items={[
                [t("admin.deadlineCurrentLabel"), dateTime(effectiveDeadlineMs)],
                [t("adminHub.newDeadline"), dateTime(new Date(deadlineInput))],
              ]} />
            }
            verb={t("adminHub.setDeadlineTo", { date: dateTime(new Date(deadlineInput)) })}
            busy={busy === "save"}
            onConfirm={handleSaveDeadline}
            onBack={() => setStep(null)}
          />
        ) : (
          <ConfirmStep
            title={t("admin.resetDeadline")}
            summary={
              <SummaryList items={[
                [t("admin.deadlineCurrentLabel"), dateTime(effectiveDeadlineMs)],
                [t("admin.deadlineAutoCalculated"), dateTime(deadlineAutoMs)],
              ]} />
            }
            verb={t("admin.resetDeadline")}
            busy={busy === "reset"}
            onConfirm={handleResetDeadline}
            onBack={() => setStep(null)}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <SectionTitle
        action={<StatusPill tone={isOpen ? "positive" : "neutral"} icon={isOpen ? undefined : "lock"} label={isOpen ? t("status.open") : t("status.closed")} />}
      >
        {t("admin.deadlineCurrentLabel")}
      </SectionTitle>
      <div className="fx-card admin-card">
        <p className="admin-big-value">{dateTime(effectiveDeadlineMs)}</p>
        <p className="admin-note mb-0">
          {deadlineOverride ? t("admin.deadlineOverrideActive") : t("admin.deadlineAutoCalculated")}
          {deadlineOverride && deadlineAutoMs ? ` · ${t("adminHub.autoWouldBe", { date: dateTime(deadlineAutoMs) })}` : ""}
        </p>
      </div>

      <SectionTitle>{t("admin.editDeadline")}</SectionTitle>
      <Form
        className="fx-card admin-card"
        onSubmit={(e) => { e.preventDefault(); if (deadlineInput) setStep("save"); }}
      >
        <Form.Group className="mb-3" controlId="admin-deadline-input">
          <Form.Label className="admin-label">{t("admin.deadlineOverride")}</Form.Label>
          <Form.Control
            type="datetime-local"
            value={deadlineInput}
            onChange={(e) => setDeadlineInput(e.target.value)}
          />
        </Form.Group>
        <div className="admin-actions">
          <BusyButton type="submit" className="w-100" disabled={!deadlineInput}>{t("common.save")}</BusyButton>
          {deadlineOverride && (
            <BusyButton variant="outline-secondary" className="w-100" onClick={() => setStep("reset")}>
              {t("admin.resetDeadline")}
            </BusyButton>
          )}
        </div>
      </Form>
    </>
  );
}

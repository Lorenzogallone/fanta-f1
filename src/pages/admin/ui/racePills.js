/**
 * @file racePills.js
 * @description Status pills of a race in the admin (calendar list, race sheet,
 * delete race): cancelled, sprint, fields protected from the sync.
 */

import { useLanguage } from "../../../hooks/useLanguage";

/**
 * Pills of a race (list row and sheet): sprint, cancelled, protected fields.
 * @returns {Array<Object>} StatusPill props
 */
export function useRacePills() {
  const { t } = useLanguage();
  return (r) => {
    const pills = [];
    const hasSprint = Boolean(r.qualiSprintUTC);
    if (r.cancelledMain) pills.push({ key: "c", tone: "negative", icon: "ban", label: t("status.cancelled") });
    if (hasSprint && r.cancelledSprint) pills.push({ key: "sc", tone: "warning", icon: "ban", label: t("status.sprintCancelled") });
    else if (hasSprint) pills.push({ key: "s", tone: "neutral", icon: "bolt", label: t("status.sprint") });
    if (r.locked?.length > 0) {
      const fields = r.locked.map((f) => t(`f1Sync.short.${f}`)).join(", ");
      pills.push({ key: "l", tone: "info", icon: "lock", label: t("adminHub.protected"), title: fields, ariaLabel: `${t("adminHub.protected")}: ${fields}` });
    }
    return pills;
  };
}


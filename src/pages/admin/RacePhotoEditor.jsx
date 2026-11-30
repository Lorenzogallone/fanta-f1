/**
 * @file RacePhotoEditor.jsx
 * @description Admin › Calendario › race sheet › Foto della gara (its own step):
 * set, change or remove the photo shown behind the next race card. Changes are
 * saved right away (racePhotos/{raceId}), independently of the race form (L1:
 * no confirmation, toast). «Rimuovi foto» only for a custom photo.
 */

import React, { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Form } from "react-bootstrap";
import { useLanguage } from "../../hooks/useLanguage";
import { raceImage } from "../../data/raceImages";
import {
  PHOTO_POSITIONS,
  compressRacePhoto,
  getRacePhoto,
  removeRacePhoto,
  resetRacePhoto,
  resolveRacePhoto,
  saveCustomRacePhoto,
} from "../../services/racePhotoService";
import LogoLoader from "../../components/LogoLoader";
import { StatusPill } from "../../components/status";
import { BusyButton } from "./ui/AdminUi";
import { notifyError, useAdminAction } from "./ui/feedback";
import { error } from "../../utils/logger";

export default function RacePhotoEditor({ race }) {
  const { t } = useLanguage();
  const fileRef = useRef(null);
  const [override, setOverride] = useState(undefined); // undefined while loading
  const [draft, setDraft] = useState(null); // { dataUrl, pos } being edited
  const { busy: busyKey, run: runAction } = useAdminAction();
  const [reading, setReading] = useState(false);
  const busy = Boolean(busyKey) || reading;

  useEffect(() => {
    let active = true;
    setOverride(undefined);
    setDraft(null);
    getRacePhoto(race.id)
      .then((o) => { if (active) setOverride(o); })
      .catch((err) => {
        error(err);
        if (active) setOverride(null);
      });
    return () => { active = false; };
  }, [race.id]);

  const hasDefault = Boolean(raceImage(race));
  const mode = override?.mode === "custom" ? "custom" : override?.mode === "none" || !hasDefault ? "none" : "default";
  const shown = draft ? { src: draft.dataUrl, pos: draft.pos } : resolveRacePhoto(race, override);

  const run = async (action, okText) => {
    const result = await runAction("photo", action, { success: okText });
    if (!result.ok) return;
    setOverride(result.value);
    setDraft(null);
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setReading(true);
    try {
      const dataUrl = await compressRacePhoto(file);
      setDraft({ dataUrl, pos: "center" });
    } catch (err) {
      notifyError(err.message === "too-large" ? t("admin.racePhotoTooLarge") : t("admin.racePhotoInvalid"));
    } finally {
      setReading(false);
    }
  };

  const save = () =>
    run(async () => {
      await saveCustomRacePhoto(race.id, draft);
      return { mode: "custom", ...draft };
    }, t("admin.racePhotoSaved"));

  const remove = () =>
    run(async () => {
      await removeRacePhoto(race.id);
      return { mode: "none" };
    }, t("admin.racePhotoSaved"));

  const reset = () =>
    run(async () => {
      await resetRacePhoto(race.id);
      return null;
    }, t("admin.racePhotoSaved"));

  const statusLabel = {
    default: t("admin.racePhotoDefault"),
    custom: t("admin.racePhotoCustom"),
    none: t("admin.racePhotoNone"),
  }[draft ? "custom" : mode];

  return (
    <div className="race-photo-editor">
      <div className="admin-pills mb-2">
        {override === undefined ? <span className="admin-row-sub">…</span> : <StatusPill tone="neutral" label={statusLabel} />}
      </div>

      <div
        className={`race-photo-preview${shown ? " has-photo" : ""}`}
        style={shown ? { "--hero-img": `url("${shown.src}")`, "--hero-pos": shown.pos } : undefined}
      >
        {override === undefined || busy ? (
          <LogoLoader size="sm" />
        ) : (
          <span className="race-photo-preview-name">{race.name}</span>
        )}
      </div>

      <input ref={fileRef} type="file" accept="image/*" hidden onChange={handleFile} />

      {draft ? (
        <div className="race-photo-draft">
          <Form.Group className="mb-3">
            <Form.Label className="admin-label">{t("admin.racePhotoPosition")}</Form.Label>
            <div className="fx-segmented m-0" role="group" aria-label={t("admin.racePhotoPosition")}>
              {PHOTO_POSITIONS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`fx-segment${draft.pos === p ? " is-active" : ""}`}
                  aria-pressed={draft.pos === p}
                  onClick={() => setDraft({ ...draft, pos: p })}
                >
                  {t(`admin.racePhotoPos_${p}`)}
                </button>
              ))}
            </div>
          </Form.Group>
          <div className="admin-actions">
            <BusyButton className="w-100" onClick={save} busy={busyKey === "photo"} disabled={busy}>
              {t("admin.racePhotoSave")}
            </BusyButton>
            <BusyButton variant="outline-secondary" className="w-100" onClick={() => setDraft(null)} disabled={busy}>
              {t("common.cancel")}
            </BusyButton>
          </div>
        </div>
      ) : (
        <div className="admin-actions">
          <BusyButton variant="outline-secondary" className="w-100" onClick={() => fileRef.current?.click()} disabled={busy || override === undefined}>
            {mode === "custom" ? t("admin.racePhotoChange") : t("admin.racePhotoUpload")}
          </BusyButton>
          {mode === "custom" && (
            <BusyButton
              variant="outline-secondary"
              className="w-100"
              onClick={() => setDraft({ dataUrl: override.dataUrl, pos: override.pos || "center" })}
              disabled={busy}
            >
              {t("admin.racePhotoEdit")}
            </BusyButton>
          )}
          {mode !== "default" && hasDefault && (
            <BusyButton variant="outline-secondary" className="w-100" onClick={reset} disabled={busy}>
              {t("admin.racePhotoReset")}
            </BusyButton>
          )}
          {/* Hidden while the default photo is in use (removing it there is rarely wanted) */}
          {mode === "custom" && (
            <BusyButton danger className="w-100" onClick={remove} disabled={busy}>
              {t("admin.racePhotoRemove")}
            </BusyButton>
          )}
        </div>
      )}
      <div className="race-photo-hint">{t("admin.racePhotoHint")}</div>
    </div>
  );
}

RacePhotoEditor.propTypes = {
  race: PropTypes.shape({
    id: PropTypes.string.isRequired,
    name: PropTypes.string,
  }).isRequired,
};

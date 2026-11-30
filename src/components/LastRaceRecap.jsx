/**
 * @file LastRaceRecap.jsx
 * @description On the Home, once per device after a race is calculated: the
 * race recap moment (Celebration.jsx RaceRecapMoment) with the result, your
 * correct picks, your points and your move in the standings.
 * Not shown after the season's final standings (the season recap takes over),
 * nor for races older than RECENT_DAYS. `?raceRecap=1` shows it again.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { useSearchParams } from "react-router-dom";
import { RaceRecapMoment } from "./Celebration";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import { useWarm } from "../hooks/useWarm";
import { loadSubmission, submissionKey } from "../services/warmup";
import { isSplashActive } from "../utils/splash";
import { error } from "../utils/logger";

const SEEN_KEY = "fanta-f1-race-recap";
const RECENT_DAYS = 10;

const readSeen = () => {
  try { return localStorage.getItem(SEEN_KEY); } catch { return null; }
};
const writeSeen = (id) => {
  try { localStorage.setItem(SEEN_KEY, id); } catch { /* private mode */ }
};

/** Race points of a ranking doc (main + sprint) */
const racePts = (doc, raceId) => {
  const e = doc?.pointsByRace?.[raceId];
  return e ? (e.mainPts || 0) + (e.sprintPts || 0) : 0;
};

/** Position with ties (competition ranking) of `uid` among `rows` sorted by `pts` */
function positionOf(rows, uid) {
  const sorted = [...rows].sort((a, b) => b.pts - a.pts);
  let pos = 1;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i].pts < sorted[i - 1].pts) pos = i + 1;
    if (sorted[i].id === uid) return pos;
  }
  return null;
}

/**
 * @param {Object} props
 * @param {Object|null} props.race - last calculated race
 * @param {Array<Object>} props.ranking - ranking docs
 * @param {boolean} props.seasonClosed - final standings published
 */
export default function LastRaceRecap({ race, ranking, seasonClosed }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const force = params.get("raceRecap") === "1";
  const uid = user?.uid;
  const raceId = race?.id;
  const inRanking = Boolean(uid && ranking.some((r) => r.id === uid));

  const recent = race?.raceUTC?.seconds
    ? Date.now() - race.raceUTC.seconds * 1000 < RECENT_DAYS * 864e5
    : false;
  const dueNow = Boolean(raceId && inRanking && race?.officialResults) &&
    (force || (!seasonClosed && recent && readSeen() !== raceId));
  // Stays true once due: opening marks the race as seen, the data must stay
  const [latched, setLatched] = useState(false);
  useEffect(() => {
    if (dueNow) setLatched(true);
  }, [dueNow]);
  const due = dueNow || latched;

  // Your lineup for that race (for the ticks)
  const submission = useWarm(due ? submissionKey(raceId, uid) : "");
  useEffect(() => {
    if (due) loadSubmission(raceId, uid).catch(error);
  }, [due, raceId, uid]);

  // Opens once the app is visible (on dueNow: opening marks the race as seen)
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!dueNow) return undefined;
    let timer;
    const show = () => {
      timer = setTimeout(() => {
        writeSeen(raceId);
        setOpen(true);
      }, 400);
    };
    if (isSplashActive()) window.addEventListener("fantaf1:splash-hidden", show, { once: true });
    else show();
    return () => {
      window.removeEventListener("fantaf1:splash-hidden", show);
      clearTimeout(timer);
    };
  }, [dueNow, raceId]);

  const close = useCallback(() => {
    setOpen(false);
    if (force) {
      params.delete("raceRecap");
      setParams(params, { replace: true });
    }
  }, [force, params, setParams]);

  const data = useMemo(() => {
    if (!race || !uid) return null;
    const res = race.officialResults || {};
    const podium = [res.P1, res.P2, res.P3];
    const picks = submission ? [submission.mainP1, submission.mainP2, submission.mainP3] : [];
    const now = ranking.map((r) => ({ id: r.id, pts: r.puntiTotali || 0 }));
    const before = ranking.map((r) => ({ id: r.id, pts: (r.puntiTotali || 0) - racePts(r, race.id) }));
    const pos = positionOf(now, uid);
    const prev = positionOf(before, uid);
    return {
      podium,
      hits: podium.map((d, i) => Boolean(d && picks[i] === d)),
      // Joker (and joker 2): bonus when the driver is anywhere on the podium
      jokers: podium.map((d) => Boolean(d && submission && (submission.mainJolly === d || submission.mainJolly2 === d))),
      points: racePts(ranking.find((r) => r.id === uid), race.id),
      pos,
      moved: prev && pos ? prev - pos : 0,
    };
  }, [race, ranking, uid, submission]);

  if (!data) return null;
  return (
    <RaceRecapMoment
      open={open}
      eyebrow={`R${race.round} · ${t("motion.chequeredFlag")}`}
      title={race.name}
      podium={data.podium}
      hits={data.hits}
      jokers={data.jokers}
      points={data.points}
      standing={data.pos ? t("motion.inStandings", { pos: data.pos }) : ""}
      moved={data.moved}
      note={submission === null ? t("motion.noLineup") : undefined}
      hint={t("motion.tapToClose")}
      onClose={close}
    />
  );
}

LastRaceRecap.propTypes = {
  race: PropTypes.object,
  ranking: PropTypes.array.isRequired,
  seasonClosed: PropTypes.bool,
};

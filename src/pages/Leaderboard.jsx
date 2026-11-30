/**
 * @file Leaderboard.jsx
 * @description Real-time leaderboard component displaying current rankings with user avatars
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Card } from "react-bootstrap";
import { Link } from "react-router-dom";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import UserAvatar from "../components/UserAvatar";
import CountUp from "../components/CountUp";
import { Celebration } from "../components/Celebration";
import { isSplashActive } from "../utils/splash";
import { useMomentsIdle } from "../utils/moments";
import "../styles/cards.css";
import "../styles/home.css";
import "../styles/leaderboard.css";
import LogoLoader from "../components/LogoLoader";
import { useWarm } from "../hooks/useWarm";
import { watchRanking, loadUsers, loadRaces } from "../services/warmup";

const medals = ["🥇", "🥈", "🥉"];

/** Last scoring event whose reveal this device has played */
const REVEAL_KEY = "fanta-f1-rank-reveal";
/** Races whose perfect podium this device has celebrated */
const CELEBRATED_KEY = "fanta-f1-perfect-podium";

const readLS = (key) => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const writeLS = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
};
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Ease used for every row move */
const MOVE_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * Rows with positions (ties share the position) and the change since the last
 * scoring event: the end-of-season championship points once assigned, else
 * the last calculated race. "Before" = current total minus that event.
 * @param {Array<Object>} ranking - ranking docs by points descending
 * @param {Object|null} raceOrder - raceId → chronological index
 * @returns {Array<Object>} Rows (prevPts / prevPosition before the event, when known),
 *   with `eventKey` and `lastRaceId` attached to the array
 */
function buildRows(ranking, raceOrder) {
  const rawRows = ranking.map((d) => ({
    userId: d.id,
    name: d.name,
    pts: d.puntiTotali || 0,
    jolly: d.jolly ?? 0,
    photoURL: d.photoURL || "",
    pointsByRace: d.pointsByRace || {},
    championshipPts: d.championshipPts || 0,
  }));

  const assignPositions = (arr) => {
    let pos = 1;
    const map = {};
    arr.forEach((r, i) => {
      if (i > 0 && r.sortPts < arr[i - 1].sortPts) pos = i + 1;
      map[r.userId] = pos;
    });
    return map;
  };

  // Last calculated race by date. Until the race order is known no position
  // changes are shown, rather than guessing from IDs.
  const allRaceIds = new Set();
  rawRows.forEach((r) => Object.keys(r.pointsByRace).forEach((id) => allRaceIds.add(id)));
  let lastRaceId = null;
  if (raceOrder && Object.keys(raceOrder).length > 0 && allRaceIds.size > 0) {
    lastRaceId = [...allRaceIds].reduce((best, id) =>
      (raceOrder[id] || 0) > (raceOrder[best] || 0) ? id : best
    );
  }

  let currentPos = 1;
  const rows = rawRows.map((row, index) => {
    if (index > 0 && row.pts < rawRows[index - 1].pts) currentPos = index + 1;
    return { ...row, position: currentPos };
  });

  const championshipAssigned = rawRows.some((r) => r.championshipPts !== 0);
  const lastEventPts = (r) => {
    if (championshipAssigned) return r.championshipPts;
    const lastEntry = r.pointsByRace[lastRaceId];
    return lastEntry ? (lastEntry.mainPts || 0) + (lastEntry.sprintPts || 0) : 0;
  };
  if (championshipAssigned || (lastRaceId && allRaceIds.size > 1)) {
    const curr = rawRows.map((r) => ({ userId: r.userId, sortPts: r.pts })).sort((a, b) => b.sortPts - a.sortPts);
    const prev = rawRows.map((r) => ({ userId: r.userId, sortPts: r.pts - lastEventPts(r) })).sort((a, b) => b.sortPts - a.sortPts);
    const currPosMap = assignPositions(curr);
    const prevPosMap = assignPositions(prev);
    rows.forEach((r) => {
      const c = currPosMap[r.userId];
      const p = prevPosMap[r.userId];
      if (c != null && p != null) {
        r.posChange = p - c;
        r.prevPosition = p;
        r.prevPts = r.pts - lastEventPts(r);
      }
    });
    // One key per scoring event (and per recalculation of it): the reveal plays once per device
    const total = rawRows.reduce((sum, r) => sum + lastEventPts(r), 0);
    rows.eventKey = `${championshipAssigned ? "championship" : lastRaceId}:${total}`;
  }
  rows.lastRaceId = championshipAssigned ? null : lastRaceId;
  return rows;
}

function Leaderboard() {
  const { t } = useLanguage();
  const { user } = useAuth();

  // Shared live ranking, profiles and calendar (warm-up cache, refreshed in the background)
  const ranking = useWarm("ranking");
  const users = useWarm("users");
  const races = useWarm("races");
  useEffect(() => {
    watchRanking();
    loadUsers(true);
    loadRaces(true);
  }, []);

  const userProfiles = useMemo(() => {
    const profiles = {};
    Object.entries(users || {}).forEach(([id, data]) => {
      profiles[id] = { photoURL: data.photoURL || "", nickname: data.nickname || "" };
    });
    return profiles;
  }, [users]);

  const raceOrder = useMemo(() => {
    if (!races) return null;
    const map = {};
    races.forEach((r, i) => { map[r.id] = i + 1; });
    return map;
  }, [races]);

  const rows = useMemo(() => buildRows(ranking || [], raceOrder), [ranking, raceOrder]);
  const loading = ranking == null;
  const eventKey = rows.eventKey || null;

  /* ---------- Reveal: after a new calculation, play the move from the previous ranking ---------- */
  const [playedKey, setPlayedKey] = useState(() => readLS(REVEAL_KEY));
  const [justRevealed, setJustRevealed] = useState(false);
  // Once the final ranking has been on screen, never jump back to the old one
  // (e.g. the calendar arriving after the ranking)
  const shownFinal = useRef(false);
  const holding =
    Boolean(eventKey) && playedKey !== eventKey && !shownFinal.current && !reducedMotion() && rows.length > 1;

  useEffect(() => {
    if (!holding && rows.length > 0) shownFinal.current = true;
    // Nothing to play (reduced motion, first race): remember the event anyway
    if (!holding && eventKey && playedKey !== eventKey) writeLS(REVEAL_KEY, eventKey);
  }, [holding, rows.length, eventKey, playedKey]);

  // Rows as displayed: before the event while holding, else the live ranking
  const display = useMemo(() => {
    if (!holding) return rows;
    return rows
      .map((r, i) => ({ ...r, i, pts: r.prevPts ?? r.pts, position: r.prevPosition ?? r.position, posChange: undefined }))
      .sort((a, b) => b.pts - a.pts || a.i - b.i);
  }, [rows, holding]);

  // Plays once the card is on screen (not under the splash)
  const listRef = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = listRef.current;
    if (!el || visible) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return undefined;
    }
    let io;
    const observe = () => {
      io = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) {
            setVisible(true);
            io.disconnect();
          }
        },
        { threshold: 0.3 }
      );
      io.observe(el);
    };
    if (isSplashActive()) window.addEventListener("fantaf1:splash-hidden", observe, { once: true });
    else observe();
    return () => {
      window.removeEventListener("fantaf1:splash-hidden", observe);
      io?.disconnect();
    };
  }, [loading, visible]);

  // Not under a full-screen moment (e.g. the race recap): it would play unseen
  const momentsIdle = useMomentsIdle();
  useEffect(() => {
    if (!holding || !visible || !momentsIdle) return undefined;
    const timer = setTimeout(() => {
      writeLS(REVEAL_KEY, eventKey);
      setPlayedKey(eventKey);
      setJustRevealed(true);
    }, 500);
    return () => clearTimeout(timer);
  }, [holding, visible, momentsIdle, eventKey]);

  useEffect(() => {
    if (!justRevealed) return undefined;
    const timer = setTimeout(() => setJustRevealed(false), 2600);
    return () => clearTimeout(timer);
  }, [justRevealed]);

  /* ---------- FLIP: rows glide to their new place whenever the order changes ---------- */
  const rowRefs = useRef(new Map());
  const lastTops = useRef(new Map());
  const order = display.map((r) => r.userId).join(",");
  useLayoutEffect(() => {
    const tops = new Map();
    rowRefs.current.forEach((el, id) => tops.set(id, el.offsetTop));
    const prev = lastTops.current;
    lastTops.current = tops;
    if (prev.size === 0 || reducedMotion()) return;
    let n = 0;
    tops.forEach((top, id) => {
      const before = prev.get(id);
      const el = rowRefs.current.get(id);
      if (before == null || before === top || !el?.animate) return;
      el.animate(
        [{ transform: `translateY(${before - top}px)` }, { transform: "translateY(0)" }],
        { duration: justRevealed ? 900 : 550, delay: justRevealed ? Math.min(n++, 8) * 45 : 0, easing: MOVE_EASE, fill: "backwards" }
      );
    });
    // justRevealed only picks the timing; the move is driven by the order
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  const setRowRef = useCallback((id) => (el) => {
    if (el) rowRefs.current.set(id, el);
    else rowRefs.current.delete(id);
  }, []);

  /* ---------- Perfect podium on the last race: celebrate once per device ---------- */
  const [celebrate, setCelebrate] = useState(null);
  const lastRaceId = rows.lastRaceId;
  const myPerfect = Boolean(
    user?.uid && lastRaceId && rows.find((r) => r.userId === user.uid)?.pointsByRace?.[lastRaceId]?.perfectPodium === true
  );
  useEffect(() => {
    if (!myPerfect || !visible || holding || !momentsIdle) return undefined;
    let done = [];
    try { done = JSON.parse(readLS(CELEBRATED_KEY) || "[]"); } catch { done = []; }
    if (!Array.isArray(done) || done.includes(lastRaceId)) return undefined;
    // After the reveal has settled
    const timer = setTimeout(() => {
      writeLS(CELEBRATED_KEY, JSON.stringify([...done, lastRaceId].slice(-30)));
      setCelebrate(races?.find((r) => r.id === lastRaceId)?.name || "");
    }, justRevealed ? 1500 : 400);
    return () => clearTimeout(timer);
  }, [myPerfect, visible, holding, momentsIdle, lastRaceId, justRevealed, races]);
  const closeCelebration = useCallback(() => setCelebrate(null), []);

  const leaderPts = display[0]?.pts ?? 0;
  const finalById = useMemo(() => new Map(rows.map((r) => [r.userId, r])), [rows]);
  const finalLeader = rows[0]?.pts ?? 0;

  /** Screen-reader summary of a row, always with the current values */
  const rowLabel = (r) => {
    const parts = [`${r.position}.`, r.name, `${r.pts} ${t("common.points")}`];
    if (finalLeader - r.pts > 0) parts.push(`${t("leaderboard.gap")} -${finalLeader - r.pts}`);
    parts.push(`${t("leaderboard.jokers")} ${r.jolly}`);
    if (r.posChange > 0) parts.push(t("motion.movedUp", { n: r.posChange }));
    else if (r.posChange < 0) parts.push(t("motion.movedDown", { n: -r.posChange }));
    return parts.join(", ");
  };

  return (
    <Card className="fx-card leaderboard-card">
      <div className="fx-card-header">
        <h2 className="fx-card-title">{t("leaderboard.title")}</h2>
        {justRevealed && (
          <span className="lb-updated" role="status">{t("motion.rankingUpdated")}</span>
        )}
      </div>

      <Card.Body className="p-0">
        {loading ? (
          <div className="py-5 text-center">
            <LogoLoader label={t("common.loading")} />
          </div>
        ) : (
          <div className={`lb${justRevealed ? " is-revealing" : ""}`}>
            <div className="lb-head" aria-hidden="true">
              <span className="lb-pos">#</span>
              <span className="lb-name">{t("leaderboard.player")}</span>
              <span className="lb-pts">{t("common.points")}</span>
              <span className="lb-gap">{t("leaderboard.gap")}</span>
              <span className="lb-jolly">J</span>
              <span className="lb-change" />
            </div>
            <ol className="lb-list" ref={listRef} aria-label={t("leaderboard.title")}>
              {display.map((r) => {
                const final = finalById.get(r.userId) || r;
                const medal = r.position <= 3 ? medals[r.position - 1] : r.position;
                const gap = leaderPts - r.pts === 0 ? "—" : `-${leaderPts - r.pts}`;
                const avatarURL = r.photoURL || userProfiles[r.userId]?.photoURL || "";
                const change = r.posChange;
                const moved = justRevealed && change ? (change > 0 ? " is-climb" : " is-drop") : "";
                const classes = `lb-row${r.position <= 3 ? " is-top" : ""}${r.userId === user?.uid ? " is-me" : ""}${moved}`;

                return (
                  <li key={r.userId} ref={setRowRef(r.userId)} className="lb-item">
                    <Link to={`/participant/${r.userId}`} className={classes} aria-label={rowLabel(final)}>
                      <span className="lb-pos" aria-hidden="true">{medal}</span>
                      <span className="lb-name" aria-hidden="true">
                        <UserAvatar photoURL={avatarURL} name={r.name} size={20} />
                        <span className="text-truncate">{r.name}</span>
                      </span>
                      <CountUp className="lb-pts" value={r.pts} duration={justRevealed ? 1100 : 700} />
                      <span className="lb-gap" aria-hidden="true">{gap}</span>
                      <span className={`lb-jolly${r.jolly ? " has-jolly" : ""}`} aria-hidden="true">{r.jolly}</span>
                      <span className="lb-change" aria-hidden="true">
                        {change != null && (
                          <span className={`lb-change-badge ${change > 0 ? "is-up" : change < 0 ? "is-down" : "is-same"}`}>
                            {change > 0 ? "▲" : change < 0 ? "▼" : "•"}
                            <small>{Math.abs(change) || ""}</small>
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </Card.Body>

      <Celebration
        open={celebrate != null}
        badge="🏆"
        title={t("motion.perfectPodium")}
        subtitle={[celebrate, t("motion.jollyEarned")].filter(Boolean).join(" · ")}
        hint={t("motion.tapToClose")}
        onClose={closeCelebration}
      />
    </Card>
  );
}

export default React.memo(Leaderboard);

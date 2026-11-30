/**
 * @file Celebration.jsx
 * @description Full-screen moments that sit on top of the app without blocking it:
 * - <Celebration>: confetti (pure CSS) and a card, e.g. perfect podium / joker earned
 * - <LineupLockedIn>: start-lights sequence, then the three picks land on a timing board
 * - <RaceRecapMoment>: chequered band, the race result on the same board, your points
 * Both close by themselves, on tap and with Escape; with reduced motion they show
 * the final state with a plain fade (see moments.css).
 */

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import CountUp from "./CountUp";
import { useMomentRegistration } from "../utils/moments";
import "../styles/moments.css";

const CONFETTI_COLORS = ["#e10600", "#ffd400", "#ffffff", "#00d2be", "#ff8700", "#3671c6"];

/** Short vibration where supported (Android); iOS ignores it */
function buzz(pattern) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(pattern);
  } catch {
    /* not allowed (no user gesture, iframe): no haptics */
  }
}

/** Closes after `ms`, on Escape; `onClose` may change identity */
function useAutoClose(open, ms, onClose) {
  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(onClose, ms);
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, ms, onClose]);
}

function Confetti({ count = 42 }) {
  // Random but stable for the life of the overlay
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: Math.round(Math.random() * 100),
        drift: Math.round((Math.random() - 0.5) * 160),
        spin: Math.round(360 + Math.random() * 720) * (Math.random() < 0.5 ? -1 : 1),
        delay: Math.round(Math.random() * 450),
        dur: Math.round(1600 + Math.random() * 1100),
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        wide: Math.random() < 0.4,
      })),
    [count]
  );
  return (
    <div className="fx-confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <i
          key={i}
          className={p.wide ? "is-wide" : undefined}
          style={{
            left: `${p.x}%`,
            "--drift": `${p.drift}px`,
            "--spin": `${p.spin}deg`,
            "--delay": `${p.delay}ms`,
            "--dur": `${p.dur}ms`,
            background: p.color,
          }}
        />
      ))}
    </div>
  );
}

/**
 * Confetti and a centered card.
 * @param {Object} props
 * @param {boolean} props.open
 * @param {string} props.title
 * @param {string} [props.subtitle]
 * @param {string} [props.badge] - Big glyph/emoji above the title
 * @param {string} [props.hint] - Small "tap to close" line
 * @param {Function} props.onClose
 */
export function Celebration({ open, title, subtitle, badge = "🏆", hint, onClose }) {
  useAutoClose(open, 4200, onClose);
  useMomentRegistration(open);
  useEffect(() => {
    if (open) buzz([30, 60, 30, 60, 90]);
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="fx-moment fx-celebration" onClick={onClose} role="status" aria-live="polite">
      <Confetti />
      <div className="fx-moment-card">
        <div className="fx-celebration-badge" aria-hidden="true">{badge}</div>
        <div className="fx-moment-title">{title}</div>
        {subtitle && <div className="fx-moment-sub">{subtitle}</div>}
        {hint && <div className="fx-moment-hint">{hint}</div>}
      </div>
    </div>,
    document.body
  );
}

/**
 * Timing board: three dark rows (P1, P2, P3) that slide in one after another.
 * Shared by the lineup moment (your picks) and the race recap (the result,
 * with a tick on the picks you got right). Full names, ellipsis when too long.
 * @param {Object} props
 * @param {Array<string>} props.names - [P1, P2, P3]
 * @param {Array<boolean>} [props.hits] - rows you picked in that exact position (tick)
 * @param {Array<boolean>} [props.jokers] - rows that are your joker on the podium ("J")
 * @param {number} props.start - ms before the first row
 * @param {string} props.label - accessible summary
 */
function TimingBoard({ names = [], hits = [], jokers = [], start, label }) {
  return (
    <ol className="fx-board" aria-label={label}>
      {[0, 1, 2].map((i) => (
        <li key={i} className={`fx-board-row is-p${i + 1}`} style={{ "--d": `${start + i * 120}ms` }} aria-hidden="true">
          <span className="fx-board-pos">P{i + 1}</span>
          <span className="fx-board-name">{names[i] || "—"}</span>
          {jokers[i] && <span className="fx-board-hit is-joker">J</span>}
          {hits[i] && <span className="fx-board-hit">✓</span>}
        </li>
      ))}
    </ol>
  );
}

const boardLabel = (names = []) => names.map((p, i) => (p ? `P${i + 1} ${p}` : "")).filter(Boolean).join(", ");

/**
 * "Lineup locked in": five lights come on, go out, the picks land on the timing board.
 * Shown after the save has succeeded, so it never delays it.
 * @param {Object} props
 * @param {boolean} props.open
 * @param {Array<string>} props.picks - [P1, P2, P3] driver names
 * @param {string} props.title
 * @param {string} [props.subtitle] - e.g. race name, late penalty
 * @param {string} [props.hint]
 * @param {Function} props.onClose
 */
export function LineupLockedIn({ open, picks = [], title, subtitle, hint, onClose }) {
  useAutoClose(open, 4000, onClose);
  useMomentRegistration(open);
  useEffect(() => {
    // One tick per light, then a thump when they go out
    if (open) buzz([10, 110, 10, 110, 10, 110, 10, 110, 10, 260, 45]);
  }, [open]);
  if (!open) return null;

  return createPortal(
    <div className="fx-moment fx-locked" onClick={onClose} role="status" aria-live="polite">
      <div className="fx-moment-card fx-board-card">
        <div className="fx-lights" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="fx-light" style={{ "--i": i }} />
          ))}
        </div>
        <div className="fx-board-head fx-locked-head">
          {subtitle && <div className="fx-board-eyebrow">{subtitle}</div>}
          <div className="fx-moment-title">{title}</div>
        </div>
        <TimingBoard names={picks} start={1300} label={boardLabel(picks)} />
        {hint && <div className="fx-moment-hint">{hint}</div>}
      </div>
    </div>,
    document.body
  );
}

/**
 * Last race recap: a chequered band waves in, the race result lands on the same
 * timing board (ticks on your correct picks), then your points count up.
 * @param {Object} props
 * @param {boolean} props.open
 * @param {string} props.eyebrow - e.g. "R24 · Chequered flag"
 * @param {string} props.title - race name
 * @param {Array<string>} props.podium - [P1, P2, P3]
 * @param {Array<boolean>} [props.hits]
 * @param {Array<boolean>} [props.jokers]
 * @param {number} props.points - your points for that race
 * @param {string} props.standing - e.g. "6° in classifica"
 * @param {number} [props.moved] - places gained (+) or lost (-)
 * @param {string} [props.note] - e.g. "lineup not sent"
 * @param {string} [props.hint]
 * @param {Function} props.onClose
 */
export function RaceRecapMoment({ open, eyebrow, title, podium = [], hits = [], jokers = [], points = 0, standing, moved = 0, note, hint, onClose }) {
  useAutoClose(open, 5200, onClose);
  useMomentRegistration(open);
  // The points count from 0 once the board has landed
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!open) {
      setShown(0);
      return undefined;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setShown(points), reduced ? 0 : 950);
    return () => clearTimeout(timer);
  }, [open, points]);
  if (!open) return null;

  const tone = points > 0 ? "is-pos" : points < 0 ? "is-neg" : "";
  return createPortal(
    <div className="fx-moment fx-recap" onClick={onClose} role="status" aria-live="polite">
      <div className="fx-moment-card fx-board-card">
        <div className="fx-chequer" aria-hidden="true" />
        <div className="fx-board-head fx-recap-head">
          <div className="fx-board-eyebrow">{eyebrow}</div>
          <div className="fx-moment-title">{title}</div>
        </div>
        <TimingBoard names={podium} hits={hits} jokers={jokers} start={450} label={boardLabel(podium)} />
        <div className="fx-recap-me">
          <span className={`fx-recap-pts ${tone}`}>
            {points > 0 ? "+" : ""}
            <CountUp value={shown} duration={700} />
            <small> pt</small>
          </span>
          <span className="fx-recap-standing">
            {standing}
            {moved !== 0 && (
              <span className={`fx-recap-moved ${moved > 0 ? "is-up" : "is-down"}`}>
                {moved > 0 ? "▲" : "▼"}
                {Math.abs(moved)}
              </span>
            )}
          </span>
        </div>
        {note && <div className="fx-moment-sub">{note}</div>}
        {hint && <div className="fx-moment-hint">{hint}</div>}
      </div>
    </div>,
    document.body
  );
}

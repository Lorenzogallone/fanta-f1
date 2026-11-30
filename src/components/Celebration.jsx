/**
 * @file Celebration.jsx
 * @description Full-screen moments that sit on top of the app without blocking it:
 * - <Celebration>: confetti (pure CSS) and a card, e.g. perfect podium / joker earned
 * - <LineupLockedIn>: start-lights sequence, then the three picks settle on a podium
 * Both close by themselves, on tap and with Escape; with reduced motion they show
 * the final state with a plain fade (see moments.css).
 */

import { useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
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

/** Last word of a driver name, for the podium blocks */
const surname = (name = "") => name.trim().split(/\s+/).pop();

/**
 * "Lineup locked in": five lights come on, go out, the picks land on the podium.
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
  useAutoClose(open, 3600, onClose);
  useEffect(() => {
    // One tick per light, then a thump when they go out
    if (open) buzz([10, 110, 10, 110, 10, 110, 10, 110, 10, 260, 45]);
  }, [open]);
  if (!open) return null;

  // Podium order on screen: P2, P1, P3
  const steps = [
    { pos: 2, name: picks[1] },
    { pos: 1, name: picks[0] },
    { pos: 3, name: picks[2] },
  ];

  return createPortal(
    <div className="fx-moment fx-locked" onClick={onClose} role="status" aria-live="polite">
      <div className="fx-moment-card">
        <div className="fx-lights" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="fx-light" style={{ "--i": i }} />
          ))}
        </div>
        <div className="fx-moment-title fx-locked-title">{title}</div>
        {subtitle && <div className="fx-moment-sub fx-locked-sub">{subtitle}</div>}
        <ol className="fx-podium" aria-label={picks.filter(Boolean).map((p, i) => `P${i + 1} ${p}`).join(", ")}>
          {steps.map((s) => (
            <li key={s.pos} className={`fx-podium-step is-p${s.pos}`} aria-hidden="true">
              <span className="fx-podium-name">{surname(s.name)}</span>
              <span className="fx-podium-block">{s.pos}</span>
            </li>
          ))}
        </ol>
        {hint && <div className="fx-moment-hint">{hint}</div>}
      </div>
    </div>,
    document.body
  );
}

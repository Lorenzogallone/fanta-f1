/**
 * @file LastRaceFlag.jsx
 * @description PROTOTYPE - "Chequered flag" recap of the last race: a chequered
 * band waves in, the race podium drops onto a timing board (P3, P2, P1),
 * then your race points count up with your move in the standings.
 * Pure CSS (styles/lastrace.css); reduced motion shows the final state.
 */

import { useEffect, useState } from "react";
import CountUp from "./CountUp";
import "../styles/lastrace.css";

/**
 * @param {Object} props
 * @param {string} props.round - e.g. "R24"
 * @param {string} props.raceName
 * @param {Array<string>} props.podium - [P1, P2, P3] driver names
 * @param {Array<boolean>} [props.hits] - which of your picks matched P1..P3
 * @param {number} props.points - your points for that race
 * @param {number} props.position - your position after the race
 * @param {number} [props.moved] - places gained (+) or lost (-)
 */
export default function LastRaceFlag({ round, raceName, podium = [], hits = [], points, position, moved = 0 }) {
  // Count from 0 on first show
  const [pts, setPts] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setPts(points), 900);
    return () => clearTimeout(timer);
  }, [points]);

  return (
    <section className="fx-card lr-card" aria-label={`${raceName}: ${points} pt`}>
      <div className="lr-flag" aria-hidden="true" />
      <div className="lr-head">
        <span className="lr-round">{round} · Bandiera a scacchi</span>
        <h2 className="lr-title">{raceName}</h2>
      </div>
      <ol className="lr-board">
        {podium.map((name, i) => (
          <li key={i} className={`lr-row is-p${i + 1}`} style={{ "--d": `${(2 - i) * 140 + 280}ms` }}>
            <span className="lr-pos">P{i + 1}</span>
            <span className="lr-name">{name}</span>
            {hits[i] && <span className="lr-hit" title="Indovinato">✓</span>}
          </li>
        ))}
      </ol>
      <div className="lr-me">
        <div className="lr-me-pts">
          <span className="lr-plus">{points >= 0 ? "+" : ""}</span>
          <CountUp value={pts} duration={700} />
          <small> pt</small>
        </div>
        <div className="lr-me-pos">
          {position}° in classifica
          {moved !== 0 && (
            <span className={`lr-moved ${moved > 0 ? "is-up" : "is-down"}`}>
              {moved > 0 ? "▲" : "▼"}
              {Math.abs(moved)}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

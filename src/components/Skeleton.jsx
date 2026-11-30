/**
 * @file Skeleton.jsx
 * @description Grey placeholders shaped like the content that is loading, so the
 * page keeps its layout instead of flashing blank or a logo. The shimmer stops
 * under prefers-reduced-motion (skeleton.css).
 */
import React from "react";
import PropTypes from "prop-types";
import { useLanguage } from "../hooks/useLanguage";
import "../styles/skeleton.css";

/**
 * One placeholder block.
 * @param {Object} props
 * @param {number|string} [props.width="100%"]
 * @param {number|string} [props.height="1em"]
 * @param {boolean} [props.circle] - Round (avatars, badges)
 * @param {string} [props.className]
 * @param {Object} [props.style]
 */
export function SkeletonBlock({ width = "100%", height = "1em", circle = false, className = "", style }) {
  return (
    <span
      className={`sk-block${circle ? " is-circle" : ""} ${className}`}
      style={{ width, height, ...style }}
      aria-hidden="true"
    />
  );
}

SkeletonBlock.propTypes = {
  width: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  height: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  circle: PropTypes.bool,
  className: PropTypes.string,
  style: PropTypes.object,
};

/**
 * Placeholder rows of a list (leaderboard, picks): avatar + name + number.
 * @param {Object} props
 * @param {number} [props.rows=8]
 * @param {boolean} [props.avatar=true]
 */
export function SkeletonRows({ rows = 8, avatar = true }) {
  return (
    <div className="sk-rows" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div className="sk-row" key={i}>
          {avatar && <SkeletonBlock width={24} height={24} circle />}
          <SkeletonBlock width={`${45 + ((i * 17) % 30)}%`} height={14} />
          <SkeletonBlock width={36} height={14} className="ms-auto" />
        </div>
      ))}
    </div>
  );
}

SkeletonRows.propTypes = {
  rows: PropTypes.number,
  avatar: PropTypes.bool,
};

/**
 * A card-shaped placeholder: optional title line, then rows or a block.
 * @param {Object} props
 * @param {boolean} [props.title=true]
 * @param {number} [props.rows] - List rows inside the card
 * @param {number} [props.height] - Plain block height (when no rows)
 * @param {string} [props.className]
 */
export function SkeletonCard({ title = true, rows, height = 96, className = "" }) {
  return (
    <div className={`fx-card sk-card ${className}`} aria-hidden="true">
      {title && <SkeletonBlock width="40%" height={14} className="sk-title" />}
      {rows ? <SkeletonRows rows={rows} /> : <SkeletonBlock height={height} />}
    </div>
  );
}

SkeletonCard.propTypes = {
  title: PropTypes.bool,
  rows: PropTypes.number,
  height: PropTypes.number,
  className: PropTypes.string,
};

/**
 * Wrapper that announces the loading state once to screen readers.
 * @param {Object} props
 * @param {React.ReactNode} props.children
 * @param {string} [props.className]
 */
export default function Skeleton({ children, className = "", style }) {
  const { t } = useLanguage();
  return (
    <div className={`sk ${className}`} style={style} role="status" aria-busy="true" aria-label={t("common.loading")}>
      {children}
    </div>
  );
}

Skeleton.propTypes = {
  children: PropTypes.node,
  style: PropTypes.object,
  className: PropTypes.string,
};

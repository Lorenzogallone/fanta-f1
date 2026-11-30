/**
 * @file format.js
 * Plain helpers of the status language (no JSX): sign of a value and signed text.
 */

export const MINUS = "−";

/** Tones accepted by StatusPill */
export const TONES = ["positive", "negative", "warning", "info", "joker", "neutral", "live"];

/** Sign of a value: "pos" | "neg" | "zero" | "none" */
export const signOf = (v) =>
  v === null || v === undefined || Number.isNaN(v) ? "none" : v > 0 ? "pos" : v < 0 ? "neg" : "zero";

/** «+12» / «−3» / «0» / «—» as plain text (strings, <option>, aria labels) */
export const formatSigned = (v) => {
  const s = signOf(v);
  if (s === "none") return "—";
  if (s === "pos") return `+${v}`;
  if (s === "neg") return `${MINUS}${Math.abs(v)}`;
  return "0";
};

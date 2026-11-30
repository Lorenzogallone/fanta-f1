/**
 * @file ordinal.js
 * Position as an ordinal in the active language: «6°» in Italian, «6th» in English.
 */

/**
 * @param {number} n - Position (1-based)
 * @param {string} lang - "it" | "en"
 * @returns {string}
 */
export function ordinal(n, lang) {
  if (n == null || Number.isNaN(Number(n))) return "";
  if (lang !== "en") return `${n}°`;
  const s = ["th", "st", "nd", "rd"];
  const v = Number(n) % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

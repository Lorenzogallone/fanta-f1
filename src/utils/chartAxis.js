/**
 * @file chartAxis.js
 * Round y-axis bounds and ticks for a set of values (cumulative points chart).
 */

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

/**
 * @param {number[]} values - Plotted values (non-numbers are ignored)
 * @param {number} [maxTicks=6] - At most this many ticks
 * @returns {{ domain: [number, number], ticks: number[] } | null} null without values
 */
export function niceAxis(values, maxTicks = 6) {
  const nums = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (!nums.length) return null;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const range = Math.max(max - min, 1);
  const step = STEPS.find((s) => Math.ceil(range / s) + 1 <= maxTicks) || STEPS[STEPS.length - 1];
  // The bottom stops a small step under the lowest value (-3 → -10, not -50);
  // the labelled ticks stay on round multiples of the step
  const minor = step >= 10 ? step / 5 : 1;
  const lo = Math.floor(min / minor) * minor;
  const hi = Math.max(Math.ceil(max / step) * step, lo + step);
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step || 0; v <= hi; v += step) ticks.push(v);
  return { domain: [lo, hi], ticks };
}

/**
 * Ticks for a positions axis 1…n: every position up to 10, then an even step,
 * always ending on n (the last tick before n is dropped when it would crowd it).
 * @param {number} n - Lowest position shown (number of players)
 * @returns {number[]}
 */
export function positionTicks(n) {
  const last = Math.max(1, Math.round(n || 1));
  if (last <= 10) return Array.from({ length: last }, (_, i) => i + 1);
  const step = Math.ceil((last - 1) / 5);
  const ticks = [];
  for (let v = 1; v < last; v += step) ticks.push(v);
  if (last - ticks[ticks.length - 1] < step / 2) ticks.pop();
  ticks.push(last);
  return ticks;
}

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
  const lo = Math.floor(min / step) * step;
  const hi = Math.max(Math.ceil(max / step) * step, lo + step);
  const ticks = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  return { domain: [lo, hi], ticks };
}

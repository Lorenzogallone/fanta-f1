/**
 * @file CountUp.jsx
 * @description A number that counts from its previous value to the new one.
 * The text is written straight to the DOM on each frame (no React re-render per
 * frame); with reduced motion it just changes.
 */

import { useLayoutEffect, useRef } from "react";

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const easeOutCubic = (x) => 1 - (1 - x) ** 3;

/**
 * @param {Object} props
 * @param {number} props.value - Number to show
 * @param {number} [props.duration=900] - Count duration in ms
 * @param {number} [props.delay=0] - Wait before counting, in ms
 * @param {string} [props.className]
 */
export default function CountUp({ value, duration = 900, delay = 0, className }) {
  const ref = useRef(null);
  const shown = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const from = shown.current;
    const to = Number(value) || 0;
    if (from == null || from === to || reducedMotion()) {
      el.textContent = String(to);
      shown.current = to;
      return undefined;
    }

    let raf = 0;
    let start = 0;
    const tick = (now) => {
      if (!start) start = now + delay;
      const p = Math.min(1, Math.max(0, (now - start) / duration));
      const v = Math.round(from + (to - from) * easeOutCubic(p));
      if (shown.current !== v) {
        el.textContent = String(v);
        shown.current = v;
      }
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
    };
  }, [value, duration, delay]);

  return <span ref={ref} className={className} />;
}

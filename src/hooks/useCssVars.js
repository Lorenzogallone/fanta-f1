/**
 * @file useCssVars.js
 * Reads CSS custom properties (theme.css tokens) for code that needs real colour
 * values, e.g. chart libraries drawing SVG. Re-read on every theme change.
 */
import { useEffect, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";

const read = (names) => {
  if (typeof document === "undefined") return {};
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(names.map((n) => [n, style.getPropertyValue(n).trim()]));
};

/**
 * @param {string[]} names - Custom property names, e.g. ["--text-secondary"]
 * @returns {Object<string, string>} name → value for the active theme
 */
export function useCssVars(names) {
  const { theme } = useTheme();
  const key = names.join(",");
  const [values, setValues] = useState(() => read(names));
  // Passive effect: runs after ThemeProvider's layout effect has switched the
  // attributes on <html>, so the values are the new theme's
  useEffect(() => {
    setValues(read(key.split(",")));
  }, [theme, key]);
  return values;
}

/**
 * @file useThemeColors.js
 * Theme colours for inline styles, as CSS variables (theme.css), so they follow
 * the active theme without re-rendering.
 */
import { useTheme } from "../contexts/ThemeContext";

/**
 * @returns {Object} Colour values (CSS variable references) and the dark flag
 */
export const useThemeColors = () => {
  const { isDark } = useTheme();

  return {
    // Dark theme flag (for special conditions)
    isDark,
    accent: "var(--accent-red)",
    bgCard: "var(--bg-card)",
    bgHeader: "var(--bg-card)",
    bg: "var(--bg-primary)",
    text: "var(--text-primary)",
    textMuted: "var(--text-secondary)",
    success: "var(--tone-positive)",
    danger: "var(--tone-negative)",
    warning: "var(--tone-warning)",
    info: "var(--tone-info)",
  };
};

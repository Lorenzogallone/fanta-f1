/**
 * @file Icon.jsx
 * Small stroke icons for the status language (24x24 grid, currentColor,
 * same stroke as the bottom tab bar icons). Decorative by default.
 */
import PropTypes from "prop-types";

const PATHS = {
  check: <path d="M5 12.5 10 17.5 19 7" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  ban: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m5.6 5.6 12.8 12.8" />
    </>
  ),
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" />,
  "arrow-up": <path d="M12 19V5M6 11l6-6 6 6" />,
  "arrow-down": <path d="M12 5v14M6 13l6 6 6-6" />,
  "wifi-off": (
    <>
      <path d="M3 3l18 18" />
      <path d="M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.5-1.8M2 9.5a15 15 0 0 1 4.3-2.7M22 9.5A15 15 0 0 0 11 5.1" />
      <path d="M12 20h.01" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3 2 20h20z" />
      <path d="M12 10v4M12 17h.01" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
  minus: <path d="M5 12h14" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </>
  ),
  flag: (
    <>
      <path d="M5 21V4" />
      <path d="M5 4h13l-2 4 2 4H5" />
    </>
  ),
  // Admin rows and menus
  "chevron-right": <path d="m9 5 7 7-7 7" />,
  "chevron-left": <path d="m15 5-7 7 7 7" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />,
  unlock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 7.5-2" />
    </>
  ),
};

/** Names accepted by <Icon name /> */
export const ICON_NAMES = Object.keys(PATHS);

/**
 * Inline SVG icon.
 * @param {Object} props
 * @param {string} props.name - one of ICON_NAMES
 * @param {number} [props.size=16] - px
 * @param {string} [props.title] - accessible name; without it the icon is hidden from screen readers
 * @param {string} [props.className]
 * @returns {JSX.Element|null}
 */
export default function Icon({ name, size = 16, title, className }) {
  const shape = PATHS[name];
  if (!shape) return null;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={size <= 14 ? 2.4 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `st-icon ${className}` : "st-icon"}
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": "true", focusable: "false" })}
    >
      {title && <title>{title}</title>}
      {shape}
    </svg>
  );
}

Icon.propTypes = {
  name: PropTypes.oneOf(ICON_NAMES).isRequired,
  size: PropTypes.number,
  title: PropTypes.string,
  className: PropTypes.string,
};

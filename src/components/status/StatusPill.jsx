/**
 * @file StatusPill.jsx
 * A state with a word: «Calcolata», «In ritardo −3», «Sprint», «Jolly»…
 * Tinted background, text and icon in the tone colour. Only «Live» is solid.
 */
import PropTypes from "prop-types";
import Icon, { ICON_NAMES } from "./Icon";
import { TONES } from "./format";
import "../../styles/status.css";

/**
 * @param {Object} props
 * @param {string} [props.tone="neutral"] - one of TONES
 * @param {string} [props.icon] - icon name (12px)
 * @param {React.ReactNode} props.label - visible text
 * @param {string} [props.ariaLabel] - full text for screen readers when the label is short (e.g. «2»)
 * @param {boolean} [props.compact] - 18px instead of 22px
 * @param {boolean} [props.solid] - filled (only «Live»)
 * @param {boolean} [props.pulse] - pulsing dot before the label (Live)
 * @param {string} [props.className]
 * @param {string} [props.title]
 * @returns {JSX.Element}
 */
export default function StatusPill({ tone = "neutral", icon, label, ariaLabel, compact = false, solid = false, pulse = false, className, title }) {
  return (
    <span
      className={className ? `st-pill ${className}` : "st-pill"}
      data-tone={tone}
      data-compact={compact || undefined}
      data-solid={solid || undefined}
      title={title}
    >
      {pulse && <span className="st-pill-pulse" aria-hidden="true" />}
      {icon && <Icon name={icon} size={compact ? 11 : 12} />}
      {ariaLabel ? (
        <>
          <span aria-hidden="true">{label}</span>
          <span className="visually-hidden">{ariaLabel}</span>
        </>
      ) : (
        <span>{label}</span>
      )}
    </span>
  );
}

StatusPill.propTypes = {
  tone: PropTypes.oneOf(TONES),
  icon: PropTypes.oneOf(ICON_NAMES),
  label: PropTypes.node.isRequired,
  ariaLabel: PropTypes.string,
  compact: PropTypes.bool,
  solid: PropTypes.bool,
  pulse: PropTypes.bool,
  className: PropTypes.string,
  title: PropTypes.string,
};

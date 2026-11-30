/**
 * @file StatusDot.jsx
 * A state inside a list row: 8px dot + 14px text in the tone colour
 * («Inviata», «Da inviare», «Non inviata»).
 */
import PropTypes from "prop-types";
import "../../styles/status.css";

/**
 * @param {Object} props
 * @param {string} [props.tone="neutral"] - positive | negative | warning | info | joker | neutral
 * @param {React.ReactNode} props.label - visible text (always present)
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function StatusDot({ tone = "neutral", label, className }) {
  return (
    <span className={className ? `st-dot ${className}` : "st-dot"} data-tone={tone}>
      <span className="st-dot-mark" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

StatusDot.propTypes = {
  tone: PropTypes.oneOf(["positive", "negative", "warning", "info", "joker", "neutral"]),
  label: PropTypes.node.isRequired,
  className: PropTypes.string,
};

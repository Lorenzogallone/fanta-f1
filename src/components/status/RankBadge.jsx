/**
 * @file RankBadge.jsx
 * Position in a standing: 1 · 2 · 3 in a gold / silver / bronze circle (24px),
 * plain number from 4 on. Replaces the medal emoji.
 */
import PropTypes from "prop-types";
import "../../styles/status.css";

/**
 * @param {Object} props
 * @param {number} props.position
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function RankBadge({ position, className }) {
  const podium = position >= 1 && position <= 3;
  return (
    <span className={`st-rank${className ? ` ${className}` : ""}`} data-podium={podium ? position : undefined}>
      {position}
    </span>
  );
}

RankBadge.propTypes = {
  position: PropTypes.number.isRequired,
  className: PropTypes.string,
};

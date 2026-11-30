/**
 * @file Delta.jsx
 * Signed number: «+12», «−3», «0». Tabular figures, weight 600, colour from the
 * sign (zero neutral). With `arrow`, a position change: ↑2, ↓1, «=».
 */
import PropTypes from "prop-types";
import Icon from "./Icon";
import { useLanguage } from "../../hooks/useLanguage";
import { MINUS, signOf, formatSigned } from "./format";
import "../../styles/status.css";

/**
 * @param {Object} props
 * @param {number|null} props.value
 * @param {boolean} [props.arrow] - position change: arrow + absolute value, «=» when 0
 * @param {boolean} [props.plain] - no «+» on positive values (totals that are still coloured)
 * @param {React.ReactNode} [props.children] - replaces the number (e.g. <CountUp>), keeps tone and sign
 * @param {React.ReactNode} [props.suffix] - after the number (e.g. «pt»)
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function Delta({ value, arrow = false, plain = false, children, suffix, className }) {
  const { t } = useLanguage();
  const sign = signOf(value);
  const cls = className ? `st-delta ${className}` : "st-delta";

  if (arrow) {
    const sr =
      sign === "pos" ? t("motion.movedUp", { n: value }) : sign === "neg" ? t("motion.movedDown", { n: -value }) : t("status.unchanged");
    return (
      <span className={cls} data-sign={sign}>
        <span aria-hidden="true" className="st-delta-arrow">
          {sign === "pos" && <Icon name="arrow-up" size={12} />}
          {sign === "neg" && <Icon name="arrow-down" size={12} />}
          {sign === "pos" || sign === "neg" ? Math.abs(value) : "="}
        </span>
        <span className="visually-hidden">{sr}</span>
      </span>
    );
  }

  let body;
  if (children !== undefined) {
    body = (
      <>
        {sign === "pos" && !plain ? "+" : sign === "neg" ? MINUS : ""}
        {children}
      </>
    );
  } else {
    body = plain && sign === "pos" ? value : formatSigned(value);
  }
  return (
    <span className={cls} data-sign={sign}>
      {body}
      {suffix}
    </span>
  );
}

Delta.propTypes = {
  value: PropTypes.number,
  arrow: PropTypes.bool,
  plain: PropTypes.bool,
  children: PropTypes.node,
  suffix: PropTypes.node,
  className: PropTypes.string,
};

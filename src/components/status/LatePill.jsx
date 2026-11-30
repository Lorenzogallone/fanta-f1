/**
 * @file LatePill.jsx
 * «In ritardo −3»: the late submission state, one form everywhere.
 */
import PropTypes from "prop-types";
import StatusPill from "./StatusPill";
import { formatSigned } from "./format";
import { TIME_CONSTANTS } from "../../constants/racing";
import { useLanguage } from "../../hooks/useLanguage";

/**
 * @param {Object} props
 * @param {boolean} [props.compact]
 * @param {string} [props.className]
 * @returns {JSX.Element}
 */
export default function LatePill({ compact = false, className }) {
  const { t } = useLanguage();
  return (
    <StatusPill
      tone="warning"
      icon="clock"
      compact={compact}
      className={className}
      label={t("status.late", { pts: formatSigned(TIME_CONSTANTS.LATE_SUBMISSION_PENALTY) })}
    />
  );
}

LatePill.propTypes = {
  compact: PropTypes.bool,
  className: PropTypes.string,
};

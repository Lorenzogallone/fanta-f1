/**
 * @file AdminUi.jsx
 * @description Shared building blocks of the admin area, so every section looks
 * and behaves the same:
 * - SectionTitle: the one section header (12px, 600, uppercase, muted)
 * - AdminList / AdminRow: flat list with rows of at least 48px
 * - BusyButton: button with the spinner inside while its action runs
 * - AdminSheet: the edit sheet (full screen on phones, over the tab bar)
 * - ConfirmStep: the confirmation, by danger level. It replaces the content of
 *   the sheet or card it belongs to (never a modal over a modal).
 *     L1 harmless save / switch → no confirmation, just a toast
 *     L2 calculate, rewrite or delete one item, cancel a race → summary + explicit verb
 *     L3 restore, delete race, reset → typed word
 */

import { useEffect, useId, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { Button, Form, Modal, Spinner } from "react-bootstrap";
import { Icon } from "../../../components/status";
import { useLanguage } from "../../../hooks/useLanguage";

/* ── Section header ── */
export function SectionTitle({ children, action, id }) {
  return (
    <div className="admin-group-head">
      <h2 className="admin-group-title" id={id}>{children}</h2>
      {action}
    </div>
  );
}
SectionTitle.propTypes = { children: PropTypes.node.isRequired, action: PropTypes.node, id: PropTypes.string };

/* ── List ── */
export function AdminList({ children, label, className = "" }) {
  return (
    <ul className={`admin-list ${className}`} aria-label={label}>
      {children}
    </ul>
  );
}
AdminList.propTypes = { children: PropTypes.node, label: PropTypes.string, className: PropTypes.string };

/**
 * One list row. The main area is a button (onClick), a link (to) or plain text;
 * `aside` holds controls that sit outside the main tap area (switches, menus).
 */
export function AdminRow({ title, meta, trailing, onClick, to, aside, chevron, muted, disabled, ariaLabel }) {
  const body = (
    <>
      <span className="admin-row-text">
        <span className="admin-row-title">{title}</span>
        {meta && <span className="admin-row-meta">{meta}</span>}
      </span>
      {trailing && <span className="admin-row-trailing">{trailing}</span>}
      {chevron && <Icon name="chevron-right" size={16} />}
    </>
  );
  return (
    <li className={`admin-row${muted ? " is-muted" : ""}`}>
      {to ? (
        <Link to={to} className="admin-row-main" aria-label={ariaLabel}>{body}</Link>
      ) : onClick ? (
        <button type="button" className="admin-row-main" onClick={onClick} disabled={disabled} aria-label={ariaLabel}>
          {body}
        </button>
      ) : (
        <div className="admin-row-main">{body}</div>
      )}
      {aside && <div className="admin-row-aside">{aside}</div>}
    </li>
  );
}
AdminRow.propTypes = {
  title: PropTypes.node.isRequired,
  meta: PropTypes.node,
  trailing: PropTypes.node,
  onClick: PropTypes.func,
  to: PropTypes.string,
  aside: PropTypes.node,
  chevron: PropTypes.bool,
  muted: PropTypes.bool,
  disabled: PropTypes.bool,
  ariaLabel: PropTypes.string,
};

/** Quiet empty / note line inside a section */
export function AdminNote({ children, className = "" }) {
  return <p className={`admin-note ${className}`}>{children}</p>;
}
AdminNote.propTypes = { children: PropTypes.node, className: PropTypes.string };

/* ── Buttons ── */
/**
 * Bootstrap button with the spinner inside while busy (label stays readable for
 * screen readers). `danger` = destructive trigger: red text, no fill.
 */
export function BusyButton({ busy, children, variant = "primary", danger, className = "", disabled, ...rest }) {
  const v = danger ? "link" : variant === "primary" ? "danger" : variant;
  return (
    <Button
      variant={v}
      className={`admin-btn${danger ? " is-destructive" : ""} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy && <Spinner as="span" animation="border" size="sm" className="me-2" aria-hidden="true" />}
      {children}
    </Button>
  );
}
BusyButton.propTypes = {
  busy: PropTypes.bool,
  children: PropTypes.node,
  variant: PropTypes.string,
  danger: PropTypes.bool,
  className: PropTypes.string,
  disabled: PropTypes.bool,
};

/* ── Sheet ── */
/**
 * Edit sheet: full screen below 576px (covers the bottom tab bar), centered
 * dialog above. While busy it can't be dismissed.
 */
export function AdminSheet({ show, onHide, title, subtitle, busy, children, footer, onExited }) {
  const { t } = useLanguage();
  const titleId = useId();
  return (
    <Modal
      show={show}
      onHide={() => { if (!busy) onHide(); }}
      onExited={onExited}
      fullscreen="sm-down"
      centered
      scrollable
      className="admin-sheet"
      aria-labelledby={titleId}
      backdrop={busy ? "static" : true}
      keyboard={!busy}
    >
      <Modal.Header>
        <div className="admin-sheet-titles">
          <Modal.Title id={titleId} as="h2" className="admin-sheet-title">{title}</Modal.Title>
          {subtitle && <div className="admin-sheet-subtitle">{subtitle}</div>}
        </div>
        <button type="button" className="admin-icon-btn" onClick={onHide} disabled={busy} aria-label={t("common.close")}>
          <Icon name="x" size={20} />
        </button>
      </Modal.Header>
      <Modal.Body>{children}</Modal.Body>
      {footer && <Modal.Footer className="admin-sheet-footer">{footer}</Modal.Footer>}
    </Modal>
  );
}
AdminSheet.propTypes = {
  show: PropTypes.bool.isRequired,
  onHide: PropTypes.func.isRequired,
  title: PropTypes.node.isRequired,
  subtitle: PropTypes.node,
  busy: PropTypes.bool,
  children: PropTypes.node,
  footer: PropTypes.node,
  onExited: PropTypes.func,
};

/* ── Confirmation ── */
/**
 * The confirmation step (L2 / L3). Rendered in place of the sheet or card
 * content; «Indietro» goes back to it.
 * @param {Object} props
 * @param {2|3} [props.level=2]
 * @param {React.ReactNode} [props.title]
 * @param {React.ReactNode} props.summary - what will happen, in plain words
 * @param {string} props.verb - explicit action («Calcola per 8 giocatori»)
 * @param {string} [props.word] - L3: the word to type
 * @param {boolean} [props.busy]
 * @param {Function} props.onConfirm
 * @param {Function} props.onBack
 */
export function ConfirmStep({ level = 2, title, summary, verb, word, busy, onConfirm, onBack }) {
  const { t } = useLanguage();
  const [typed, setTyped] = useState("");
  const inputId = useId();
  const ref = useRef(null);
  // It replaces a longer form: bring its top into view (page or sheet body)
  useEffect(() => { ref.current?.scrollIntoView?.({ block: "start" }); }, []);
  const ok = level < 3 || typed.trim() === word; // exact, as the old RESTORE / RESET checks
  return (
    <form
      ref={ref}
      className="admin-confirm"
      onSubmit={(e) => { e.preventDefault(); if (ok && !busy) onConfirm(); }}
    >
      {title && <h3 className="admin-confirm-title">{title}</h3>}
      <div className="admin-confirm-summary">{summary}</div>
      {level === 3 && (
        <Form.Group className="mb-3" controlId={inputId}>
          <Form.Label className="admin-label">{t("adminHub.typeToConfirm", { word })}</Form.Label>
          <Form.Control
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={word}
            disabled={busy}
          />
        </Form.Group>
      )}
      <div className="admin-actions">
        <BusyButton type="submit" busy={busy} disabled={!ok} className="w-100">{verb}</BusyButton>
        <Button variant="link" className="admin-btn admin-btn-quiet w-100" onClick={onBack} disabled={busy}>
          {t("common.back")}
        </Button>
      </div>
    </form>
  );
}
ConfirmStep.propTypes = {
  level: PropTypes.oneOf([2, 3]),
  title: PropTypes.node,
  summary: PropTypes.node.isRequired,
  verb: PropTypes.string.isRequired,
  word: PropTypes.string,
  busy: PropTypes.bool,
  onConfirm: PropTypes.func.isRequired,
  onBack: PropTypes.func.isRequired,
};

/** Label / value lines used in confirmation summaries */
export function SummaryList({ items }) {
  return (
    <dl className="admin-summary">
      {items.filter(Boolean).map(([label, value], i) => (
        <div key={i} className="admin-summary-row">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
SummaryList.propTypes = { items: PropTypes.array.isRequired };

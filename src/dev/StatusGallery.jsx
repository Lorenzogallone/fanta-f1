/**
 * @file StatusGallery.jsx
 * @description DEV ONLY (opened from MotionLab, never in the production bundle):
 * every state of the status language in the current theme, plus the dark
 * surfaces (photo hero, timing board). Switch the theme to see the other one.
 */
import PropTypes from "prop-types";
import { useLanguage } from "../hooks/useLanguage";
import { Delta, Icon, ICON_NAMES, LatePill, RankBadge, StatusDot, StatusPill } from "../components/status";

const panel = {
  padding: 16,
  borderRadius: 12,
  background: "var(--bg-primary)",
  color: "var(--text-primary)",
  border: "1px solid var(--border-color)",
};

const row = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, margin: "6px 0 14px" };
const h = { fontSize: 12, fontWeight: 600, color: "var(--text-secondary)", margin: 0 };

function Group({ title, children }) {
  return (
    <>
      <p style={h}>{title}</p>
      <div style={row}>{children}</div>
    </>
  );
}

Group.propTypes = { title: PropTypes.string.isRequired, children: PropTypes.node };

function States() {
  const { t } = useLanguage();
  return (
    <>
      <Group title="Punteggio · Delta">
        <Delta value={12} />
        <Delta value={-3} />
        <Delta value={0} />
        <Delta value={null} />
        <Delta value={49} plain suffix=" pt" />
      </Group>
      <Group title="Posizione · Delta freccia e podio">
        <Delta value={2} arrow />
        <Delta value={-1} arrow />
        <Delta value={0} arrow />
        <RankBadge position={1} />
        <RankBadge position={2} />
        <RankBadge position={3} />
        <RankBadge position={4} />
      </Group>
      <Group title="Gara">
        <StatusPill tone="live" solid pulse label={t("status.live")} />
        <StatusPill tone="neutral" icon="check" label={t("status.done")} />
        <StatusPill tone="neutral" icon="clock" label={t("status.upcoming")} />
        <StatusPill tone="neutral" icon="bolt" label={t("status.sprint")} />
        <StatusPill tone="negative" icon="ban" label={t("status.cancelled")} />
        <StatusPill tone="negative" icon="ban" label={t("status.sprintCancelled")} />
        <StatusPill tone="positive" icon="check" label={t("status.calculated")} />
        <StatusPill tone="warning" icon="clock" label={t("status.toCalculate")} />
      </Group>
      <Group title="Formazione">
        <StatusDot tone="positive" label={t("status.submitted")} />
        <StatusDot tone="warning" label={t("status.toSubmit")} />
        <StatusDot tone="negative" label={t("status.missed")} />
      </Group>
      <Group title="Formazione · pill">
        <LatePill />
        <StatusPill tone="positive" label={t("status.open")} />
        <StatusPill tone="neutral" icon="lock" label={t("status.closed")} />
        <StatusPill tone="neutral" icon="lock" label={t("status.hidden")} />
        <StatusPill tone="neutral" icon="user" compact label={t("status.you")} />
      </Group>
      <Group title="Jolly · raddoppio">
        <StatusPill tone="joker" icon="star" label={t("status.jokers", { count: 2 })} />
        <StatusPill tone="joker" icon="star" label={t("status.joker")} />
        <StatusPill tone="joker" icon="star" label={t("status.jokerN", { n: 2 })} />
        <StatusPill tone="info" label={t("status.double")} ariaLabel={t("status.doublePoints")} />
      </Group>
      <Group title="Sistema">
        <StatusPill tone="warning" icon="wifi-off" label={t("status.offline")} />
        <StatusDot tone="positive" label="Attive" />
        <StatusDot tone="neutral" label="Disattivate" />
      </Group>
      <Group title="Compatte">
        <StatusPill tone="neutral" icon="bolt" compact label={t("status.sprint")} />
        <LatePill compact />
        <StatusPill tone="info" compact label={t("status.double")} />
        <StatusPill tone="joker" compact label="2" ariaLabel={t("status.jokers", { count: 2 })} />
      </Group>
    </>
  );
}

export default function StatusGallery({ onClose }) {
  return (
    <div
      role="dialog"
      aria-label="Status gallery"
      style={{ position: "fixed", inset: 0, zIndex: 2200, overflow: "auto", padding: 16, background: "var(--bg-secondary)" }}
    >
      <button type="button" onClick={onClose} style={{ float: "right", border: 0, background: "none", fontSize: 22, color: "var(--text-primary)" }} aria-label="Chiudi">
        ×
      </button>
      <h2 style={{ fontSize: 20, margin: "0 0 12px" }}>Stati</h2>
      <div style={panel}>
        <States />
      </div>
      <h2 style={{ fontSize: 16, margin: "20px 0 8px" }}>Superfici scure (foto, tabellone)</h2>
      <div className="home-hero has-photo" style={{ ...panel, background: "rgb(16, 16, 18)", color: "#fff", border: 0 }}>
        <States />
      </div>
      <h2 style={{ fontSize: 16, margin: "20px 0 8px" }}>Icone</h2>
      <div style={{ ...panel, ...row }}>
        {ICON_NAMES.map((n) => (
          <span key={n} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
            <Icon name={n} size={16} /> {n}
          </span>
        ))}
      </div>
    </div>
  );
}

StatusGallery.propTypes = { onClose: PropTypes.func.isRequired };

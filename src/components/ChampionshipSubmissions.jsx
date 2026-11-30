/**
 * @file ChampionshipSubmissions.jsx
 * Displays championship lineup submissions from all users.
 */
import React, { useState, useEffect } from "react";
import PropTypes from "prop-types";
import { Card, Table, Alert, Image } from "react-bootstrap";
import { collection, getDocs } from "firebase/firestore";
import { db } from "../services/firebase";
import { useF1Data } from "../hooks/useF1Data";
import { useLanguage } from "../hooks/useLanguage";
import { ordinal } from "../utils/ordinal";
import { error as logError } from "../utils/logger";
import LogoLoader from "./LogoLoader";
import { Delta, Icon, StatusPill } from "./status";
import "../styles/lineup.css";

/** "Andrea Kimi Antonelli" → "Antonelli", "Carlos Sainz Jr." → "Sainz Jr." (cards are narrow; the full name is in the title) */
const surname = (name) => {
  const parts = String(name || "").trim().split(/\s+/);
  if (parts.length < 2) return name;
  const suffix = /^(jr|sr)\.?$/i.test(parts[parts.length - 1]);
  return parts.slice(suffix ? -2 : -1).join(" ");
};

/**
 * One row of three picks (1° 2° 3°): team logo and name on one line each, with ellipsis.
 * @param {Object} props
 * @param {string} props.label - Row label (Piloti / Costruttori)
 * @param {Array<{key: string, logo: ?string, name: string, full: string}>} props.items
 */
function PickRow({ label, items }) {
  const { currentLanguage } = useLanguage();
  return (
    <div className="champ-sub-row">
      <div className="champ-sub-label">{label}</div>
      <ol className="champ-sub-picks">
        {[0, 1, 2].map((i) => {
          const it = items[i];
          return (
            <li key={it?.key || i} className="champ-sub-pick" title={it?.full}>
              <span className="champ-sub-pos">{ordinal(i + 1, currentLanguage)}</span>
              <span className="champ-sub-name">
                {it?.logo && <img src={it.logo} alt="" loading="lazy" />}
                <span className="champ-sub-text">{it ? it.name : "—"}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

PickRow.propTypes = {
  label: PropTypes.string.isRequired,
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
};

/**
 * Shows all submitted championship lineups with top 3 drivers and constructors.
 * @param {Object} props - Component props
 * @param {number} props.refresh - Timestamp to trigger data refresh
 * @returns {JSX.Element} Championship submissions: cards, or a table when the card is wide
 */
export default function ChampionshipSubmissions({ refresh, currentUserId = null, deadlineMs = null, showPoints = false }) {
  const { t, currentLanguage } = useLanguage();
  const { getDriverTeam, getTeamLogo } = useF1Data();
  const [subs, setSubs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const snap = await getDocs(collection(db, "ranking"));
        const list = snap.docs
          .map((d) => {
            const data = d.data();
            const pilots = Array.isArray(data.championshipPiloti) ? data.championshipPiloti : [];
            const constructors = Array.isArray(data.championshipCostruttori) ? data.championshipCostruttori : [];
            // Skip users who never submitted a championship lineup
            if (pilots.length > 0 || constructors.length > 0) {
              return {
                id: d.id,
                name: data.name || d.id,
                pilots,
                constructors,
                points: data.championshipPts ?? 0,
              };
            }
            return null;
          })
          .filter(Boolean);
        setSubs(list);
      } catch (e) {
        logError(e);
        setError(t("history.unableToLoadLineups"));
      } finally {
        setLoading(false);
      }
    })();
  }, [refresh]);

  if (loading) {
    return (
      <Card className="mt-4 shadow">
        <Card.Body className="text-center">
          <LogoLoader />
        </Card.Body>
      </Card>
    );
  }

  if (error) {
    return (
      <Alert variant="danger" className="mt-4">
        {error}
      </Alert>
    );
  }

  if (!subs.length) {
    return (
      <Alert variant="info" className="mt-4">
        {t("history.noChampionship")}
      </Alert>
    );
  }

  // Visibility: before deadline, only show own submission
  const deadlinePassed = !deadlineMs || Date.now() >= deadlineMs;
  const visibleSubs = currentUserId && !deadlinePassed
    ? subs.filter(s => s.id === currentUserId)
    : subs;

  const accentColor = "var(--accent-red)";
  const bgCard = "var(--bg-card)";

  return (
    <Card
      className="mt-4 shadow h-100"
      style={{
        borderLeft: `4px solid ${accentColor}`,
        backgroundColor: bgCard
      }}
    >
      <Card.Body>
        <Card.Title className="text-center mb-3">
          {t("history.formationsAndPoints")} ({visibleSubs.length})
        </Card.Title>

        {/* Visibility warning */}
        {currentUserId && !deadlinePassed && (
          <Alert variant="warning" className="mb-3">
            <Icon name="lock" size={14} className="me-1" />
            {t("championshipForm.othersHidden")}
          </Alert>
        )}

        {visibleSubs.length === 0 ? (
          <Alert variant="info">{t("history.noChampionship")}</Alert>
        ) : (
        <div className="champ-subs">
          {/* Narrow (phones, half-width columns): one card per player, no sideways scroll */}
          <div className="champ-subs-cards">
            {visibleSubs.map((s) => {
              const isMe = s.id === currentUserId;
              const drivers = s.pilots.map((p) => {
                const team = getDriverTeam(p);
                return { key: p, full: p, name: surname(p), logo: team ? getTeamLogo(team) : null };
              });
              const teams = s.constructors.map((c) => ({ key: c, full: c, name: c, logo: getTeamLogo(c) }));
              return (
                <div key={s.id} className={`champ-sub-card${isMe ? " is-me" : ""}`}>
                  <div className="champ-sub-head">
                    <span className="champ-sub-player">
                      {s.name}
                      {isMe && <StatusPill tone="neutral" icon="user" compact label={t("status.you")} className="ms-2" />}
                    </span>
                    {showPoints && <Delta value={s.points} className="champ-sub-pts" />}
                  </div>
                  <PickRow label={t("history.drivers")} items={drivers} />
                  <PickRow label={t("history.constructors")} items={teams} />
                </div>
              );
            })}
          </div>

          {/* Wide card (desktop): the table, without a «#» column (the order is not a ranking) */}
        <div className="champ-subs-table table-responsive">
          <Table striped bordered hover size="sm" className="mb-0 align-middle">
            <thead>
              <tr>
                <th>{t("leaderboard.player")}</th>
                <th>{t("history.topDrivers")}</th>
                <th>{t("history.topConstructors")}</th>
                {showPoints && <th className="text-center">{t("common.points")}</th>}
              </tr>
            </thead>
            <tbody>
              {visibleSubs.map((s) => (
                <tr key={s.id}>
                  <td>
                    {s.name}
                    {s.id === currentUserId && <StatusPill tone="neutral" icon="user" compact label={t("status.you")} className="ms-2" />}
                  </td>
                  <td>
                    {s.pilots.map((p, i) => {
                      const team = getDriverTeam(p);
                      const logo = team ? getTeamLogo(team) : null;
                      return (
                        <span
                          key={p}
                          className="d-inline-flex align-items-center me-3"
                          style={{ gap: "0.25rem" }}
                        >
                          <strong>{ordinal(i + 1, currentLanguage)}</strong>
                          {logo && (
                            <Image
                              src={logo}
                              alt={team}
                              height={24}
                              style={{ objectFit: "contain" }}
                            />
                          )}
                          <span>{p}</span>
                        </span>
                      );
                    })}
                  </td>
                  <td>
                    {s.constructors.map((c, i) => {
                      const logo = getTeamLogo(c);
                      return (
                        <span
                          key={c}
                          className="d-inline-flex align-items-center me-3"
                          style={{ gap: "0.25rem" }}
                        >
                          <strong>{ordinal(i + 1, currentLanguage)}</strong>
                          {logo && (
                            <Image
                              src={logo}
                              alt={c}
                              height={24}
                              style={{ objectFit: "contain" }}
                            />
                          )}
                          <span>{c}</span>
                        </span>
                      );
                    })}
                  </td>
                  {showPoints && <td className="text-center fw-bold">{s.points}</td>}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        </div>
        )}
      </Card.Body>
    </Card>
  );
}

ChampionshipSubmissions.propTypes = {
  refresh: PropTypes.number,
  currentUserId: PropTypes.string,
  deadlineMs: PropTypes.number,
  showPoints: PropTypes.bool,
};
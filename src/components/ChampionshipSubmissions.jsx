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
import { useTheme } from "../contexts/ThemeContext";
import { useLanguage } from "../hooks/useLanguage";
import { error as logError } from "../utils/logger";
import LogoLoader from "./LogoLoader";
import { Icon } from "./status";

/**
 * Shows all submitted championship lineups with top 3 drivers and constructors.
 * @param {Object} props - Component props
 * @param {number} props.refresh - Timestamp to trigger data refresh
 * @returns {JSX.Element} Championship submissions table
 */
export default function ChampionshipSubmissions({ refresh, currentUserId = null, deadlineMs = null, showPoints = false }) {
  const { isDark } = useTheme();
  const { t } = useLanguage();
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

  const accentColor = isDark ? "#ff4d5a" : "#dc3545";
  const bgCard = isDark ? "var(--bg-secondary)" : "#ffffff";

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
        <div className="table-responsive">
          <Table striped bordered hover size="sm" className="mb-0 align-middle">
            <thead>
              <tr>
                <th>#</th>
                <th>{t("leaderboard.player")}</th>
                <th>{t("history.topDrivers")}</th>
                <th>{t("history.topConstructors")}</th>
                {showPoints && <th className="text-center">{t("common.points")}</th>}
              </tr>
            </thead>
            <tbody>
              {visibleSubs.map((s, idx) => (
                <tr key={s.id}>
                  <td>{idx + 1}</td>
                  <td>{s.name}</td>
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
                          <strong>{i + 1}°</strong>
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
                          <strong>{i + 1}°</strong>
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
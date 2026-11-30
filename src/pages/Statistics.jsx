/**
 * @file Statistics.jsx
 * @description Championship statistics page with ranking trends and cumulative points charts
 */

import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Row, Col, Alert } from "react-bootstrap";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useWarm } from "../hooks/useWarm";
import { watchRanking, loadStatistics, loadDeadlineMs, loadRaces, loadSubmission } from "../services/warmup";
import { useCssVars } from "../hooks/useCssVars";
import { niceAxis, positionTicks } from "../utils/chartAxis";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import { error as logError } from "../utils/logger";
import { pickChartPlayers } from "../utils/chartPlayers";
import PlayerStatsView from "../components/PlayerStatsView";
import "../styles/statistics.css";
import "../styles/cards.css";
import "../styles/stats.css";
import LogoLoader from "../components/LogoLoader";

// Categorical palette validated for color-blind separation (dataviz skill),
// one set per theme. Players after the 8th are drawn in grey.
// Series colours and chart chrome come from theme.css (--chart-*)
const SERIES_VARS = ["--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5", "--chart-6", "--chart-7", "--chart-8"];
const CHART_VARS = ["--text-secondary", "--chart-grid", "--chart-other", ...SERIES_VARS];

/**
 * Statistics page displaying championship progression charts and current standings
 * @returns {JSX.Element} Statistics page with charts and ranking table
 */
export default function Statistics() {
  // Ranking, statistics and deadline from the warm-up cache, refreshed in the background
  const ranking = useWarm("ranking");
  const statistics = useWarm("statistics") ?? null;
  const deadlineMs = useWarm("championshipDeadlineMs");
  const loadingRanking = ranking == null;
  const loadingStatistics = statistics == null;
  const [error, setError] = useState(null);
  const currentRanking = useMemo(() => {
    let currentPos = 1;
    return (ranking || []).map((d, index, arr) => {
      const points = d.puntiTotali || 0;
      if (index > 0 && points < (arr[index - 1].puntiTotali || 0)) currentPos = index + 1;
      return { userId: d.id, name: d.name, points, position: currentPos };
    });
  }, [ranking]);
  const [playersFilter, setPlayersFilter] = useState("5"); // "5", "10", "all"
  const [racesFilter, setRacesFilter] = useState("all"); // "5", "10", "all"

  // Tab and individual player stats
  const [activeTab, setActiveTab] = useState("general"); // "general", "player"
  const [selectedPlayerId, setSelectedPlayerId] = useState(null);
  const [playerStats, setPlayerStats] = useState(null);
  const [loadingPlayerStats, setLoadingPlayerStats] = useState(false);
  const [loadingRaceHistory, setLoadingRaceHistory] = useState(false);
  const championshipDeadlinePassed = deadlineMs ? Date.now() > deadlineMs : false;

  // Cache: evita ri-fetch gare e dati giocatori già caricati
  const racesCache = useRef(null); // { docs, totalCompleted } — caricato una volta sola
  const playerCache = useRef({}); // { [userId]: playerStats }

  const chartVars = useCssVars(CHART_VARS);
  const { t } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();

  // Apply players filter to determine how many players to show in charts
  // MUST be before any conditional returns to follow Rules of Hooks
  // The current user is always drawn: top 5 = top 4 + you when you're lower (utils/chartPlayers.js)
  const { players: topPlayers, withMe } = useMemo(() => {
    const numPlayers = playersFilter === "5" ? 5 : playersFilter === "10" ? 10 : currentRanking.length;
    return pickChartPlayers(currentRanking, numPlayers, user?.uid);
  }, [playersFilter, currentRanking, user?.uid]);

  // Prepare chart data only if statistics are loaded
  // MUST be before any conditional returns to follow Rules of Hooks
  const { pointsChartData, positionChartData } = useMemo(() => {
    if (!statistics?.races?.length) {
      return { pointsChartData: [], positionChartData: [] };
    }

    const wanted = racesFilter === "5" ? 5 : racesFilter === "10" ? 10 : statistics.races.length;
    const numRaces = Math.min(wanted, statistics.races.length);
    const filteredRaces = statistics.races.slice(-numRaces);
    const startIndex = statistics.races.length - numRaces;

    const points = filteredRaces.map((race, idx) => {
      const raceIndex = startIndex + idx;
      const dataPoint = { name: race.label, fullName: race.isChampionship ? t("statistics.championshipStep") : race.name };
      topPlayers.forEach(player => {
        const history = statistics.playersData[player.userId] || [];
        const raceData = history[raceIndex];
        dataPoint[player.name] = raceData ? raceData.cumulativePoints : 0;
      });
      return dataPoint;
    });

    const positions = filteredRaces.map((race, idx) => {
      const raceIndex = startIndex + idx;
      const dataPoint = { name: race.label, fullName: race.isChampionship ? t("statistics.championshipStep") : race.name };
      topPlayers.forEach(player => {
        const history = statistics.playersData[player.userId] || [];
        const raceData = history[raceIndex];
        dataPoint[player.name] = raceData ? raceData.position : null;
      });
      return dataPoint;
    });

    return { pointsChartData: points, positionChartData: positions };
  }, [statistics, racesFilter, topPlayers, t]);

  useEffect(() => {
    watchRanking();
    loadStatistics(true).catch((err) => {
      logError("Error loading statistics:", err);
      setError(t("statistics.errorLoading"));
    });
    loadDeadlineMs(true).catch(() => {});
  }, [t]);

  // Load individual player statistics when selected
  useEffect(() => {
    if (!selectedPlayerId) {
      setPlayerStats(null);
      return;
    }

    // Se già in cache, mostra subito senza fetch
    if (playerCache.current[selectedPlayerId]) {
      setPlayerStats(playerCache.current[selectedPlayerId]);
      return;
    }

    const loadPlayerStatistics = async () => {
      setLoadingPlayerStats(true);
      setPlayerStats(null);

      try {
        // Step 1: dati base giocatore (2 read) — mostra subito l'header
        const [rankingDoc, profileDoc] = await Promise.all([
          getDoc(doc(db, "ranking", selectedPlayerId)),
          getDoc(doc(db, "users", selectedPlayerId)),
        ]);

        if (!rankingDoc.exists()) {
          setLoadingPlayerStats(false);
          return;
        }

        const userData = rankingDoc.data();
        const profileData = profileDoc.exists() ? profileDoc.data() : {};
        const isOwnProfile = user?.uid === selectedPlayerId;
        const showChampionship = championshipDeadlinePassed || isOwnProfile;

        // Mostra subito i dati base, storia ancora vuota
        const baseStats = {
          playerData: {
            name: userData.name,
            totalPoints: userData.puntiTotali || 0,
            position: currentRanking.find(p => p.userId === selectedPlayerId)?.position,
            jolly: userData.jolly ?? 0,
            championshipPiloti: showChampionship ? (userData.championshipPiloti || []) : [],
            championshipCostruttori: showChampionship ? (userData.championshipCostruttori || []) : [],
            championshipPts: showChampionship ? (userData.championshipPts || 0) : 0,
          },
          firstName: profileData.firstName || "",
          lastName: profileData.lastName || "",
          photoURL: profileData.photoURL || "",
          pointsByRace: userData.pointsByRace || {},
          raceHistory: [],
          totalCompletedRaces: 0,
        };
        setPlayerStats(baseStats);
        setLoadingPlayerStats(false);

        // Step 2: carica la race history in background (loader solo sul grafico/tabella)
        setLoadingRaceHistory(true);

        // Usa la cache delle gare se già disponibile, altrimenti fetchale una volta sola
        // Past races from the shared calendar cache, most recent first
        if (!racesCache.current) {
          const now = Date.now();
          const past = (await loadRaces()).filter((r) => r.raceUTC.toMillis() < now).reverse();
          racesCache.current = {
            docs: past,
            totalCompleted: past.filter((r) => r.officialResults).length,
          };
        }

        const { docs: raceDocs, totalCompleted } = racesCache.current;

        // Fetch solo le submission del giocatore selezionato (in parallelo, cache condivisa)
        const submissionsPromises = raceDocs.map(async (raceData) => {
          if (!raceData.officialResults) return null;
          try {
            const submission = await loadSubmission(raceData.id, selectedPlayerId);
            return {
              raceId: raceData.id,
              raceName: raceData.name,
              round: raceData.round,
              raceUTC: raceData.raceUTC,
              submission,
              officialResults: raceData.officialResults,
              cancelledSprint: raceData.cancelledSprint || false,
              cancelledMain: raceData.cancelledMain || false,
            };
          } catch (err) {
            logError(`Error fetching submission for race ${raceData.id}:`, err);
            return null;
          }
        });

        const allSubmissions = await Promise.all(submissionsPromises);
        const raceHistory = allSubmissions.filter(Boolean);

        const fullStats = { ...baseStats, raceHistory, totalCompletedRaces: totalCompleted };
        playerCache.current[selectedPlayerId] = fullStats;
        setPlayerStats(fullStats);
      } catch (err) {
        logError("Error loading player statistics:", err);
        setLoadingPlayerStats(false);
      } finally {
        setLoadingRaceHistory(false);
      }
    };

    loadPlayerStatistics();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPlayerId, championshipDeadlinePassed, user?.uid]);

  const textColor = chartVars["--text-secondary"];
  const gridColor = chartVars["--chart-grid"];
  const palette = SERIES_VARS.map((v) => chartVars[v]);
  const otherColor = chartVars["--chart-other"];
  // Color follows the player's slot in the ranking; after 8 players, grey
  const seriesColor = (idx) => (idx < palette.length ? palette[idx] : otherColor);

  // Show loading only if ranking hasn't loaded yet
  if (loadingRanking && currentRanking.length === 0) {
    return (
      <div className="py-5 text-center">
        <LogoLoader label={t("statistics.loading")} />
      </div>
    );
  }

  if (error && currentRanking.length === 0) {
    return <Alert variant="danger">{error}</Alert>;
  }

  const playersLabel = withMe
    ? t("statistics.topPlusYou", { n: String(topPlayers.length - 1) })
    : playersFilter === "5"
    ? t("statistics.top5Players")
    : playersFilter === "10"
    ? t("statistics.top10Players")
    : t("statistics.allPlayers");

  const orderedPlayers = [...topPlayers].sort((a, b) => a.position - b.position);
  const pointsAxis = niceAxis(pointsChartData.flatMap((d) => orderedPlayers.map((p) => d[p.name])));

  /**
   * Tooltip: full race name, then players sorted by value
   */
  const CustomTooltip = ({ active, payload, label, reversed = false }) => {
    if (!active || !payload?.length) return null;
    const fullName = payload[0]?.payload?.fullName || label;
    const rows = [...payload]
      .filter((p) => p.value !== null && p.value !== undefined)
      .sort((a, b) => (reversed ? a.value - b.value : b.value - a.value));
    return (
      <div className="stats-tooltip">
        <div className="stats-tooltip-title">{fullName}</div>
        {rows.map((entry) => (
          <div key={entry.dataKey} className="stats-tooltip-row">
            <span className="stats-tooltip-dot" style={{ backgroundColor: entry.color }} />
            <span className="stats-tooltip-name">{entry.name}</span>
            <span className="stats-tooltip-value">{entry.value}</span>
          </div>
        ))}
      </div>
    );
  };

  const Segmented = ({ value, onChange, options, small }) => (
    <div className={`fx-segmented${small ? " is-small" : ""}`} role="group">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          className={`fx-segment${value === o.key ? " is-active" : ""}`}
          onClick={() => onChange(o.key)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  // Positions are integers: straight segments, no curve between them
  const renderLines = (type = "monotone") =>
    orderedPlayers.map((player, idx) => {
      const isMe = player.userId === user?.uid;
      return (
        <Line
          key={player.userId}
          type={type}
          dataKey={player.name}
          stroke={seriesColor(idx)}
          strokeWidth={isMe ? 3 : 2}
          dot={false}
          activeDot={{ r: 4 }}
          connectNulls
        />
      );
    });

  const ChartCard = ({ title, children }) => (
    <div className="fx-card stats-chart">
      <h2 className="fx-card-title">{title} <span className="stats-chart-sub">· {playersLabel}</span></h2>
      {children}
    </div>
  );

  const axisProps = { stroke: textColor, tickLine: false, axisLine: false, style: { fontSize: "var(--fs-12)" } };
  // Dark: legend names in the text colour (series colours are under 4.5:1 as text on dark cards);
  // light keeps the series colour (--chart-legend-text unset → inherit). The line swatch keeps the colour.
  const legendProps = {
    wrapperStyle: { fontSize: "var(--fs-12)", paddingTop: 8 },
    iconType: "plainline",
    iconSize: 14,
    formatter: (value) => <span style={{ color: "var(--chart-legend-text, inherit)" }}>{value}</span>,
  };

  return (
    <div className="fx stats-page">
      <div className="stats-head">
        <h1 className="stats-title">{t("statistics.title")}</h1>
      </div>

      <div className="mb-3">
        <Segmented
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { key: "general", label: t("statistics.generalRanking") },
            { key: "player", label: t("statistics.playerStatistics") },
          ]}
        />
      </div>

      {/* ============ GENERAL ============ */}
      {activeTab === "general" && (
        <Row className="g-3 g-lg-4">
          {/* Ranking */}
          <Col xs={12} lg={4}>
            <div className="fx-card stats-ranking">
              <h2 className="fx-card-title stats-card-title">{t("statistics.currentRanking")}</h2>
              {currentRanking.map((player) => (
                <button
                  key={player.userId}
                  type="button"
                  className={`stats-rank-row${player.userId === user?.uid ? " is-me" : ""}`}
                  onClick={() => navigate(`/participant/${player.userId}`)}
                >
                  <span className={`stats-rank-pos${player.position <= 3 ? " is-top" : ""}`}>{player.position}</span>
                  <span className="stats-rank-name">{player.name}</span>
                  <span className="stats-rank-pts">{player.points}</span>
                  <span className="stats-rank-chevron" aria-hidden="true">›</span>
                </button>
              ))}
            </div>
          </Col>

          {/* Charts */}
          <Col xs={12} lg={8}>
            <div className="stats-filters">
              <div>
                <div className="fx-eyebrow mb-1">{t("statistics.playersToShow")}</div>
                <Segmented
                  small
                  value={playersFilter}
                  onChange={setPlayersFilter}
                  options={[
                    { key: "5", label: "Top 5" },
                    { key: "10", label: "Top 10" },
                    { key: "all", label: t("statistics.all") },
                  ]}
                />
              </div>
              <div>
                <div className="fx-eyebrow mb-1">{t("statistics.racesToShow")}</div>
                <Segmented
                  small
                  value={racesFilter}
                  onChange={setRacesFilter}
                  options={[
                    { key: "5", label: `${t("statistics.last")} 5` },
                    { key: "10", label: `${t("statistics.last")} 10` },
                    { key: "all", label: t("statistics.allFeminine") },
                  ]}
                />
              </div>
            </div>

            {loadingStatistics ? (
              <div className="fx-card stats-empty">
                <LogoLoader size="sm" className="me-2" />
                {t("statistics.loadingCharts") || "Loading charts..."}
              </div>
            ) : statistics && statistics.races && statistics.races.length > 0 ? (
              <div className="d-flex flex-column gap-3">
                <ChartCard title={t("statistics.pointsProgression")}>
                  <ResponsiveContainer width="100%" height={340}>
                    <LineChart data={pointsChartData} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={gridColor} />
                      <XAxis dataKey="name" {...axisProps} />
                      {/* Cumulative points: round bounds around the values shown, not from 0 */}
                      <YAxis
                        {...axisProps}
                        width={44}
                        allowDecimals={false}
                        {...(pointsAxis ? { domain: pointsAxis.domain, ticks: pointsAxis.ticks } : {})}
                      />
                      <Tooltip content={<CustomTooltip />} />
                      <Legend {...legendProps} />
                      {renderLines()}
                    </LineChart>
                  </ResponsiveContainer>
                </ChartCard>

                <ChartCard title={t("statistics.positionProgression")}>
                  <ResponsiveContainer width="100%" height={340}>
                    <LineChart data={positionChartData} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={gridColor} />
                      <XAxis dataKey="name" {...axisProps} />
                      <YAxis
                        {...axisProps}
                        width={36}
                        reversed
                        allowDecimals={false}
                        domain={[1, Math.max(1, currentRanking.length)]}
                        ticks={positionTicks(currentRanking.length)}
                        interval={0}
                      />
                      <Tooltip content={<CustomTooltip reversed />} />
                      <Legend {...legendProps} />
                      {renderLines("linear")}
                    </LineChart>
                  </ResponsiveContainer>
                </ChartCard>
              </div>
            ) : (
              <div className="fx-card stats-empty">{t("statistics.noRaces") || "No race data available yet"}</div>
            )}
          </Col>
        </Row>
      )}

      {/* ============ PLAYER ============ */}
      {activeTab === "player" && (
        <>
          <div className="stats-player-picker" role="listbox" aria-label={t("statistics.playerStatistics")}>
            {currentRanking.map((player) => {
              const isSelected = selectedPlayerId === player.userId;
              return (
                <button
                  key={player.userId}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`stats-chip${isSelected ? " is-active" : ""}`}
                  onClick={() => setSelectedPlayerId(isSelected ? null : player.userId)}
                >
                  <span className="stats-chip-pos">{player.position}</span>
                  {player.name}
                </button>
              );
            })}
          </div>

          {loadingPlayerStats && (
            <div className="text-center py-4">
              <LogoLoader />
            </div>
          )}

          {playerStats && (
            <PlayerStatsView
              playerData={playerStats.playerData}
              firstName={playerStats.firstName}
              lastName={playerStats.lastName}
              photoURL={playerStats.photoURL}
              raceHistory={playerStats.raceHistory}
              pointsByRace={playerStats.pointsByRace}
              totalCompletedRaces={playerStats.totalCompletedRaces}
              showCharts={!loadingRaceHistory}
              loadingHistory={loadingRaceHistory}
              showBackButton={false}
              positionData={
                statistics?.playersData?.[selectedPlayerId]
                  ? statistics.playersData[selectedPlayerId]
                      .filter(d => d.position !== undefined)
                      .map(d => ({
                        round: d.raceRound,
                        label: d.raceLabel,
                        name: d.isChampionship ? t("statistics.championshipStep") : d.raceName,
                        position: d.position,
                      }))
                  : []
              }
            />
          )}

          {!loadingPlayerStats && !playerStats && selectedPlayerId === null && (
            <div className="fx-card stats-empty">{t("statistics.selectPlayerPrompt")}</div>
          )}
        </>
      )}
    </div>
  );
}

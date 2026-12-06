/**
 * @file ChampionshipReview.jsx
 * @description Schiera › Campionato once the final standings are published
 * (`championship/results`): the player's own result pick by pick, the final
 * F1 top 3 the points are based on (full standings on demand), every player's
 * championship points ranked, and two checks: the top 3 against the official
 * F1 standings (Jolpica) and each saved score against the rules.
 */
import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Row, Col } from "react-bootstrap";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import { useF1Data } from "../hooks/useF1Data";
import { useWarm } from "../hooks/useWarm";
import { load, loadSeasonStandings, watchRanking } from "../services/warmup";
import { readSeasonConfig } from "../services/seasonFinalService";
import { buildChampionshipReview, matchesStandings, surname } from "../utils/championshipReview";
import { ordinal } from "../utils/ordinal";
import { error } from "../utils/logger";
import LogoLoader from "./LogoLoader";
import { Delta, Icon, RankBadge, StatusDot, StatusPill } from "./status";
import "../styles/champreview.css";

/** Team logo of a driver or of a team (null when unknown) */
function useLogo() {
  const { getDriverTeam, getTeamLogo } = useF1Data();
  return (name, kind) => {
    if (!name) return null;
    const team = kind === "driver" ? getDriverTeam(name) : name;
    return team ? getTeamLogo(team) : null;
  };
}

/**
 * One group of picks against the final standings: slot · pick · final position · points.
 * @param {Object} props
 * @param {string} props.title - «Piloti» / «Costruttori»
 * @param {Array<Object>} props.picks - from buildChampionshipReview
 * @param {number} props.subtotal - group points (29 → 30 included)
 * @param {boolean} props.perfect - all three right: 29 → 30 and a jolly
 * @param {"driver"|"team"} props.kind
 */
function PicksTable({ title, picks, subtotal, perfect, kind }) {
  const { t, currentLanguage } = useLanguage();
  const logoOf = useLogo();
  return (
    <div className="cr-picks">
      <div className="cr-picks-row is-head">
        <span className="cr-picks-title">
          {title} <span className="cr-picks-subtotal">· {subtotal} {t("championshipReview.pts")}</span>
        </span>
        <span className="cr-col-final">{t("championshipReview.final")}</span>
        <span className="cr-col-pts">{t("championshipReview.points")}</span>
      </div>
      {picks.map((p) => {
        const logo = logoOf(p.name, kind);
        return (
          <div key={p.slot} className={`cr-picks-row${p.hit ? " is-hit" : ""}`}>
            <span className="cr-col-slot">{ordinal(p.slot, currentLanguage)}</span>
            <span className="cr-col-name" title={p.name || undefined}>
              {logo && <img src={logo} alt="" loading="lazy" />}
              <span className="cr-ellipsis">{p.name ? (kind === "driver" ? surname(p.name) : p.name) : "—"}</span>
            </span>
            <span className="cr-col-final">
              {p.hit && <Icon name="check" size={14} title={t("championshipReview.exact")} />}
              {p.finalPos ? ordinal(p.finalPos, currentLanguage) : "—"}
            </span>
            <span className="cr-col-pts"><Delta value={p.pts} /></span>
          </div>
        );
      })}
      {perfect && (
        <div className="cr-picks-row is-bonus">
          <span className="cr-col-bonus">
            {t("championshipReview.perfectBonus")}
            <StatusPill tone="joker" compact label={t("championshipReview.plusJolly")} />
          </span>
          <span className="cr-col-pts"><Delta value={1} /></span>
        </div>
      )}
    </div>
  );
}

PicksTable.propTypes = {
  title: PropTypes.string.isRequired,
  picks: PropTypes.arrayOf(PropTypes.object).isRequired,
  subtotal: PropTypes.number.isRequired,
  perfect: PropTypes.bool,
  kind: PropTypes.oneOf(["driver", "team"]).isRequired,
};

/** Drivers and constructors of one player, plus the note when the saved score is off */
function PlayerPicks({ row }) {
  const { t } = useLanguage();
  return (
    <>
      {row.mismatch && (
        <p className="cr-note is-warning">
          <Icon name="alert" size={14} />
          {t("championshipReview.mismatchRow", { stored: row.total, computed: row.computed })}
        </p>
      )}
      <PicksTable title={t("history.drivers")} picks={row.drivers} subtotal={row.pilotiPts}
        perfect={row.driversPerfect} kind="driver" />
      <PicksTable title={t("history.constructors")} picks={row.constructors} subtotal={row.costruttoriPts}
        perfect={row.constructorsPerfect} kind="team" />
    </>
  );
}

PlayerPicks.propTypes = { row: PropTypes.object.isRequired };

/** The signed-in player's result: total, position, pick by pick */
function MyResult({ row, count }) {
  const { t } = useLanguage();
  return (
    <section className="fx-card cr-card cr-me" aria-labelledby="cr-me-title">
      <div className="cr-card-head">
        <h2 id="cr-me-title" className="fx-card-title">{t("championshipReview.yourChampionship")}</h2>
        {row.hasLineup && (
          <span className="cr-me-rank">
            <RankBadge position={row.position} />
            <span>{t("championshipReview.ofCount", { count })}</span>
          </span>
        )}
      </div>
      {row.hasLineup ? (
        <>
          <div className="cr-me-total">
            <span className="cr-me-pts">
              {row.total}
              <span className="cr-me-unit">{t("championshipReview.pts")}</span>
            </span>
            <span className="cr-me-sub">
              {t("championshipReview.hits", { n: row.hits })}
              {row.jollyBonus > 0 && (
                <StatusPill tone="joker" compact className="ms-2"
                  label={t("championshipReview.jollyWon", { n: row.jollyBonus })} />
              )}
            </span>
          </div>
          <PlayerPicks row={row} />
        </>
      ) : (
        <p className="cr-empty">{t("championshipReview.noLineup")}</p>
      )}
    </section>
  );
}

MyResult.propTypes = {
  row: PropTypes.object.isRequired,
  count: PropTypes.number.isRequired,
};

/** One standings list: the official top 3, then (on demand) the rest from the API */
function StandingsGroup({ title, top, rest, kind, f1Points }) {
  const { t } = useLanguage();
  const logoOf = useLogo();
  const line = (name, pos, isTop) => {
    const logo = logoOf(name, kind);
    const pts = f1Points.get(name);
    return (
      <li key={`${pos}-${name}`} className={`cr-st-row${isTop ? " is-top" : ""}`}>
        {isTop ? <RankBadge position={pos} /> : <span className="cr-st-pos">{pos}</span>}
        <span className="cr-col-name" title={name}>
          {logo && <img src={logo} alt="" loading="lazy" />}
          <span className="cr-ellipsis">{name}</span>
        </span>
        {pts != null && <span className="cr-st-pts">{pts} {t("championshipReview.pts")}</span>}
      </li>
    );
  };
  return (
    <div className="cr-st-group">
      <div className="cr-st-title">{title}</div>
      <ol className="cr-st-list">
        {top.map((name, i) => line(name, i + 1, true))}
        {rest.map((r, i) => line(r.name, r.position || i + 4, false))}
      </ol>
    </div>
  );
}

StandingsGroup.propTypes = {
  title: PropTypes.string.isRequired,
  top: PropTypes.arrayOf(PropTypes.string).isRequired,
  rest: PropTypes.arrayOf(PropTypes.object).isRequired,
  kind: PropTypes.oneOf(["driver", "team"]).isRequired,
  f1Points: PropTypes.instanceOf(Map).isRequired,
};

/** Final F1 standings: the top 3 the points use, checked against the official API */
function FinalStandings({ year, results, standings }) {
  const { t } = useLanguage();
  const [full, setFull] = useState(false);
  const matches = matchesStandings(results, standings);
  const drivers = useMemo(() => standings?.drivers || [], [standings]);
  const constructors = useMemo(() => standings?.constructors || [], [standings]);
  const driverPts = useMemo(() => new Map(drivers.map((r) => [r.driver, r.points])), [drivers]);
  const teamPts = useMemo(() => new Map(constructors.map((r) => [r.constructor, r.points])), [constructors]);
  const after3 = (list, key) =>
    full ? list.filter((r) => Number(r.position) > 3).map((r) => ({ name: r[key], position: Number(r.position) })) : [];
  const hasMore = drivers.length > 3 || constructors.length > 3;

  return (
    <section className="fx-card cr-card" aria-labelledby="cr-final-title">
      <div className="cr-card-head">
        <h2 id="cr-final-title" className="fx-card-title">
          {year ? t("championshipReview.finalStandingsYear", { year }) : t("championshipReview.finalStandings")}
        </h2>
        {matches === true && <StatusPill tone="positive" icon="check" compact label={t("championshipReview.officialF1")} />}
        {matches === false && <StatusPill tone="warning" icon="alert" compact label={t("championshipReview.checkF1")} />}
      </div>

      <StandingsGroup title={t("history.drivers")} kind="driver" f1Points={driverPts}
        top={[results.P1, results.P2, results.P3]} rest={after3(drivers, "driver")} />
      <StandingsGroup title={t("history.constructors")} kind="team" f1Points={teamPts}
        top={[results.C1, results.C2, results.C3]} rest={after3(constructors, "constructor")} />

      {hasMore && (
        <button type="button" className="cr-more" aria-expanded={full} onClick={() => setFull((v) => !v)}>
          {full ? t("championshipReview.showLess") : t("championshipReview.showFull")}
          <span className={`cr-chevron${full ? " is-open" : ""}`} aria-hidden="true">›</span>
        </button>
      )}

      {matches === false && (
        <p className="cr-note is-warning">
          <Icon name="alert" size={14} />
          {t("championshipReview.differsF1")}
        </p>
      )}
      <p className="cr-note">{t("championshipReview.scoringNote")}</p>
    </section>
  );
}

FinalStandings.propTypes = {
  year: PropTypes.number,
  results: PropTypes.object.isRequired,
  standings: PropTypes.object,
};

/** Six dots, one per pick (drivers · constructors), filled when right */
function HitDots({ row }) {
  const { t } = useLanguage();
  const group = (picks) => (
    <span className="cr-dots-group">
      {picks.map((p) => <span key={p.slot} className={`cr-dot${p.hit ? " is-hit" : ""}`} />)}
    </span>
  );
  return (
    <span className="cr-dots" role="img" aria-label={t("championshipReview.hits", { n: row.hits })}>
      {group(row.drivers)}
      {group(row.constructors)}
    </span>
  );
}

HitDots.propTypes = { row: PropTypes.object.isRequired };

/** Every player's championship points, ranked; a row opens on the picks */
function PlayersRanking({ rows, mismatches, currentUserId }) {
  const { t } = useLanguage();
  const [openId, setOpenId] = useState(null);
  return (
    <section className="fx-card cr-card cr-players" aria-labelledby="cr-players-title">
      <div className="cr-card-head">
        <h2 id="cr-players-title" className="fx-card-title">{t("championshipReview.playersTitle")}</h2>
        <span className="cr-legend">
          <span className="cr-dot is-hit" aria-hidden="true" />
          {t("championshipReview.legend")}
        </span>
      </div>
      <ol className="cr-player-list">
        {rows.map((r) => {
          const isMe = r.userId === currentUserId;
          const open = openId === r.userId;
          const head = (
            <>
              <RankBadge position={r.position} />
              <span className="cr-player-main">
                <span className="cr-player-name">
                  <span className="cr-ellipsis">{r.name}</span>
                  {isMe && <StatusPill tone="neutral" icon="user" compact label={t("status.you")} />}
                  {r.mismatch && <Icon name="alert" size={14} className="cr-warn-icon" title={t("championshipReview.mismatchShort")} />}
                </span>
                <span className="cr-player-sub">
                  {r.hasLineup
                    ? t("championshipReview.breakdown", { d: r.pilotiPts, c: r.costruttoriPts })
                    : t("championshipReview.noLineupShort")}
                </span>
              </span>
              {r.hasLineup && <HitDots row={r} />}
              <Delta value={r.total} plain className="cr-player-pts" />
            </>
          );
          return (
            <li key={r.userId} className={`cr-player${isMe ? " is-me" : ""}${open ? " is-open" : ""}`}>
              {r.hasLineup ? (
                <button type="button" className="cr-player-head" aria-expanded={open}
                  onClick={() => setOpenId(open ? null : r.userId)}>
                  {head}
                  <span className={`cr-chevron${open ? " is-open" : ""}`} aria-hidden="true">›</span>
                </button>
              ) : (
                <div className="cr-player-head is-static">{head}<span className="cr-chevron is-blank" aria-hidden="true" /></div>
              )}
              {open && (
                <div className="cr-player-body">
                  <PlayerPicks row={r} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="cr-verify" role="status">
        <StatusDot
          tone={mismatches ? "warning" : "positive"}
          label={mismatches
            ? t("championshipReview.mismatchCount", { count: mismatches })
            : t("championshipReview.verified")}
        />
      </p>
    </section>
  );
}

PlayersRanking.propTypes = {
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  mismatches: PropTypes.number.isRequired,
  currentUserId: PropTypes.string,
};

/**
 * Championship review (rendered by ChampionshipForm once the results exist).
 * @param {Object} props
 * @param {Object} props.results - `championship/results` ({ P1, P2, P3, C1, C2, C3 })
 * @returns {JSX.Element}
 */
export default function ChampionshipReview({ results }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const ranking = useWarm("ranking");
  const cfg = useWarm("seasonConfig");
  const year = cfg?.currentSeason;
  const standings = useWarm(year ? `standings:${year}` : "");

  useEffect(() => {
    watchRanking();
    load("seasonConfig", readSeasonConfig, true).catch(error);
  }, []);
  useEffect(() => {
    if (year) loadSeasonStandings(year).catch(error);
  }, [year]);

  const review = useMemo(
    () => (ranking ? buildChampionshipReview(ranking, results, standings || {}) : null),
    [ranking, results, standings]
  );

  if (!review) {
    return (
      <div className="py-5 text-center">
        <LogoLoader label={t("common.loading")} />
      </div>
    );
  }

  const me = user?.uid ? review.rows.find((r) => r.userId === user.uid) : null;

  return (
    <Row className="g-3 g-lg-4 align-items-start">
      <Col xs={12} lg={6}>
        <div className="cr-stack">
          {me && <MyResult row={me} count={review.rows.length} />}
          <FinalStandings year={year} results={results} standings={standings} />
        </div>
      </Col>
      <Col xs={12} lg={6}>
        <PlayersRanking rows={review.rows} mismatches={review.mismatches} currentUserId={user?.uid} />
      </Col>
    </Row>
  );
}

ChampionshipReview.propTypes = {
  results: PropTypes.object.isRequired,
};

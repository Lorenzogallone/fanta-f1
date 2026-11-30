/**
 * @file PastSeasons.jsx
 * @description Read-only archive of finished seasons: final fanta ranking,
 * final standings and prizes (seasons/{year}, Phase 1) and the archived races
 * with every lineup and the points (seasons/{year}/races/..., Phase 3).
 * Reached from History; nothing to show until a season has been archived.
 */

import React, { useState, useEffect, useMemo } from "react";
import PropTypes from "prop-types";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, Form } from "react-bootstrap";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "../services/firebase";
import { listArchivedSeasons } from "../services/seasonArchive";
import RaceHistoryCard from "../components/RaceHistoryCard";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import { error } from "../utils/logger";
import LogoLoader from "../components/LogoLoader";
import "../styles/cards.css";
import "../styles/results.css";

/** Prize amount in euro */
const money = (v) => new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(v);

/** Compact list: position · name · points */
function RankList({ title, rows }) {
  if (!rows?.length) return null;
  return (
    <div className="fx-card res-card mb-3">
      <h2 className="fx-card-title res-card-title">{title}</h2>
      <div className="res-rows">
        {rows.map((r, i) => (
          <div key={r.key ?? i} className="res-row">
            <span className={`res-pos${(r.position ?? i + 1) <= 3 ? " is-top" : ""}`}>{r.position ?? i + 1}</span>
            <span className="res-name">{r.name}</span>
            {r.points != null && <span className="res-pts is-pos">{r.points}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

RankList.propTypes = {
  title: PropTypes.string.isRequired,
  rows: PropTypes.arrayOf(PropTypes.object),
};

export default function PastSeasons() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [years, setYears] = useState(null);
  const [data, setData] = useState(null); // { year, season, races, ranking, champ }
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState("ranking");
  const [raceId, setRaceId] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    listArchivedSeasons(db).then(setYears).catch((e) => { error(e); setYears([]); });
  }, []);

  const year = Number(params.get("year")) || years?.[0] || null;

  useEffect(() => {
    if (!year || !years?.includes(year)) return;
    let alive = true;
    setLoading(true); setFailed(false); setRaceId("");
    const root = `seasons/${year}`;
    Promise.all([
      // the season doc belongs to Phase 1: optional
      getDoc(doc(db, "seasons", String(year))).then((s) => (s.exists() ? s.data() : null)).catch(() => null),
      getDocs(collection(db, root, "races")),
      getDocs(collection(db, root, "ranking")),
      getDoc(doc(db, root, "championship", "results")).then((s) => (s.exists() ? s.data() : null)),
    ])
      .then(([season, racesSnap, rankSnap, champ]) => {
        if (!alive) return;
        const races = racesSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .filter((r) => r.raceUTC)
          .sort((a, b) => (b.round ?? 0) - (a.round ?? 0));
        const ranking = rankSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setData({ year, season, races, ranking, champ });
        setRaceId(races[0]?.id || "");
      })
      .catch((e) => { error(e); if (alive) setFailed(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [year, years]);

  // Final fanta ranking: the one frozen at publish (seasons/{year}.fantaRanking),
  // otherwise derived from the archived ranking
  const fantaRows = useMemo(() => {
    if (!data) return [];
    const published = Array.isArray(data.season?.fantaRanking) ? data.season.fantaRanking : null;
    if (published?.length) {
      return [...published]
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map((e) => ({ key: e.userId, position: e.position, name: e.name, points: e.points }));
    }
    const sorted = [...data.ranking].sort((a, b) => (b.puntiTotali ?? 0) - (a.puntiTotali ?? 0));
    let pos = 1;
    return sorted.map((r, i) => {
      if (i > 0 && (r.puntiTotali ?? 0) < (sorted[i - 1].puntiTotali ?? 0)) pos = i + 1;
      return { key: r.id, position: pos, name: r.name, points: r.puntiTotali ?? 0 };
    });
  }, [data]);

  // F1 top 3 (seasons/{year}.driverStandings / constructorStandings, names);
  // fallback: the archived championship/results (P1..P3, C1..C3)
  const standings = useMemo(() => {
    const s = data?.season;
    const c = data?.champ;
    const rows = (list, fallback) => {
      const names = Array.isArray(list) && list.length ? list.slice(0, 3) : c ? fallback : [];
      return names.map((n, i) => ({ key: i, position: i + 1, name: n || "—", points: null }));
    };
    return {
      drivers: rows(s?.driverStandings, [c?.P1, c?.P2, c?.P3]),
      constructors: rows(s?.constructorStandings, [c?.C1, c?.C2, c?.C3]),
    };
  }, [data]);

  // Prizes: seasons/{year}.prizes = { first, second, third } in euro (null = none)
  const prizes = useMemo(() => {
    const p = data?.season?.prizes;
    if (!p) return [];
    return [["first", 1], ["second", 2], ["third", 3]]
      .filter(([k]) => typeof p[k] === "number" && p[k] > 0)
      .map(([k, pos]) => {
        const winners = fantaRows.filter((r) => r.position === pos).map((r) => r.name).join(", ");
        return { key: k, position: pos, name: [money(p[k]), winners].filter(Boolean).join(" · "), points: null };
      });
  }, [data, fantaRows]);

  if (years == null) return <div className="py-5 text-center"><LogoLoader /></div>;

  const back = <Link to="/history" className="small d-inline-block mb-2">← {t("seasons.backToHistory")}</Link>;

  if (!years.length) {
    return (
      <div className="fx results-page res-narrow">
        {back}
        <Alert variant="info">{t("seasons.noArchive")}</Alert>
      </div>
    );
  }

  const tabs = [
    { key: "ranking", label: t("seasons.tabRanking") },
    { key: "standings", label: t("seasons.tabStandings") },
    { key: "races", label: t("seasons.tabRaces") },
  ];
  const race = data?.races.find((r) => r.id === raceId);

  return (
    <div className="fx results-page">
      <div className="res-narrow">
        {back}
        <h1 className="h4 fw-bold mb-3">{t("seasons.pastTitle")}</h1>
        <div className="res-picker">
          <label className="fx-eyebrow" htmlFor="past-season-select">{t("seasons.selectSeason")}</label>
          <Form.Select id="past-season-select" className="res-select" value={year || ""}
            onChange={(e) => setParams({ year: e.target.value }, { replace: true })}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Form.Select>
        </div>
        <div className="fx-segmented mb-3" role="tablist">
          {tabs.map((tb) => (
            <button key={tb.key} type="button" role="tab" aria-selected={tab === tb.key}
              className={`fx-segment${tab === tb.key ? " is-active" : ""}`} onClick={() => setTab(tb.key)}>
              {tb.label}
            </button>
          ))}
        </div>
      </div>

      {failed && <Alert variant="danger">{t("errors.generic")}</Alert>}
      {loading || !data ? (
        !failed && <div className="py-5 text-center"><LogoLoader /></div>
      ) : (
        <>
          {tab === "ranking" && (
            <div className="res-narrow">
              <RankList title={t("seasons.tabPrizes")} rows={prizes} />
              <RankList title={t("seasons.finalRanking", { year: String(data.year) })} rows={fantaRows} />
            </div>
          )}
          {tab === "standings" && (
            <div className="res-narrow">
              <RankList title={t("seasons.driversStandings")} rows={standings.drivers} />
              <RankList title={t("seasons.constructorsStandings")} rows={standings.constructors} />
              {!standings.drivers.length && !standings.constructors.length && (
                <div className="fx-card res-empty">{t("seasons.noStandings")}</div>
              )}
            </div>
          )}
          {tab === "races" && (
            <div className="res-wide">
              <div className="res-picker res-narrow">
                <label className="fx-eyebrow" htmlFor="past-race-select">{t("raceResults.selectRace")}</label>
                <Form.Select id="past-race-select" className="res-select" value={raceId} onChange={(e) => setRaceId(e.target.value)}>
                  {data.races.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.round}. {r.name}{r.cancelledMain ? " ⛔" : r.officialResults ? " ✓" : ""}
                    </option>
                  ))}
                </Form.Select>
              </div>
              {race ? (
                <RaceHistoryCard race={race} key={`${data.year}-${race.id}`} basePath={`seasons/${data.year}/races`}
                  currentUserId={user?.uid} collapsible />
              ) : (
                <div className="fx-card res-empty">{t("history.noRaces")}</div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

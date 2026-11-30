/**
 * @file SeasonRecap.jsx
 * @description End-of-season recap on Home, shown once `seasons/{year}` is
 * published: final podium, the user's position and prize, best and worst
 * race, biggest climb, perfect podiums and races in the lead.
 *
 * Dismissible per season (localStorage, like the tour); once dismissed a small
 * card re-opens it. `/?recap=1` (the push notification link) always opens it.
 * Self-contained: renders nothing until the season is published, so the rest
 * of Home is unchanged.
 */

import React, { useEffect, useMemo, useState } from "react";
import { Col } from "react-bootstrap";
import { Link, useSearchParams } from "react-router-dom";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import { useWarm } from "../hooks/useWarm";
import { load, loadRaces, watchRanking } from "../services/warmup";
import { readSeasonConfig, readSeason } from "../services/seasonFinalService";
import { CHAMPIONSHIP_STEP_ID, computeChampionshipStatistics } from "../services/statisticsService";
import { error } from "../utils/logger";
import "../styles/recap.css";

const storageKey = (year) => `fanta-f1-recap-${year}-v1`;
const isDismissed = (year) => {
  try { return localStorage.getItem(storageKey(year)) === "1"; } catch { return false; }
};
const setDismissed = (year, v) => {
  try {
    if (v) localStorage.setItem(storageKey(year), "1");
    else localStorage.removeItem(storageKey(year));
  } catch { /* private mode */ }
};

/**
 * Per-user season numbers from the cached statistics and ranking (no reads).
 * @param {Object|undefined} stats - computeChampionshipStatistics() result
 * @param {Array|undefined} ranking - ranking docs ({ id, pointsByRace })
 * @param {string} uid
 * @returns {Object|null}
 */
function computeRecapStats(stats, ranking, uid) {
  const steps = (stats?.playersData?.[uid] || []).filter(
    (s) => !s.isChampionship && s.raceId !== CHAMPIONSHIP_STEP_ID
  );
  if (!steps.length) return null;
  let best = steps[0];
  let worst = steps[0];
  let climb = null;
  let lead = 0;
  steps.forEach((s, i) => {
    if (s.points > best.points) best = s;
    if (s.points < worst.points) worst = s;
    if (s.position === 1) lead++;
    if (i > 0) {
      const gain = steps[i - 1].position - s.position;
      if (gain > 0 && (!climb || gain > climb.gain)) climb = { gain, step: s };
    }
  });
  const me = (ranking || []).find((r) => r.id === uid);
  const perfect = Object.values(me?.pointsByRace || {}).filter((e) => e?.perfectPodium === true).length;
  return { best, worst, climb, lead, perfect, races: steps.length };
}

const ordinal = (n, lang) => {
  if (lang !== "en") return `${n}°`;
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/** Season recap (null until the definitive standings are published). */
export default function SeasonRecap() {
  const { t, currentLanguage } = useLanguage();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const forceOpen = params.get("recap") === "1";

  const cfg = useWarm("seasonConfig");
  const year = cfg?.currentSeason;
  const published = cfg?.status === "finalPublished";
  const seasonKey = published ? `season:${year}` : "";
  const season = useWarm(seasonKey);
  // Computed here from the live ranking and the cached calendar (no extra
  // reads), so the numbers always match the full, current ranking
  const races = useWarm("races");
  const ranking = useWarm("ranking");

  useEffect(() => {
    load("seasonConfig", readSeasonConfig, true).catch(error);
  }, []);
  useEffect(() => {
    if (!published || !year) return;
    load(`season:${year}`, () => readSeason(year), true).catch(error);
    loadRaces().catch(error);
    watchRanking();
  }, [published, year]);

  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (!year) return;
    if (forceOpen) {
      setDismissed(year, false);
      setOpen(true);
    } else {
      setOpen(!isDismissed(year));
    }
  }, [year, forceOpen]);

  const myStats = useMemo(() => {
    if (!published || !races || !ranking || !user?.uid) return null;
    return computeRecapStats(computeChampionshipStatistics(races, ranking), ranking, user.uid);
  }, [published, races, ranking, user?.uid]);

  // The recap can arrive after the guided tour has started (slow network):
  // tell the tour, which steps aside until the recap is closed
  const showing = Boolean(published && season?.status === "published" && open);
  useEffect(() => {
    if (showing) window.dispatchEvent(new Event("fantaf1:season-recap-open"));
  }, [showing]);

  if (!published || !season || season.status !== "published") return null;

  const lang = currentLanguage === "en" ? "en" : "it";
  const fanta = season.fantaRanking || [];
  const mine = fanta.find((r) => r.userId === user?.uid) || null;
  const prizes = season.prizes || {};
  const prizeFor = (pos) => ({ 1: prizes.first, 2: prizes.second, 3: prizes.third }[pos] ?? null);
  const money = (v) => new Intl.NumberFormat(lang === "en" ? "en-GB" : "it-IT", {
    style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(v);
  const raceName = (s) => s.raceName || s.raceLabel;
  const podium = [2, 1, 3].map((p) => ({ pos: p, rows: fanta.filter((r) => r.position === p) }));
  const myPrize = mine ? prizeFor(mine.position) : null;

  const dismiss = () => {
    setDismissed(year, true);
    setOpen(false);
    // The guided tour waits for the recap to be out of the way
    window.dispatchEvent(new Event("fantaf1:season-recap-closed"));
    if (forceOpen) {
      params.delete("recap");
      setParams(params, { replace: true });
    }
  };

  if (!open) {
    return (
      <Col xs={12} xl={10}>
        <button type="button" className="fx-card season-recap-mini" onClick={() => { setDismissed(year, false); setOpen(true); }}>
          <span className="season-recap-mini-cup" aria-hidden="true">🏆</span>
          <span className="season-recap-mini-text">
            <span className="season-recap-mini-title">{t("seasonRecap.miniTitle", { year })}</span>
            <span className="season-recap-mini-sub">
              {mine ? t("seasonRecap.miniYou", { pos: ordinal(mine.position, lang), points: String(mine.points) }) : t("seasonRecap.miniOpen")}
            </span>
          </span>
          <span aria-hidden="true">›</span>
        </button>
      </Col>
    );
  }

  return (
    <Col xs={12} xl={10}>
      <section className="fx-card season-recap" aria-labelledby="season-recap-title">
        <button type="button" className="season-recap-close" onClick={dismiss} aria-label={t("seasonRecap.close")}>×</button>
        <p className="season-recap-eyebrow">{t("seasonRecap.eyebrow", { year })}</p>
        <h2 id="season-recap-title" className="season-recap-title">
          {fanta[0] ? t("seasonRecap.champion", { name: fanta.filter((r) => r.position === 1).map((r) => r.name).join(" & ") }) : t("seasonRecap.title")}
        </h2>

        <ol className="season-recap-podium" aria-label={t("seasonRecap.podium")}>
          {podium.map(({ pos, rows }) => (
            <li key={pos} className={`season-recap-step is-p${pos}${rows.some((r) => r.userId === user?.uid) ? " is-me" : ""}`}>
              <span className="season-recap-step-name">{rows.length ? rows.map((r) => r.name).join(", ") : "—"}</span>
              <span className="season-recap-step-pts">{rows[0] ? `${rows[0].points} ${t("seasonRecap.pts")}` : ""}</span>
              {prizeFor(pos) != null && <span className="season-recap-step-prize">{money(prizeFor(pos))}</span>}
              <span className="season-recap-step-bar"><span className="season-recap-step-pos">{pos}</span></span>
            </li>
          ))}
        </ol>

        {mine && (
          <div className="season-recap-you">
            <span className="season-recap-you-pos">{ordinal(mine.position, lang)}</span>
            <span className="season-recap-you-text">
              <strong>{t("seasonRecap.youFinished", { pos: ordinal(mine.position, lang), total: fanta.length })}</strong>
              <span>{t("seasonRecap.youPoints", { points: String(mine.points) })}</span>
              {myPrize != null && <span className="season-recap-you-prize">{t("seasonRecap.youPrize", { prize: money(myPrize) })}</span>}
            </span>
          </div>
        )}

        {myStats && (
          <dl className="season-recap-grid">
            <div className="season-recap-stat">
              <dt>{t("seasonRecap.bestRace")}</dt>
              <dd><strong>{myStats.best.points} {t("seasonRecap.pts")}</strong><span>{raceName(myStats.best)}</span></dd>
            </div>
            <div className="season-recap-stat">
              <dt>{t("seasonRecap.worstRace")}</dt>
              <dd><strong>{myStats.worst.points} {t("seasonRecap.pts")}</strong><span>{raceName(myStats.worst)}</span></dd>
            </div>
            <div className="season-recap-stat">
              <dt>{t("seasonRecap.biggestClimb")}</dt>
              <dd>
                <strong>{myStats.climb ? `+${myStats.climb.gain}` : "—"}</strong>
                <span>{myStats.climb ? raceName(myStats.climb.step) : t("seasonRecap.noClimb")}</span>
              </dd>
            </div>
            <div className="season-recap-stat">
              <dt>{t("seasonRecap.perfectPodiums")}</dt>
              <dd><strong>{myStats.perfect}</strong><span>{t("seasonRecap.perfectHint")}</span></dd>
            </div>
            <div className="season-recap-stat">
              <dt>{t("seasonRecap.inTheLead")}</dt>
              <dd><strong>{myStats.lead}</strong><span>{t("seasonRecap.inTheLeadHint", { races: myStats.races })}</span></dd>
            </div>
          </dl>
        )}

        <div className="season-recap-actions">
          <Link to="/statistics" className="btn btn-outline-danger btn-sm">{t("seasonRecap.toStats")}</Link>
          <button type="button" className="btn btn-link btn-sm season-recap-hide" onClick={dismiss}>{t("seasonRecap.hide")}</button>
        </div>
      </section>
    </Col>
  );
}

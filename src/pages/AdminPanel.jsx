/**
 * @file AdminPanel.jsx
 * @description Admin area, one page: the «Gara corrente» card (race points) on
 * top, then a flat grouped list of sections. A section opens as its own page
 * (?section=<key>) with a back row to the list: depth is at most list → section,
 * and editing an item opens a sheet. Reachable only by admins (AdminRoute).
 */

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { collection, getDocs } from "firebase/firestore";
import { db } from "../services/firebase";
import { useLanguage } from "../hooks/useLanguage";
import { error } from "../utils/logger";
import CalculatePoints from "./CalculatePoints";
import ParticipantsManager from "./admin/ParticipantsManager";
import FormationsManager from "./admin/FormationsManager";
import ChampionshipManager from "./admin/ChampionshipManager";
import ChampionshipDeadline from "./admin/ChampionshipDeadline";
import CalendarManager from "./admin/CalendarManager";
import CalendarSyncPanel from "./admin/CalendarSyncPanel";
import DeleteRace from "./admin/DeleteRace";
import DriversManager from "./admin/DriversManager";
import FinalStandingsManager from "./admin/FinalStandingsManager";
import DatabaseReset from "./admin/DatabaseReset";
import { AdminList, AdminRow, SectionTitle } from "./admin/ui/AdminUi";
import { Icon } from "../components/status";
import "../styles/cards.css";
import "../styles/admin.css";
import LogoLoader from "../components/LogoLoader";
import { loadRaces, loadChampionship, loadDeadlineMs, loadStatistics } from "../services/warmup";
import { syncChampionshipDeadlineAuto } from "../utils/championshipDeadline";

/** Groups of the list, in order (labels in adminHub.group*) */
const GROUPS = ["races", "players", "season", "advanced"];

/**
 * Every section of the list. Each component gets the same props:
 * { participants, races, loading, onDataChange, onNavigate }.
 * `key` is the ?section= value (old keys kept: links and PR #80 use them).
 *
 * PR #80 (next season) adds two entries here and nothing else:
 *   { key: "users",  group: "players", label: "seasons.adminUsersSection",  component: UsersManager },  // after "participants"
 *   { key: "season", group: "season",  label: "seasons.adminSeasonSection", component: NewSeason },     // after "final"
 * When «Utenti» lands it takes over add/delete participant; «Nuova stagione»
 * replaces the «Reset totale» at the bottom of Backup (remove it then).
 */
const SECTIONS = [
  { key: "formations", group: "races", label: "admin.formations", component: FormationsManager },
  { key: "calendar", group: "races", label: "admin.calendar", component: CalendarManager },
  { key: "participants", group: "players", label: "admin.participants", component: ParticipantsManager },
  { key: "championship", group: "players", label: "adminHub.picks", component: ChampionshipManager },
  { key: "drivers", group: "season", label: "adminHub.driversTeams", component: DriversManager },
  { key: "deadline", group: "season", label: "adminHub.deadline", component: ChampionshipDeadline },
  { key: "final", group: "season", label: "adminHub.final", component: FinalStandingsManager },
  { key: "database", group: "advanced", label: "adminHub.backup", component: DatabaseReset },
  { key: "sync", group: "advanced", label: "adminHub.sync", component: CalendarSyncPanel },
  { key: "deleteRace", group: "advanced", label: "adminHub.deleteRace", component: DeleteRace },
];

/** ?section= (and the old ?tab=champ of the Home banner) → section, or null for the list */
const sectionFromParams = (params) => {
  if (params.get("tab") === "champ") return SECTIONS.find((s) => s.key === "final");
  return SECTIONS.find((s) => s.key === params.get("section")) || null;
};

export default function AdminPanel() {
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const section = sectionFromParams(searchParams);

  const [sharedParticipants, setSharedParticipants] = useState([]);
  const [sharedRaces, setSharedRaces] = useState([]);
  const [loadingShared, setLoadingShared] = useState(true);

  /**
   * Reloads participants and races
   * @returns {Promise<Array<Object>|undefined>} The fresh races (sorted by round)
   */
  const loadSharedData = useCallback(async () => {
    setLoadingShared(true);
    // Admin changes touch what the other pages read from the warm-up cache
    loadRaces(true); loadChampionship(true); loadDeadlineMs(true); loadStatistics(true);
    try {
      const [partSnap, racesSnap, usersSnap] = await Promise.all([
        getDocs(collection(db, "ranking")),
        getDocs(collection(db, "races")),
        getDocs(collection(db, "users")),
      ]);

      // Build a uid → { email, provider, ... } lookup so admin views can show
      // contact / sign-up info without needing a second roundtrip per user.
      const usersById = {};
      usersSnap.docs.forEach((d) => {
        usersById[d.id] = d.data();
      });

      setSharedParticipants(
        partSnap.docs
          .map((d) => {
            const userInfo = usersById[d.id];
            return {
              id: d.id,
              ...d.data(),
              email: userInfo?.email || null,
              authProvider: userInfo?.provider || null,
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      const races = racesSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.round - b.round);
      setSharedRaces(races);
      // Keep the rule-enforced championship deadline aligned with the calendar
      syncChampionshipDeadlineAuto(races)
        .then((changed) => changed && loadDeadlineMs(true))
        .catch((err) => error("Error syncing championship deadline:", err));
      return races;
    } catch (err) {
      error("Error loading shared data:", err);
    } finally {
      setLoadingShared(false);
    }
  }, []);

  useEffect(() => { loadSharedData(); }, [loadSharedData]);

  /**
   * Opens a section (or the list with null / "calculate"). Pushes a history
   * entry so the phone's back gesture returns to the list.
   * @param {string|null} key
   * @param {Object} [params] - extra query params (e.g. { race: id })
   */
  const navigate = useCallback((key, params = {}) => {
    const valid = SECTIONS.some((s) => s.key === key);
    setSearchParams(valid ? { section: key, ...params } : {});
    window.scrollTo(0, 0);
  }, [setSearchParams]);

  const common = {
    participants: sharedParticipants,
    races: sharedRaces,
    loading: loadingShared,
    onDataChange: loadSharedData,
    onNavigate: navigate,
  };

  // ── Section page ──
  if (section) {
    const Section = section.component;
    return (
      <div className="fx admin-page">
        {/* Desktop only: on phones the top bar's back arrow returns to the list */}
        <button type="button" className="admin-back" onClick={() => navigate(null)}>
          <Icon name="chevron-left" size={18} />
          <span>{t("adminHub.backToList")}</span>
        </button>
        <h1 className="admin-title">{t(section.label)}</h1>
        <div className="admin-section">
          {loadingShared && !sharedRaces.length ? (
            <div className="text-center py-5"><LogoLoader /></div>
          ) : (
            <Section {...common} />
          )}
        </div>
      </div>
    );
  }

  // ── List ──
  return (
    <div className="fx admin-page">
      {/* Desktop only: on phones the top bar shows «Amministrazione» (admin.css) */}
      <h1 className="admin-title admin-title-main">{t("admin.title")}</h1>

      <CalculatePoints participants={sharedParticipants} onCalculated={loadSharedData} onNavigate={navigate} />

      {GROUPS.map((group) => (
        <section key={group} className="admin-group" aria-labelledby={`admin-group-${group}`}>
          <SectionTitle id={`admin-group-${group}`}>{t(`adminHub.group_${group}`)}</SectionTitle>
          <AdminList>
            {SECTIONS.filter((s) => s.group === group).map((s) => (
              <AdminRow key={s.key} title={t(s.label)} onClick={() => navigate(s.key)} chevron />
            ))}
          </AdminList>
        </section>
      ))}
    </div>
  );
}

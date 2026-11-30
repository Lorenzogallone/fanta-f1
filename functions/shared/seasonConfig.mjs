/**
 * @file Current season config (pure, no I/O), shared by the web app and the
 * Cloud Functions. Source of truth: the `config/season` document
 * `{ currentSeason: number, status: "active" | "finalPublished" }`.
 * When the document is missing or invalid every reader falls back to the
 * 2026 season, so the live season keeps working without any setup.
 */

export const SEASON_CONFIG_DOC = { collection: "config", id: "season" };
export const DEFAULT_SEASON = 2026;
export const DEFAULT_SEASON_STATUS = "active";
export const SEASON_STATUSES = ["active", "finalPublished"];

/**
 * Normalizes the raw `config/season` data
 * @param {Object|null|undefined} data - Document data (undefined if missing)
 * @returns {{ currentSeason: number, status: string }}
 */
export function normalizeSeasonConfig(data) {
  const season = Number(data?.currentSeason);
  const status = data?.status;
  return {
    currentSeason: Number.isInteger(season) && season >= 1950 && season <= 2100 ? season : DEFAULT_SEASON,
    status: SEASON_STATUSES.includes(status) ? status : DEFAULT_SEASON_STATUS,
  };
}

/**
 * @file seasonConfig.js
 * @description Reads the current season from `config/season`
 * (`{ currentSeason, status }`). Missing doc or read error → season 2026,
 * status "active" (see functions/shared/seasonConfig.mjs).
 */

import { doc, getDoc } from "firebase/firestore";
import { db } from "./firebase";
import {
  SEASON_CONFIG_DOC,
  normalizeSeasonConfig,
} from "../../functions/shared/seasonConfig.mjs";
import { warn } from "../utils/logger";

export { DEFAULT_SEASON, DEFAULT_SEASON_STATUS } from "../../functions/shared/seasonConfig.mjs";

/**
 * Reads the season config
 * @param {Object} [options]
 * @param {boolean} [options.strict=false] - Throw on read errors instead of
 *   falling back (the admin sync must never run on a guessed season)
 * @returns {Promise<{ currentSeason: number, status: string }>}
 */
export async function getSeasonConfig({ strict = false } = {}) {
  try {
    const snap = await getDoc(doc(db, SEASON_CONFIG_DOC.collection, SEASON_CONFIG_DOC.id));
    return normalizeSeasonConfig(snap.exists() ? snap.data() : null);
  } catch (err) {
    if (strict) throw err;
    warn("Failed to read config/season, using the default season:", err);
    return normalizeSeasonConfig(null);
  }
}

/**
 * Current season year
 * @param {Object} [options] - See getSeasonConfig
 * @returns {Promise<number>}
 */
export async function getCurrentSeason(options) {
  return (await getSeasonConfig(options)).currentSeason;
}

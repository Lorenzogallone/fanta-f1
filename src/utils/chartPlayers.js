/**
 * @file chartPlayers.js
 * @description Which players the Statistics charts draw.
 */

/**
 * Top `limit` players by ranking order, always including the current user:
 * when they are outside the top `limit`, they take the last slot (top limit-1 + you).
 * @param {Array<{userId: string, position?: number}>} ranking - Ordered by position
 * @param {number} limit - How many players to draw
 * @param {string|undefined|null} userId - Current user
 * @returns {{players: Array, withMe: boolean}} withMe: the user was added outside the top
 */
export function pickChartPlayers(ranking, limit, userId) {
  const top = ranking.slice(0, limit);
  if (!userId || limit >= ranking.length || top.some((p) => p.userId === userId)) {
    return { players: top, withMe: false };
  }
  const me = ranking.find((p) => p.userId === userId);
  if (!me) return { players: top, withMe: false };
  return { players: [...ranking.slice(0, Math.max(0, limit - 1)), me], withMe: true };
}

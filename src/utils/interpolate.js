/**
 * @file interpolate.js
 * @description «{{name}}» placeholders in translation strings. 0 and "" are
 * real values (e.g. «0 su 8»); only a missing param keeps the placeholder.
 */

/**
 * @param {string} text
 * @param {Object} params
 * @returns {string}
 */
export function interpolate(text, params) {
  return text.replace(/\{\{(\w+)\}\}/g, (match, param) => (params[param] ?? match));
}

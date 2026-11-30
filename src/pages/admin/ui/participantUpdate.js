/**
 * @file participantUpdate.js
 * @description Payload of the admin's participant edit (ranking/{id}).
 * Only the name is always written: jolly and «ritardo già usato» are written
 * only when the admin changed them in the sheet, so a plain rename never
 * overwrites values the calculation or a lineup edit changed in the meantime.
 * Total points are never written here (D1: they come from the calculation).
 */

/**
 * @param {{ jolly: number|string, usedLateSubmission: boolean }} initial - values when the sheet opened
 * @param {{ name: string, jolly: number|string, usedLateSubmission: boolean }} form - values on save
 * @returns {Object} fields for updateDoc
 */
export function buildParticipantUpdate(initial, form) {
  const update = { name: form.name };
  const jolly = parseInt(form.jolly) || 0;
  if (jolly !== (parseInt(initial.jolly) || 0)) update.jolly = jolly;
  if (Boolean(form.usedLateSubmission) !== Boolean(initial.usedLateSubmission)) {
    update.usedLateSubmission = Boolean(form.usedLateSubmission);
  }
  return update;
}

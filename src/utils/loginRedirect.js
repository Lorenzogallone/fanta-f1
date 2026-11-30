/**
 * @file loginRedirect.js
 * Decides whether the login page may send the user back to the page that
 * asked for a login (`state.from`).
 *
 * A deep link opened while signed out should come back after the login. A page
 * left behind by a previous user (after "Esci", then the back gesture, or a
 * shared phone) must not: the next person would land on someone else's page.
 * So once this tab has had a signed-in user, the route guards stop recording
 * `from` and the login falls back to the Home.
 */

const KEY = "fanta-f1-had-user";

/** Called by the route guards whenever they render with a signed-in user */
export function markSignedIn() {
  try { sessionStorage.setItem(KEY, "1"); } catch { /* private mode */ }
}

/**
 * `state` for the redirect to /login: `{ from }` on a first login in this tab,
 * nothing once someone has already been signed in here.
 * @param {import("react-router-dom").Location} location - Page that needs a login
 * @returns {{from: object}|undefined} Router state
 */
export function loginRedirectState(location) {
  let hadUser = false;
  try { hadUser = sessionStorage.getItem(KEY) === "1"; } catch { /* private mode */ }
  return hadUser ? undefined : { from: location };
}

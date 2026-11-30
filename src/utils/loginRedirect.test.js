import { describe, it, expect, beforeEach } from "vitest";
import { markSignedIn, loginRedirectState } from "./loginRedirect";

// Tests run in node: a minimal sessionStorage
const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  clear: () => store.clear(),
};

describe("loginRedirectState", () => {
  beforeEach(() => sessionStorage.clear());

  it("keeps the deep link on a first login in this tab", () => {
    const location = { pathname: "/history" };
    expect(loginRedirectState(location)).toEqual({ from: location });
  });

  it("drops it once a user has been signed in (logout, next user)", () => {
    markSignedIn();
    expect(loginRedirectState({ pathname: "/participant/p1" })).toBeUndefined();
  });
});

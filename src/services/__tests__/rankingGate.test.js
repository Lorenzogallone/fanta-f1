import { describe, it, expect, vi, beforeEach } from "vitest";
import { shouldPublishRanking } from "../rankingGate";

// Firestore and the app's firebase module are mocked: the listener callbacks
// are captured and fed fake snapshots
const fs = vi.hoisted(() => ({ next: null, error: null, unsub: null, options: null }));
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  onSnapshot: vi.fn((q, options, next, error) => {
    fs.options = options;
    fs.next = next;
    fs.error = error;
    fs.unsub = vi.fn();
    return fs.unsub;
  }),
}));
vi.mock("../statisticsService", () => ({ computeChampionshipStatistics: vi.fn() }));
vi.mock("../racePhotoService", () => ({ getRacePhoto: vi.fn() }));
vi.mock("../f1SessionsFetcher", () => ({}));
vi.mock("../../utils/championshipDeadline", () => ({ getChampionshipDeadlineMs: vi.fn() }));
vi.mock("../../utils/logger", () => ({ error: vi.fn() }));

const { watchRanking, loadRankingOnce, peek, resetWarmup } = await import("../warmup");

/** Fake QuerySnapshot: docs [{id, puntiTotali}], changes = docChanges() length */
const snap = (list, { fromCache = false, changes = list.length } = {}) => ({
  metadata: { fromCache, hasPendingWrites: false },
  docs: list.map(({ id, ...data }) => ({ id, data: () => data })),
  docChanges: () => new Array(changes).fill({}),
});
const OWN = [{ id: "p2", puntiTotali: 115 }];
const FULL = [{ id: "p1", puntiTotali: 131 }, { id: "p2", puntiTotali: 115 }, { id: "p3", puntiTotali: 102 }];

describe("shouldPublishRanking", () => {
  it("skips a cache-only snapshot before the first server answer (e.g. the own doc only)", () => {
    expect(shouldPublishRanking({ fromCache: true, synced: false, published: false, changes: 1 })).toBe(false);
  });
  it("publishes a cache-only snapshot after a full server load (offline: last standings)", () => {
    expect(shouldPublishRanking({ fromCache: true, synced: true, published: true, changes: 2 })).toBe(true);
  });
  it("publishes a server snapshot", () => {
    expect(shouldPublishRanking({ fromCache: false, synced: true, published: false, changes: 8 })).toBe(true);
  });
  it("publishes an empty server snapshot (no players yet)", () => {
    expect(shouldPublishRanking({ fromCache: false, synced: true, published: false, changes: 0 })).toBe(true);
  });
  it("skips metadata-only snapshots once published", () => {
    expect(shouldPublishRanking({ fromCache: true, synced: true, published: true, changes: 0 })).toBe(false);
    expect(shouldPublishRanking({ fromCache: false, synced: true, published: true, changes: 0 })).toBe(false);
  });
});

describe("watchRanking", () => {
  beforeEach(() => {
    resetWarmup();
    fs.next = fs.error = null;
  });

  it("asks for metadata changes, so a cache→server move with no doc change still arrives", () => {
    watchRanking();
    expect(fs.options).toEqual({ includeMetadataChanges: true });
  });

  it("never publishes the partial cache snapshot; resolves with the server one", async () => {
    const p = loadRankingOnce();
    fs.next(snap(OWN, { fromCache: true }));
    expect(peek("ranking")).toBeUndefined();
    fs.next(snap(FULL, { changes: 2 }));
    await expect(p).resolves.toHaveLength(3);
    expect(peek("ranking").map((r) => r.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("publishes a server snapshot equal to the skipped cache one (only player in the league)", () => {
    watchRanking();
    fs.next(snap(OWN, { fromCache: true }));
    fs.next(snap(OWN, { changes: 0 }));
    expect(peek("ranking")).toHaveLength(1);
  });

  it("keeps the last full ranking when going offline", () => {
    watchRanking();
    fs.next(snap(FULL));
    fs.next(snap(FULL, { fromCache: true, changes: 0 }));
    expect(peek("ranking")).toHaveLength(3);
  });

  it("on error rejects the waiters and keeps the last full ranking; a new listener waits for the server again", async () => {
    watchRanking();
    fs.next(snap(FULL));
    fs.error(new Error("permission-denied"));
    expect(peek("ranking")).toHaveLength(3);

    resetWarmup();
    const p = loadRankingOnce();
    fs.error(new Error("unavailable"));
    await expect(p).rejects.toThrow("unavailable");

    watchRanking();
    fs.next(snap(OWN, { fromCache: true }));
    expect(peek("ranking")).toBeUndefined();
  });
});

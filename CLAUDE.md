# Fanta F1

Fantasy F1 web app (React 19 + Vite PWA, react-bootstrap, Firebase 12: Auth/Firestore/Functions/Hosting). UI text is Italian/English via `src/translations`.

## Commands
- `npm run dev` / `npm run build` / `npm run lint` / `npm test` (Vitest, `src/**/*.test.js` + `functions/**/*.test.mjs`; scoring rules pinned in `src/services/__tests__/scoring.test.js`)
- `npm run test:emulator`: same tests plus the Firestore ones (rules for user prefs, reminder dedupe) against a throwaway emulator (needs Java and port 8080 free)
- CI (`.github/workflows/deploy.yml`) runs lint and tests before building and deploying: keep both green
- `cd functions && npm ci` - Cloud Functions (Node 22, CommonJS, push notifications)
- Local run without production: `firebase emulators:start --only auth,firestore --project demo-fanta`, seed with `scripts/seed-emulator.mjs` (emulator hosts in env), then `VITE_USE_EMULATORS=true` in `.env.local` (see `.env.example`); test accounts p1..p8@test.it / password123, p1 is admin
- Deploy: automatic via GitHub Actions on push to `main`. Don't deploy by hand.

## Layout
- `src/pages` (+ `pages/admin`), `src/components`, `src/contexts` (Auth, F1Data, Language, Theme), `src/hooks`
- `src/services`: points calculation (`pointsCalculator`, `championshipPointsCalculator`, `recalculateAllRaces`), Jolpica API sync (`f1*`, `calendarSyncService`), notifications
- `functions/shared/*.mjs`: Jolpica sync shared with the functions; `functions/index.js`: scheduled notifications
- `firestore.rules`: server-side enforcement of deadlines, jolly and points - keep in sync with client writes
- `scripts/`: admin Node scripts using `scripts/serviceAccount*.json` (gitignored, never touch)

## Rules
- Scoring rules are specified in README.md; change code and README together.
- Any write path touching points/jolly/penalties needs a matching check in `firestore.rules`.
- Run `node scripts/backup.js` before scripts that write production data (see `/backup-and-deploy`).
- Commits: conventional style (`fix:`, `feat:`, `chore:`), PR-based on `main`.

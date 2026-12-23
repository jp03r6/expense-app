---
name: verify-expensesnap
description: Launch ExpenseSnap (static PWA on Firebase Hosting, Firebase Auth + Firestore) against local emulators and drive its real user journeys in headless Chromium, desktop and phone size. Use to prove a change works before a PR or deploy, or to run a read-only smoke check of the live site.
---

# Verify ExpenseSnap

ExpenseSnap is a static web app: `index.html` plus `js/`, no build step. Accounts use Firebase Auth (email + password). Receipts live in Firestore. A service worker (`sw.js`, `APP_VERSION`) caches the app.

This skill drives a **local copy** against the **Firebase emulators**. It never touches the live Firebase project. The only live contact is the read-only smoke check below.

All commands run from the repo root. Scripts are in `.cursor/skills/verify-expensesnap/scripts/`.

## Quick run

```bash
S=.cursor/skills/verify-expensesnap/scripts
$S/launch.sh && $S/doctor.sh && node $S/drive.mjs all; $S/cleanup.sh
```

One feature: `node $S/drive.mjs add-receipt-pdf --viewport phone`. Features: `sign-in`, `add-receipt-photo`, `add-receipt-pdf`, `make-report`, or `all`. Viewports: `desktop`, `phone` (Pixel 5 profile), default `both`. Exit code 0 means every check passed.

Needs: node 20+, Java 21+ (Firestore emulator), internet (the app loads the Firebase JS SDK from gstatic.com), `pdfinfo`/`pdftotext`/`pdftoppm` (poppler-utils). Playwright is installed by `launch.sh` into `scripts/node_modules` (git-ignored).

## Launch

`scripts/launch.sh` starts three things and prints `READY ...` when all answer:

- Auth emulator on `:9099` and Firestore emulator on `:8181`, project `demo-expensesnap`, rules from the repo's `firestore.rules`. Those two ports are hard-coded in `js/cloud-account.js`, so **only one run can exist at a time**. If a port is busy, launch refuses. Do not drive or kill an instance you did not start.
- A static server on `:5188` (`scripts/serve.mjs`) that sends the headers from `firebase.json` and honors `hosting.ignore`. The Firebase emulator does neither.
- One seeded user: `verify@example.test` / `correct-horse-9`. The emulator starts empty each time, so a launch always starts from a clean slate.

The app only talks to the emulators on `localhost` with `?emulator` in the URL. `drive.mjs` adds it. Scratch (pids, logs, fixtures) goes to `/tmp/verify-expensesnap-run`. Override with `VERIFY_RUN`, `VERIFY_SITE_PORT`.

## Doctor

`scripts/doctor.sh` is read-only. Run it after launch, and again whenever a drive fails strangely. It checks:

- both processes are alive and each port is held by a process this run started;
- served `sw.js` `APP_VERSION` equals the checkout's (prints the git short hash);
- the Settings Version label `#mAppVersion` in the checkout's `index.html` equals `v` plus `APP_VERSION` from `sw.js` (the label is typed into the page, so it can be missed when the version changes);
- CSP, `X-Content-Type-Options`, `X-Frame-Options` headers present;
- `.cursor/` returns 404 (so this skill is never deployed);
- auth and Firestore emulators answer, project is `demo-expensesnap`, test user exists.

Any `FAIL` line means: do not drive. Run `cleanup.sh`, then `launch.sh`.

## Drive

`scripts/drive.mjs` (Playwright) opens one fresh browser context per feature and viewport, signs in as the test user, and does what a person does: click, choose a file, type, save, download. Recipes with selectors are in [features/README.md](features/README.md). Read the matching feature file before changing the script.

Rules the script follows. Keep them when you extend it:

- Real user paths only: real buttons, real file choosers. No calling app functions, no writing to the database to set up a journey.
- Fixtures (a receipt PNG, a text PDF, an image-only PDF) are generated into the run folder. No binaries are committed (`*.pdf` is git-ignored anyway).
- Each receipt gets a unique note (`Corner Cafe lunch desktop-1`) so an old receipt can never satisfy a check.
- Any CSP violation, console error or page error fails the run. The one allowed error is the emulator's 400 for the deliberate wrong password.

## Evidence

Written to `/workspace/verify-expensesnap-evidence/<run-id>/<feature>/<viewport>/` (override with `VERIFY_EVIDENCE`, `VERIFY_RUN_ID`):

- numbered screenshots of the action and the result (`01-photo-filled.png`, `02-photo-in-list.png`), plus the downloaded `report.pdf` and its first pages as PNG;
- `results.json`: every check, pass/fail, detail.

A pass needs both views of the same fact: what the UI shows, and what Firestore (or Auth) holds. `drive.mjs` reads the second view from the emulator's REST API with the `Bearer owner` header, which bypasses rules and is valid only on the emulator.

## Cleanup

`scripts/cleanup.sh` stops the processes `launch.sh` recorded and their children, by pid. It never kills by name. Then it deletes the scratch folder. It never touches the evidence folder. Run it after every drive, including failed ones.

## Live smoke (read-only)

`scripts/live-smoke.sh` checks https://expensesnap-jp.web.app with GET and HEAD only: no sign-in, no writes. It confirms the live `sw.js` version equals this checkout's, that the live Settings label `#mAppVersion` equals `v` plus the live `APP_VERSION`, the security headers, that `firebase.json`, `firestore.rules`, `README.md`, `server.py`, `start.bat` are not served, and that the sign-in page renders with no CSP errors (screenshot in `<evidence>/live-smoke/`). A version mismatch right after merging to main just means it is not deployed yet.

## Helpers

| Script | Run | What it does |
|---|---|---|
| `launch.sh` | `scripts/launch.sh` | emulators + server + seed user |
| `doctor.sh` | `scripts/doctor.sh` | read-only health check, exit 1 on any FAIL |
| `drive.mjs` | `node scripts/drive.mjs <feature\|all> [--viewport desktop\|phone\|both]` | the journeys |
| `cleanup.sh` | `scripts/cleanup.sh` | stop what launch started, delete scratch |
| `live-smoke.sh` | `scripts/live-smoke.sh` | read-only live checks |
| `serve.mjs`, `browser.mjs`, `live-render.mjs`, `env.sh` | used by the above | static server, browser launcher, live render check, shared settings |

## What the emulator does differently from live

- Rules are the real `firestore.rules`, so legitimate saves are proven. Denied writes are not tested here.
- The local server adds the two emulator origins to `connect-src`. Everything else in the CSP is the live policy.
- The emulator does not enforce the live password policy (8+ characters) or sign-in rate limits.
- Chromium with a Pixel 5 profile is not an iPhone or a real Pixel. The camera is replaced by a file chooser. Safari is untested.
- Not driven: offline mode and service-worker updates, install-to-home-screen, backup restore.
- The old device-to-device Sync (public relay, QR pairing) was removed in v32. Settings must not show a "Sync between devices" section; devices sync only through the signed-in Firebase account.

Keep the feature map honest with `/maintain-verification-skill`.

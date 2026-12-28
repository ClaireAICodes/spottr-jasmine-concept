# Spottr — Spot the Spotter

S01 candidate: one fictional workout using Jasmine’s approved Spot the Spotter design. No account or server-side storage. The original linked storyboard (including navigation and later design states) is unchanged in `concept.html`; it is not part of the saved workout.

## Try S01 locally

Serve the repository over localhost or HTTPS at `/spottr-jasmine-concept/`, not with `file://`. For example, if the checkout is named `spottr-jasmine-concept`, run `python -m http.server 8000` from its parent and open `http://localhost:8000/spottr-jasmine-concept/`. No build step or production dependencies. The browser needs one online load for the service worker to cache and control the shell.

Start the Upper body workout, start and end the set, edit actuals, log the set, stop rest, and finish. Reopen the entry in History. Try `82.5 kg × 9` on a fresh profile for two PRs against the fictional comparison records. The comparison records never appear in History. Reloading while lifting or resting preserves the elapsed clock; reload lands on Home with Resume.

Workouts persist in versioned IndexedDB, isolated to the origin and app path. Browser data deletion removes these workouts. The service-worker cache contains only the S01 static shell; increment its version when changing a cached asset. S01 does not include full V1 installation guidance, template editing, or backup/restore.

## Verify

- `node --test tests/workout.test.mjs`
- `node --check` on `app.mjs`, `workout.mjs`, `save.mjs`, `sw.js`, and both files in `tests/`.
- With Playwright and Chrome installed, run `node tests/browser.cjs`. Optionally set `PLAYWRIGHT_MODULE` to the Playwright package path and `S01_EVIDENCE` to an external folder for screenshots. The runner serves the real static app on a random localhost port at `/spottr-jasmine-concept/`, and uses fresh browser contexts for synthetic-only checks. No fault injection ships in the app.

The prototype uses original local illustrations. No reuse license is granted by this repository.

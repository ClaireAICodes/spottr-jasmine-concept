# Spottr — Spot the Spotter

S02a candidate: one fictional workout with a flexible lineup, using Jasmine’s approved Spot the Spotter design. No account or server-side storage. The original linked storyboard (including navigation and later design states) is unchanged in `concept.html`; it is not part of the saved workout.

## Try S02a locally

Serve the repository over localhost or HTTPS at `/spottr-jasmine-concept/`, not with `file://`. For example, if the checkout is named `spottr-jasmine-concept`, run `python -m http.server 8000` from its parent and open `http://localhost:8000/spottr-jasmine-concept/`. No build step or production dependencies. The browser needs one online load for the service worker to cache and control the shell.

Start the Upper body workout. Use Set queue to move an exercise, select a numbered set or return to a skipped one. Start and end a set, edit actuals, log the set, then stop rest manually. The last saved set and the next target are separate; changing the next target in the queue does not reset rest. Log or skip the remaining sets, finish explicitly, and reopen the entry in History. Try `82.5 kg × 9` on Chest press in a fresh profile for two PRs against the fictional comparison records, which never appear in History. Reloading preserves the session, draft and clock; reload lands on Home with Resume.

Workouts persist in IndexedDB, isolated to the origin and app path. An exercise occurrence is one appearance of a movement in a workout; two occurrences of the same movement have independent sets and a shared movement PR baseline. The session saves a lineup snapshot, a separate order and cursor, and each set’s status. History preserves that saved order and all slots; S01 single-set records remain readable without migration. Browser data deletion removes these workouts. Increment the service-worker cache version when changing a cached asset.

S02a never writes template order or targets. Later S02 work still requires explicit opt-in save-as-template-order and future per-set targets (including adjustment before lifting and “Use this as your target next time?”). Full summary/History, settings, and remaining V1 gates are not covered by this slice.

## Verify

- `node --test tests/*.test.mjs`
- `node --check` on `app.mjs`, `workout.mjs`, `save.mjs`, `queue.mjs`, `sw.js`, and the JavaScript files in `tests/`.
- With Playwright and Chrome installed, run `node tests/browser.cjs`. Optionally set `PLAYWRIGHT_MODULE` to the Playwright package path and `SPOTTR_EVIDENCE` to an external folder for screenshots. The runner serves the real app at its `/spottr-jasmine-concept/` subpath and uses fresh synthetic browser contexts. Fault injection and legacy/duplicate fixtures are test-only.

The prototype uses original local illustrations. No reuse license is granted by this repository.

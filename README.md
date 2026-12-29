# Spottr — Spot the Spotter

S03a local candidate: personal gym profiles in the offline workout prototype. No account or server-side storage. `concept.html` is the original design storyboard, not part of the saved workout or offline app shell.

## Try it locally

Serve the checkout on loopback or HTTPS, not `file://`. From the checkout’s parent, run `python -m http.server 8000` and open `http://localhost:8000/spottr-jasmine-app/` (substitute the actual checkout name). Use the trailing slash and keep the origin and path stable: both the shell cache and IndexedDB are scoped to that location. The browser needs one online load to install the offline shell. No build step or production dependencies.

From Home, choose **My gyms** to add or edit a profile, select it, or clear the active selection. Name is required, address is optional, and duplicate names are allowed. **Use current location** requests one fix explicitly in a secure context; manual entry works offline and without device permission. Capture or removal is staged until **Save**. The app does not geocode, track, or send saved coordinates anywhere.

Active gym is future planning context only. It does not change the fictional Foundry template, a workout in progress, or saved History. Linked-template authoring and gym snapshots for future linked workouts, library/media, and backup/restore are not in this slice.

The existing workout supports Start/Resume, a reorderable set queue, skip controls, Confirm and Rest, and explicit Finish & save. Template order/target changes require separate consent; they never rewrite History. Settings’ PR celebrations switch affects live feedback, not the recorded PR facts. The session, draft, Rest clock, settings and History persist locally.

## S02 v8 → S03a v9

An online visit can install the new shell while the old worker still serves its controlled tabs. V9 waits; it does not take over an in-progress tab. Once the last v8-controlled tab or app window closes, reopen Spottr. A regular refresh then serves a coherent v9 shell. Refreshing while v8 tabs remain can still serve v8; a network-bypassing refresh is not an upgrade shortcut. If a blocked screen appears, close other Spottr tabs and choose **Try again**; if the old shell is still waiting, close this tab too and reopen. Do not clear browser data to force the update.

V9 retires only older caches in this app’s path namespace. The first successful IndexedDB v2 upgrade adds empty gym profiles and selection stores without rewriting existing workout, template, set or preference records. **The rollback boundary is the committed v2 migration**: S02 opens explicitly at v1 and gets `VersionError` on an upgraded database. After that point recovery must use v2-compatible code; do not redeploy v8 as a rollback, delete data, or attempt a schema downgrade. This candidate is for local verification only, not deployment authorization.

## Verify

Use Node, installed Chrome and Playwright. On Windows, set `PLAYWRIGHT_MODULE` to the native absolute path to the Playwright package when it is not locally resolvable. Set `SPOTTR_EVIDENCE` to a directory outside the checkout for screenshots.

```bash
node --test tests/*.test.mjs
for file in *.mjs sw.js tests/*.mjs tests/*.cjs; do node --check "$file" || exit; done
node tests/browser.cjs
node tests/shell-upgrade.cjs
```

Allow several minutes for the full Chrome suite. The upgrade gate separately serves the exact S02 commit `3c827f4447a99a00b2ce49193192146ae52d00d3` and committed `HEAD` (or `SPOTTR_CANDIDATE`) at the same disposable loopback subpath. It uses synthetic data, real service workers and IndexedDB, multiple tabs, and a disconnected browser with the origin disabled. Focused gates: set one of `SPOTTR_GYM_ONLY=1`, `SPOTTR_GYM_UI_ONLY=1` or `SPOTTR_GYM_LOCATION_ONLY=1` for `tests/browser.cjs`. For changes to cached assets, update the scoped worker cache version.

The prototype uses original local illustrations. No reuse license is granted by this repository.

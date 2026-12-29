# Spottr — Spot the Spotter

S03c local candidate: offline exercise setup frames, a shared exercise library, and personal gym profiles. No account or server-side storage. `concept.html` is the original design storyboard, not part of the saved workout or offline app shell.

## Try it locally

Serve the checkout on loopback or HTTPS, not `file://`. From the checkout’s parent, run `python -m http.server 8000` and open `http://localhost:8000/spottr-jasmine-app/` (substitute the actual checkout name). Use the trailing slash and keep the origin and path stable: both the shell cache and IndexedDB are scoped to that location. The browser needs one online load to install the offline shell. No build step or production dependencies.

From Home, choose **My gyms** to add or edit a profile, select it, or clear the active selection. Name is required, address is optional, and duplicate names are allowed. **Use current location** requests one fix explicitly in a secure context; manual entry works offline and without device permission. Capture or removal is staged until **Save**. The app does not geocode, track, or send saved coordinates anywhere.

Active gym is future planning context only. It does not change the fictional Foundry template, a workout in progress, or saved History. In **Exercises**, browse, create, edit or deliberately duplicate shared entries. Add up to five ordered setup frames per exercise. Media is prepared and saved locally. A workout freezes its setup frames at start; Ready shows only the current exercise occurrence’s frozen frames. Editing, duplicating, or removing live links does not change an active workout or History. A pre-media workout does not gain frames on upgrade. Linked-template authoring, gym snapshots, media cleanup and backup/restore are not in this slice.

Supported uploads are JPEG and still PNG photos, and short **silent VP8-only WebM** clips in browsers with the required local codecs. Ordinary camera MP4/MOV, audio tracks, and other video codecs are not supported. Verification below is Windows desktop Chrome with narrow viewport emulation, not physical Safari, iOS or installed-PWA verification.

The existing workout supports Start/Resume, a reorderable set queue, skip controls, Confirm and Rest, and explicit Finish & save. Template order/target changes require separate consent; they never rewrite History. Settings’ PR celebrations switch affects live feedback, not the recorded PR facts. The session, draft, Rest clock, settings and History persist locally.

## S03b shell v15 / DB v3 → S03c shell v19 / DB v4

An online visit can install the new shell while v15 still serves its controlled tabs. Close all old Spottr tabs and app windows, then reopen normally. If database opening is blocked, close the other Spottr tabs and choose **Try again**. If the old shell is still waiting, close this tab too and reopen. Do not clear browser data to force the update.

Shell v19 retires only older caches in this app’s path namespace. The first successful IndexedDB v4 upgrade adds media storage without rewriting existing workout, template, set, exercise, gym or preference records. **The rollback boundary is the committed v4 migration:** v15 opens explicitly at v3 and cannot open v4. After migration, use v4-compatible code; do not redeploy v15 as a rollback, delete data, or attempt a schema downgrade.

**If v15 is still active, the new app waits before opening DB v4.** In the exact-version Chrome test, both a network reload that bypassed the worker and **Try again** left DB v3 intact while v15 was active; v15 tabs could still reopen offline. Close the old Spottr clients and reopen normally to let v19 activate. If another tab still holds a database connection, close it and choose **Try again**. The v18 premature-migration repro below is historical and is not present in the tested v19 candidate. This is local verification, not deployment authorization.

## Verify

Use Node, installed Chrome and Playwright. On Windows, set `PLAYWRIGHT_MODULE` to the native absolute path to the Playwright package when it is not locally resolvable. Set `SPOTTR_EVIDENCE` to a directory outside the checkout for screenshots.

```bash
node --test tests/*.test.mjs
for file in *.mjs sw.js tests/*.mjs tests/*.cjs; do node --check "$file" || exit; done
node tests/browser.cjs
SPOTTR_MEDIA_UPGRADE=1 node tests/shell-upgrade.cjs
SPOTTR_MEDIA_UPGRADE=1 SPOTTR_MEDIA_BYPASS_PROBE=1 node tests/shell-upgrade.cjs
node tests/media-storage-browser.cjs
node tests/photo-preparation-browser.cjs
node tests/video-preparation-browser.cjs
SPOTTR_EXERCISE_MEDIA_ONLY=1 node tests/browser.cjs
SPOTTR_LOCAL_VIEWER_ONLY=1 node tests/browser.cjs
SPOTTR_READY_MEDIA_ONLY=1 node tests/browser.cjs
```

Allow several minutes for the full Chrome suite. `SPOTTR_MEDIA_UPGRADE=1` serves raw Git blobs from exact S03b commit `670fb88b75b7db74482f62fed0553671ab3857fe` and committed `HEAD` (or `SPOTTR_CANDIDATE`) at one disposable loopback origin and subpath. It asserts direct fresh boot and an unpinned network bypass: DB v3 must remain unchanged on boot and Retry while the old worker is active, and the old shell must still reopen offline. After activation it holds a real legacy DB connection to assert blocked Retry, then checks preserved rows and unrelated cache, offline cold reopens, media added through the real picker, copy/unlink isolation, frozen photo and clip playback, and rejection of v3 opens after v4. The offline leg disables both browser networking and origin responses. `SPOTTR_MEDIA_BYPASS_PROBE=1` instead pins the defective v18 commit `5b901daf4298421765aa847a05762b3e325c7c5e`; a `REPRO` receipt confirms the original defect, not a passing upgrade. Historical v9→v15 and v8→v9 modes remain available with their original committed targets. For changes to cached assets, update the scoped worker cache version. Keep the worker's database-version reply aligned with the schema its cached app opens.

The prototype uses original local illustrations. No reuse license is granted by this repository.

# S03b read-only exercise browsing checkpoint

Base: `daf58a11186f968b0471a0b67bd3f78368b4649a` on `app/shared-exercise-library`.
Design input: `s03b-design/NORA.md`, SHA-256 `885afce820e21940bc7d21a118280d79685b38245642b50d4985065dffe78426`.

- The primary rail is Home, Exercises, History, Settings. Home retains its shortcuts and workout entry. Detail, gyms, the workout floor, and the saved receipt do not show the rail.
- Exercises reads stored records across gyms. Search and stable bibs reuse the domain normalization and ordering. The browser entry keeps query, scroll, and an ID-based focus token; the detail route keeps only the exercise identity and parent marker. No route state is serialized into the URL. Reads are refreshed on entry/return; empty, no match, unavailable, and read failure are distinct.
- Future Home uses `readTemplatePreview`; a deleted or invalid template does not get demo labels, targets, or a Start action. Active Home and Ready use the saved session; the demo press illustration is retained, but its text comes from the snapshot.
- The scoped shell cache is v10 and precaches the exercise domain, view, rail module, and stylesheet. Worker activation remains browser-managed. The app fences opening DB v3 if this scope still has the v8 or v9 cache.

## Repeat local verification

Use installed Chrome and Playwright as in `README.md`. Optionally set `SPOTTR_AXE_MODULE` to an installed axe-core directory.

- `SPOTTR_EXERCISE_UI_ONLY=1 node tests/browser.cjs`: real Chrome and IndexedDB, synthetic records; 320×568 keyboard and scroll restoration, wider detail split, two equal names, Unicode category/name search, safe long text, imported badge, true empty/no-match, list/detail read failure and retry, missing detail, held read while leaving the list, Back/Forward, and frozen active Home/Ready. List and detail reload from the service worker with networking disabled and an uncached fetch proven to fail.
- `SPOTTR_TEMPLATE_ONLY=1 node tests/browser.cjs` and `SPOTTR_CLOSEOUT_ONLY=1 node tests/browser.cjs`: previously failing offline reload paths. The template conflict assertion now explicitly requires repair rather than demo fallback for deleted/ambiguous templates, while continuing to verify stale consent and saved actuals.
- `node --test tests/*.test.mjs`, JS syntax checks and `git diff --check`.

Internal checkpoint only. No New/Edit/Copy UI, media, or template authoring. The exact v9→v10 waiting/blocked cross-version shell rehearsal is deferred until after the editor lane; this checkpoint is not release approval. Screen-reader and physical-device keyboard validation are not covered by the Chrome automation.

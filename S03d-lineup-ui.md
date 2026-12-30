# S03d — Connected lineup checkpoint

From New or Edit workout, Add exercise opens the existing Exercises roster in selection mode, without the root rail. Search, detail, Setup frames, New and Duplicate reuse the library routes. Only Add to workout links a freshly checked shared exercise ID. Cancel restores the editor and its scroll/focus; returning from exercise detail restores filtered roster focus. The editor stays in memory while browsing; history stores navigation and search metadata, not form values. No draft recovery across a hard reload of an unsaved editor is implied.

Each occurrence and planned set receives a separate stable key. Keyboard-operable Options menus move or remove full keyed items, with confirmation for removal and no way to remove the last set without removing its occurrence. Raw kg/reps stay with the slot, and Save focuses the first invalid target. Saving no occurrences is Save draft; saving a valid nonempty draft promotes its existing ID. The existing DB v4 transaction rechecks revision, gym, and exercise membership. Stale links preserve the edit for repair; a rolled-back save preserves the same intent for unchanged retry. The checkout did not change the storage schema or DB v4 handover guard. Shell generation 21 caches the updated app.

## Verification

- `node tests/workouts-ui-browser.cjs`: Chrome 158.0.8127.109, 320px and 1280px, controlled service worker, browser network and origin both disabled. Verifies library-only New/Copy, picker search/focus and cancel, repeated exercise identity, keyed set and occurrence moves/removal, kg and reps validation, dirty Back, stale revision and missing exercise, real promotion rollback and same-intent keyboard retry, reload, unchanged execution data, demo Start and Home Resume.
- `node --test tests/*.test.mjs`: 23 passed.
- `node tests/template-authoring-browser.cjs` and `node tests/media-storage-browser.cjs`: offline authoring, atomicity/replay, frozen active/history/media isolation and existing DB upgrade guard.
- `SPOTTR_EXERCISE_UI_ONLY=1 node tests/browser.cjs` and `SPOTTR_EXERCISE_COPY_ONLY=1 node tests/browser.cjs`: existing standalone library and copy journeys.

Not release acceptance. Remaining: explicit-gym whole-workout duplication UI, personal Start and frozen snapshots/source consent, combined exact-candidate shell upgrade, Jasmine fidelity, and independent review. Nested picker forced failure of browser history traversal and physical devices were not independently rehearsed.

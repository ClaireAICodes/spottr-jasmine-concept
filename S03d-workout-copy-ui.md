# S03d — Explicit-gym workout copy checkpoint

Open a saved, ready personal workout with resolved exercise and gym links, then select **Duplicate**. The form shows the saved source and plan counts. Its destination starts blank, even when only one gym is saved. Options use saved gym IDs, with address and ID disambiguation as needed; the active gym is never used as a default. With no saved gyms, the form explains where to add one and offers no save.

Cancel makes no write and returns focus to Duplicate when available. If the chosen gym disappears, the title remains, the selection clears, and the user must choose again. An unavailable or changed source blocks the copy. An aborted or unconfirmed save retains the same destination ID and operation receipt key for an unchanged retry. A confirmed copy opens its own detail, announces success, and focuses its heading. Back restores focus to the copied row; Forward reopens the saved detail, not the copy form. If history traversal is dropped, the fallback retains the saved detail with a Back path via the original.

The existing `duplicatePersonalTemplate` transaction preserves ordered targets and shared exercise IDs, assigns a new template ID and new occurrence and slot keys, and never writes to the original, active workout, History, library, or current-gym selection. The shell cache advances from 21 to 23 (22 was the first review candidate). IndexedDB stays at v4 and the positive worker acknowledgement and update guards are unchanged.

## Verification

- Review fix-back: `Yard` at `West Pier` and `Yard · West Pier` without an address originally produced the same visible label. The added browser assertion failed on generation 22 before the fix. The chooser now disambiguates the displayed labels and repeats the exact selected option in confirmation. The regression checks both choices, then saves `west-marker` through the abort/retry path and checks the persisted ID after reload and its label on a cold reopen.

- `node tests/workouts-ui-browser.cjs`: Chrome 158 at 320px and 1280px, controlled service worker with browser networking and origin responses disabled. Checks explicit ID and source revision in the real write receipt, cancel/no saved gyms, vanished gym/source and changed source, abort after receipt request and identical keyboard retry, one copy with disjoint keys, saved detail and list focus, reload and fresh-tab reopen, unchanged active/History and library, plus metadata, lineup, demo Start and Home Resume regressions.
- `node --test tests/*.test.mjs` — 23 passed.
- `node tests/template-authoring-browser.cjs`, `node tests/media-storage-browser.cjs`, `SPOTTR_EXERCISE_UI_ONLY=1 node tests/browser.cjs`, and `SPOTTR_EXERCISE_COPY_ONLY=1 node tests/browser.cjs` — targeted regressions. The media test is the existing DB upgrade regression, not the combined S03d candidate upgrade.

Not S03d acceptance. Personal Start, frozen snapshots and source consent, combined exact-candidate upgrade, Jasmine fidelity and independent exact-candidate review remain open. The copy form is not a persisted draft; physical devices and forced dropped traversal on copy success were not rehearsed.

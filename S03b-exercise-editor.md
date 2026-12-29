# S03b exercise creation and editing checkpoint

Base `60181425c032db048a8511d6b5f1cfd919e43c49`, branch `app/shared-exercise-library`. Approved Jasmine handoff SHA-256 `885afce820e21940bc7d21a118280d79685b38245642b50d4985065dffe78426`.

The editor uses the existing strict storage methods; it does not change the database schema, IDs, bibs or workout snapshot code. A rejected insert locks the captured draft and retries the same ID and normalized payload. A rejected edit rereads the record before retrying and never rebases automatically. Confirmed stale reload replaces the draft only after a successful read. Editor history contains route/focus metadata only; drafts live in the current document. New saves replace the editor with detail; edits return to refreshed detail. Shell cache v11 includes the editor module.

Run `SPOTTR_EXERCISE_EDITOR_ONLY=1 node tests/browser.cjs` with installed Chrome and Playwright for the served short-phone editor journey. `SPOTTR_EXERCISE_UI_ONLY=1 node tests/browser.cjs` covers the existing offline browsing and navigation seams. Run `node --test tests/*.test.mjs`, JS syntax checks and `git diff --check`.

Internal checkpoint: Copy UI, full candidate regression and exact S03a→final multi-tab shell/DB rehearsal remain deferred. Physical soft keyboard and screen-reader validation are not covered by automation.

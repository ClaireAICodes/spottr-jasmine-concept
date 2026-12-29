# S03b exercise creation and editing checkpoint

Base `60181425c032db048a8511d6b5f1cfd919e43c49`, branch `app/shared-exercise-library`. Approved Jasmine handoff SHA-256 `885afce820e21940bc7d21a118280d79685b38245642b50d4985065dffe78426`.

The editor uses the existing strict storage methods; it does not change the database schema, IDs, bibs or workout snapshot code. A rejected insert locks the captured draft and retries the same ID and normalized payload. A rejected edit rereads the record before retrying and never rebases automatically. Confirmed stale reload replaces the draft only after a successful read. Editor history contains route/focus metadata only; drafts live in the current document. New saves replace the editor with detail; edits return to refreshed detail. Shell cache v11 includes the editor module.

Run `SPOTTR_EXERCISE_EDITOR_ONLY=1 node tests/browser.cjs` with installed Chrome and Playwright for the served short-phone editor journey. `SPOTTR_EXERCISE_UI_ONLY=1 node tests/browser.cjs` covers the existing offline browsing and navigation seams. Run `node --test tests/*.test.mjs`, JS syntax checks and `git diff --check`.

Internal checkpoint: Copy UI, full candidate regression and exact S03a→final multi-tab shell/DB rehearsal remain deferred. Physical soft keyboard and screen-reader validation are not covered by automation.

## Shell v14 navigation fix-back

If native Back cannot return to the editor within the existing traversal budget, the app branches history at the reached entry and re-creates the editor’s invoker and route. The forward entries on the abandoned branch are replaced, but the same mounted editor owns the draft, original revision, insertion intent and form focus. The history entries contain no draft fields. Explicit Discard returns to the invoker without an exercise write. An in-flight save that commits after failed restoration settles on the reached route without replaying the save; a failed write retains the live draft and its recovery action. Database version stays at 3.

The full Chrome harness runs native two- and eleven-entry Back, dropped Forward, stale-revision review after dropped recovery, and real held writes with normal and dropped recovery. Run individual cases with `SPOTTR_RECOVERY_ONLY=dirty|dirty-deep|dirty-no-forward|stale-no-forward|save|save-no-forward` (choose one value). Run `SPOTTR_EXERCISE_UPGRADE=1 node tests/shell-upgrade.cjs` from the committed candidate for the exact v9/DB v2 → v14/DB v3 handover.

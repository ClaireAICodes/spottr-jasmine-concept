# S03b deliberate exercise duplication

Base `757e308ec9ad19b4981c82cf9f24c6efee3b9c5e`, branch `app/shared-exercise-library`. Jasmine handoff SHA-256 `885afce820e21940bc7d21a118280d79685b38245642b50d4985065dffe78426`.

Duplicate opens the shared editor with the original bib, an unnumbered New bib, and the original’s category and full setup. Only activating **Save copy** submits. The frozen destination ID, normalized fields and loaded source revision go through the existing strict copy transaction; Retry save resends them unchanged. Explicitly replacing a stale draft rereads the source and starts a fresh intent. The saved route is read-only detail; forward traversal cannot resubmit. The back path follows the original’s Duplicate button and then its row in the filtered list. Navigation context is not a stored relationship between exercises.

The scope-specific shell cache is v12 and includes the reused editor module and exercise stylesheet. The database remains v3. No template, workout, PR or migration code changed.

Run `SPOTTR_EXERCISE_COPY_ONLY=1 node tests/browser.cjs` with Chrome and Playwright (`PLAYWRIGHT_MODULE` if installed externally). The 320×568 journey uses a controlled offline page, real IndexedDB post-request abort, identical retry, stale recovery, same-name save, independent edit and keyboard focus/history assertions. The full browser harness also invokes the copy journey.

Next gates: run the full browser regression on the committed candidate, then rehearse exact S03a `253cb159f44203ad86542e3703bd964663459fa6` (shell v9/DB v2) to that candidate (shell v12/DB v3) at one origin with multiple controlled tabs, blocked-upgrade recovery and a genuinely offline reopen. The storage-only v2→v3 test is not that shell handover. Physical soft keyboard and screen reader were not tested.
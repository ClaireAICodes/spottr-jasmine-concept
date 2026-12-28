# Spottr — Spot the Spotter

S02b candidate: one fictional workout with a flexible lineup and opt-in template updates, using Jasmine’s approved Spot the Spotter design. No account or server-side storage. The original linked storyboard (including navigation and later design states) is unchanged in `concept.html`; it is not part of the saved workout.

## Try S02b locally

Serve the repository over localhost or HTTPS at `/spottr-jasmine-concept/`, not with `file://`. For example, if the checkout is named `spottr-jasmine-concept`, run `python -m http.server 8000` from its parent and open `http://localhost:8000/spottr-jasmine-concept/`. No build step or production dependencies. The browser needs one online load for the service worker to cache and control the shell.

Start the Upper body workout. Use Set queue to move an exercise, select a numbered set or return to a skipped one. Start and end a set, edit actuals, log the set, then stop rest manually. The last saved set and the next target are separate; changing the next target in the queue does not reset rest. Log or skip the remaining sets, finish explicitly, and reopen the entry in History. Try `82.5 kg × 9` on Chest press in a fresh profile for two PRs against the fictional comparison records, which never appear in History. Reloading preserves the session, draft and clock; reload lands on Home with Resume.

Workouts persist in IndexedDB, isolated to the origin and app path. An exercise occurrence is one appearance of a movement in a workout; two occurrences of the same movement have independent sets and a shared movement PR baseline. The session saves a lineup snapshot, a separate order and cursor, and each set’s status. History preserves that saved order and all slots; S01 single-set records remain readable without migration. Browser data deletion removes these workouts. Increment the service-worker cache version when changing a cached asset.

Moving exercises only changes this workout. Open **Review order for next time** to explicitly copy the complete exercise order. **Adjust → Apply to this set** changes only the session plan; **Update template target** separately copies it for next time. After logging, the Rest slip can copy the saved set’s actual weight and reps to that exact template slot. **Keep template** or leaving the offer never copies anything. Start another workout to see durable template changes, including offline.

A template occurrence is one appearance of a movement; its set slots keep their own source keys even when the occurrence moves. The session retains its original lineup, session target overrides, and the last acknowledged template revision separately. Every copy validates the active workout, source and exact proposal in the same transaction that records the decision; it does not write set results or History. An older unlinked workout can still run but cannot copy improvements to a template. A source conflict disables copying for that workout rather than guessing which template slot to overwrite. Full summary/History, settings, and remaining V1 gates are not covered by this slice.

## Verify

- `node --test tests/*.test.mjs`
- `node --check` on all root `.mjs` files, `sw.js`, and the JavaScript files in `tests/`.
- With Playwright and Chrome installed, run `node tests/browser.cjs`. Optionally set `PLAYWRIGHT_MODULE` to the Playwright package path and `SPOTTR_EVIDENCE` to an external folder for screenshots. The runner serves the real app at its `/spottr-jasmine-concept/` subpath and uses fresh synthetic browser contexts. Fault injection and legacy/duplicate fixtures are test-only.

The prototype uses original local illustrations. No reuse license is granted by this repository.

# S03b workout snapshot handoff

- `store.readTemplatePreview()` returns a detached plan with the current shared
  `exercise`, `setup`, and `category`. Read it when showing a future plan, not
  when showing a resumed workout. `store.read()` still returns the raw
  canonical template alongside saved active and History sessions. A broken
  future reference does not prevent those sessions from being read.
- `store.start()` returns the saved active session first. Otherwise it resolves
  the canonical template and library rows and saves the lineup and active
  pointer in one strict transaction. `session.source` is the raw template at
  start (and its canonical updates after consent); display the frozen `lineup`,
  not `source`. Legacy sessions without a lineup still use their saved plan.
- Use stable `exerciseId` for PR comparisons; use occurrence IDs and slot IDs
  for workout actions. Template consent maps through the original row and slot
  keys and patches only targets or row order, plus the template revision.
- Preview and new start reject `WorkoutExerciseUnavailable` with `exerciseId`
  and `rowKey` for a missing link, and `WorkoutTemplateUnavailable` for a
  missing/invalid canonical template. Distinguish these repair states from
  storage failures. Only the shipped inline demo ID/text pairs may fall back
  without a library record (even when repeated or reordered). Future authoring
  should write ID references without inline demo display text; never recover a
  missing link by name. The existing single template key is unchanged.
- Rendering is intentionally unchanged here. Wire future Home labels to the
  preview and active Home to the snapshot; handle repair without default labels
  or a Start action. In Ready, replace the literal demo press setup text with
  escaped snapshot setup while retaining the illustration where appropriate.
  Queue, Rest, resume, ledger and receipt must not live-resolve library text.
- Do not deploy this checkpoint with v9: coordinate the shell replacement and
  rehearse exact prior bytes, waiting/blocked upgrade and cold offline reopen
  as documented in `S03b-storage.md`. No schema change beyond its DB v3.

Run `SPOTTR_SNAPSHOT_ONLY=1 node tests/browser.cjs` with installed Playwright
and Chrome. The test blocks service workers and uses real IndexedDB at a
throwaway origin. It exercises cross-tab rename during Rest, snapshot recovery,
canonical consent, rollback, broken links, repeated IDs and independent PRs.

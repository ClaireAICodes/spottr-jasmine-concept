# S03d — Personal future-set target consent

Base: `d98819b13de9b648dd8ec4cc11ec561cbb09cea0`. This checkpoint supersedes the personal **target** write fence in `S03d-personal-start.md`; personal **order** consent remains disabled.

The existing Ready and Rest consent controls now identify the frozen personal plan instead of the demo. Adjust still applies only to the active set. Rest still logs the actual and PR before a separate optional offer. A template decision re-derives the offer inside the active-session transaction, checks the acknowledged source identity/revision and occurrence/slot/exercise mapping, and checks the selected live exercise link before writing. Only the selected slot and revision change in the live template. The session records the decision and acknowledges the revised source without rewriting the frozen lineup or actuals. Abort rolls both writes back. DB v4 and upgrade guards are unchanged; shell cache 24 → 25.

Verification on Chrome 158.0.8127.109:

- `SPOTTR_PERSONAL_CONSENT_ONLY=1 node tests/browser.cjs`: offline with origin denied and an uncached network probe; Ready accept, Rest accept after a real transaction abort and retry, decline, ignore/Stop, actual matching the already acknowledged target, and second-tab revision conflict. Repeated exercise IDs and unequal targets distinguish the selected occurrence/slot. Cold Resume retains the frozen plan and logged actual; fresh Start sees only the intended change. Demo source unchanged.
- `SPOTTR_TEMPLATE_ONLY=1 node tests/browser.cjs`: existing demo target/order, stale/missing/ambiguous conflicts, and held-write/Stop regressions.
- `node tests/workouts-ui-browser.cjs`: offline at 320 and 1280 px, including changed/removed source and frozen media Resume.
- `node tests/template-authoring-browser.cjs`: offline real IndexedDB authoring, competing writes, rollback/replay and snapshot/media isolation.
- `node --test tests/*.test.mjs`: 24 passed, including personal identity and order-fence cases.

No combined upgrade, fidelity or integrated acceptance, physical-device test, push or deployment. Independent read-only review is required on the exact local candidate.

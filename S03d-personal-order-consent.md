# S03d — Personal workout order consent

Approved base: `6133ac442471e4ba5458393d967b6dce32d624bb` (personal target consent). Early runtime checkpoint: `89595bcb68517f9836e1d271c6e15ad1ff40f493`. Before implementation the personal order offer returned `undefined` after a valid durable move.

Reordering stays session-only until **Save template order** in the existing review. The decision transaction rechecks the active session, phase and revision, the exact personal source and acknowledged revision, the complete keyed permutation and unchanged slot mappings/targets, and every linked exercise ID. It writes the existing rows in the approved order and acknowledges the decision/revision atomically. No slot, exercise, media, set-result or frozen lineup write is added. Target consent still patches only the selected slot; the demo paths and DB v4 upgrade guards are unchanged. Shell cache advances 25 → 26.

## Verification

- `SPOTTR_PERSONAL_ORDER_ONLY=1 node tests/browser.cjs`: Chrome 158.0.8127.109 at 320 and 1280 px, browser offline with origin denied and an uncached network probe. Repeated occurrences and two skipped slots, unequal targets, one actual different from plan, durable reorder before consent, explicit acceptance, decline, ignore/Stop, second-tab source revision conflict and stale/replayed decisions. A real IndexedDB abort after the session write request rolled back both session and template; retry advanced each revision once. Cold Resume retained the frozen lineup, local order, skips and actual; fresh Start had the exact saved order and original targets and no inherited skips. History, frozen photo references, photo bytes and demo template remained intact.
- `SPOTTR_PERSONAL_CONSENT_ONLY=1 node tests/browser.cjs` and `SPOTTR_TEMPLATE_ONLY=1 node tests/browser.cjs`: existing personal target and demo target/order suites passed, including rollback, stale/missing/ambiguous sources and held transaction/Stop.
- `node tests/workouts-ui-browser.cjs` and `node tests/template-authoring-browser.cjs`: both passed in Chrome.
- `node --test tests/*.test.mjs`, changed JavaScript syntax and Git diff checks: see exact-candidate handoff.

Independent exact-candidate review required. No combined upgrade, Jasmine fidelity, integrated acceptance, physical-device test, push, or deployment.

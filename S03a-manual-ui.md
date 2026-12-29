# S03a manual UI checkpoint

This slice wires the Home tag, personal gym list and manual editor to the S03a IndexedDB store. Active gym changes only future planning context. Home still shows the workout’s literal Foundry location. Duplicate labels use addresses in the list and a stable ID prefix where needed; Home shows no address or coordinates. Manual edit carries the loaded point forward unchanged.

- `gym-view.mjs` owns gym routes, list/editor rendering and write recovery. The editor form’s second column is the extension point for optional location controls; there is no device prompt or simulated location path here.
- On write abort, keep the editor values and reconcile a retry from the stable ID and original revision. On stale editor state, explicitly reload the saved version; on stale selection, explicitly reload the list. Neither path overwrites newer data blindly.
- `gym.css` scopes Jasmine’s tag, form, and recovery styles to these screens. The narrow phone test uses reduced motion and checks visible, focused recovery and Tab/Enter retry.

Verification: `node --test tests/*.test.mjs`; `SPOTTR_GYM_UI_ONLY=1 node tests/browser.cjs`; `SPOTTR_GYM_ONLY=1 node tests/browser.cjs`. The Chrome UI harness serves the real app on loopback with service workers blocked. Use `PLAYWRIGHT_MODULE` with the native absolute path to Playwright on Windows. Optional `SPOTTR_EVIDENCE` captures the short-phone recovery state.

**Not released or offline-shell verified.** The next slice must add real location interactions, coordinate service-worker/cache rollout for `gym-view.mjs` and `gym.css` plus the v2 database upgrade, and run the final coupled gates. The old S02 shell cannot reopen v2. Linked-template snapshots remain unimplemented. No changes to workout, template/history identity or PR settings.

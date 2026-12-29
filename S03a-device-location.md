# S03a device location checkpoint

Local-only on `app/personal-gym-profiles`. Exact base: `282ba4112afe47b9e3f97d1ad19c97729601c1fb`; early capture checkpoint: `52e6b75872d5b9139191cb3488ba63fd663cc5c8`. Design authority: `s03a-design/NORA.md` in the delivery repository (SHA-256 `6cf63f03ba15739a78ef9429f445ec9c5153e81d8cc3f91c26c18fc4bf806bdf`) and this repository’s `S03a-manual-ui.md`.

- Use/Replace/Retry is explicit, one-shot and secure-context only. Requests use fresh fixes and a 12-second browser timeout plus an editor deadline. Cancel ignores the result; it cannot dismiss a browser permission prompt or revoke permission.
- The editor validates and stages coordinates or removal, never fills in the manual address, and keeps the last staged or saved point after a failed capture. Only Save can commit a point. Pending requests are fenced at Cancel, navigation, form replacement, and submit. Save takes a snapshot of the displayed draft; an in-flight fix cannot change it afterwards.
- Permission, services, timeout, and unsupported errors offer recovery without blocking manual entry or Save. Offline is advisory; reconnecting does not request a fix. No app geocoding, tracking, coordinate logging, or changes to workout/history/template behavior.

## Verification

Run with `PLAYWRIGHT_MODULE` pointing to the native absolute path of Playwright on Windows:

| Gate | Evidence |
| --- | --- |
| `SPOTTR_GYM_LOCATION_ONLY=1 node tests/browser.cjs` | Chrome 158.0.8127.109; simulated fixes and races, expiry, errors, insert abort/retry, navigation, previous point preservation, removal, offline manual save, and keyboard recovery at 320×568. Native Chrome permission grant and coordinate override on secure loopback at 1280×800; insecure-origin rejection with manual save. |
| `SPOTTR_GYM_UI_ONLY=1 node tests/browser.cjs` | Existing manual flow, read/write aborts and cross-tab regressions. |
| `SPOTTR_GYM_ONLY=1 node tests/browser.cjs` | Real IndexedDB v1→v2 upgrade and existing isolation, rollback, idempotence, stale-tab, and reopen gates. |
| `node --test tests/*.test.mjs` | All 21 unit tests passed. JavaScript syntax and exact-base Git diff checks also passed. |

Optional `SPOTTR_EVIDENCE` emits a short-phone offline/unsupported recovery screenshot with no coordinates. Browser gates block service workers. The offline test covers manual editing and local Save after the app has loaded; it does not establish safe offline-shell rollout. No physical device or OS prompt interaction was tested, and nothing was pushed or published. Safe v8→candidate shell/IDB rollout, cross-version acceptance, visual fidelity signoff, and linked-template snapshots remain separately scoped.

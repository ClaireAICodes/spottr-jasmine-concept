# S03d — Workouts metadata checkpoint

The five-tab production rail opens Workouts. Its personal roster reads DB v4 and keeps loading, a successful empty read, failed reads and an unavailable detail distinct. The fictional Upper body / Foundry demo still uses the existing Start/Resume flow; there is no personal Start button. New requires a title and a deliberate saved gym ID or No gym. It writes an empty lineup. Edit submits the existing ordered occurrence and slot keys, shared exercise IDs and numeric targets unchanged, against the read revision. A template's gym choice does not set the active gym.

Dirty Back keeps the mounted draft; a dropped Forward traversal re-anchors the caller and editor using route metadata, not form values. An aborted save keeps the draft and uses the same durable intent on an unchanged retry. A stale edit retains input and cannot overwrite; replacing the edits with the newer record requires confirmation. The worker caches the new assets in shell generation 20; DB version and the scoped positive DB v4 acknowledgement guard are unchanged. Fresh controlled offline reload was exercised; this is not the combined release handover test.

## Reproduce

With installed Chrome and Playwright resolvable, run `node tests/workouts-ui-browser.cjs`, `node --test tests/*.test.mjs`, `node tests/template-authoring-browser.cjs` and `node tests/media-storage-browser.cjs`. The UI test serves production assets under a disposable subpath, disables both the origin and browser network, and uses real IndexedDB. It covers 320px and 1280px, read failure/retry, missing detail, keyboard validation and focus, dirty deep Back (including dropped Forward), rollback after the receipt request succeeds, same-intent retry and no duplicate record, cold offline reload, competing revision and explicit reload, explicit gym ID and preserved keys/targets, the demo Start and Home Resume.

Remaining: linked Exercises picker; keyed per-set editor and promotion; explicit-gym duplication UI; personal Start, immutable snapshots and source consent; combined shell upgrade; Jasmine fidelity and independent exact-candidate review. This checkpoint is not S03d acceptance.

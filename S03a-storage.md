# S03a gym storage handoff

`save.mjs` exports `validateGymDraft({name,address?,point?})`: a pure normalizer that throws `TypeError` on invalid input. Name and optional manual address are trimmed; absent address is `''`. Point is `null` or `{latitude,longitude,accuracy}` (degrees and nonnegative metres); pass `null` to remove it. Edits replace all draft fields, so retain the loaded point and address unless intentionally changed.

From `openWorkoutStore()`:

- `readGyms()` returns `{profiles,selection}` in one read transaction. Profiles are in stable ID order, with `{id,revision,name,address,point}`. `readGym(id)` returns one profile or `undefined`. Read errors reject; do not show them as an empty list.
- `createGym(id,draft)`: allocate `crypto.randomUUID()` once per new draft and reuse it when reconciling a retry. Starts at revision `1`; unchanged replay at revision `1` does not add a row. Different content or a newer revision at that ID is stale, not an overwrite. Names are not keys; duplicates are allowed. Create never selects.
- `editGym(id,expectedRevision,draft)`: compares the loaded revision before editing; no-op edits do not increment it. Stable ID; selection stays untouched.
- `setActiveGym(expected,idOrNull)`: send the entire loaded `{id,revision}` selection, initially `{id:null,revision:0}`. The token changes only on a committed selection change (including clear), so select/clear cannot make an old token valid again. Non-null target must exist. Selecting the already-active row with the current token is unchanged.

Mutations resolve only after transaction completion, with `status: 'saved' | 'unchanged' | 'stale' | 'missing'` as applicable and the committed `profile` or `selection` where available. On a rejection or uncertain outcome, keep the draft and re-read by ID or re-read selection before retrying. On stale, require explicit reload/review; do not resubmit against a newer token automatically.

The v2 upgrade adds two empty stores; no personal seed, string matching, or rewrite of S02 records. Active gym is future planning context, never an active workout override. Legacy workout/template labels and History stay literal; this slice does not add links or start-time snapshots for future gym-linked templates. Coordinates never leave the gym data boundary. UI, geolocation, cache rollout and release acceptance are out of scope. An S02 tab can block upgrade until closed/reloaded; S02 code cannot reopen the upgraded database, so coordinate rollout with the cache card (no downgrade migration).

Verify with `node --test tests/*.test.mjs` and `SPOTTR_GYM_ONLY=1 node tests/browser.cjs` (Chrome, Playwright and the exact S02 base available locally in Git). The gym test blocks service workers to exercise the real schema upgrade independently of the later cache rollout.

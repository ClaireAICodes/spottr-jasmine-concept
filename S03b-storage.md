# S03b exercise storage handoff

`openWorkoutStore()` exposes one personal collection across gyms. An exercise
record has `{id, revision, bib, name, category, setup, origin}`; `id` is the
`exerciseId` future references should store. Start at revision 1. Display the
positive integer bib with at least two digits, e.g. `#01`. Never key off a bib,
name or row position. User-created rows have `origin: 'personal'`; only show an
import badge for known import provenance.

| Method | Interface |
| --- | --- |
| `readExercises(query = '')` | Returns a fresh, sorted array. Literal substring on folded name **or** category; blank returns all. Read errors reject, never become empty. |
| `readExercise(id)` | Returns the row or `undefined`. Use for entry, reload and return from editors. |
| `createExercise(id, draft)` | Allocate the destination with `crypto.randomUUID()` once per new insertion intent. |
| `copyExercise(id, sourceId, sourceRevision, draft)` | Pass a new destination UUID, the explicitly loaded source ID/revision, and the final full draft. Load the source by ID and initialize the draft with its category/setup and a suggested name; a copy can be renamed before committing. No write until submission. |
| `editExercise(id, expectedRevision, draft)` | Compare the loaded revision in the write transaction. Replace only editable text; preserve ID, bib, provenance and unknown fields. A no-op at the current revision does not increment it. |

A draft is `{name, category?, setup?}`; send all three fields when keeping the
loaded values. `normalizeExerciseDraft` in `exercise.mjs` is pure, trims the
required name, defaults omitted category/setup to empty strings, leaves their
text (including newlines) intact and projects away extra fields.
`searchExercises(rows, query)` is pure and returns a new array, with NFKC and
Unicode caseless comparison only, sorted by folded name and numeric bib. It does
not alter display text or conflate equal-name records.

Mutations settle only after the strict transaction commits. `saved` or
`unchanged` returns `{status, exercise}`. For inserts, freeze and retry the same
UUID, normalized fields and (for copy) source token on abort or uncertain
completion. A committed retry returns `unchanged` with the **current**
destination, even after subsequent edits to either row. Submission of different
fields or source with the same destination UUID is `stale`, not an overwrite.
An uncommitted copy with a stale source or an edit with a stale revision returns
`stale` with the current source or edit target; an absent source/edit target
returns `missing`. Reload/review explicitly; do not silently substitute a new
revision. Edits do not replay against old revisions: re-read to reconcile an
uncertain edit. Validation/storage errors reject. Keep the draft on rejection.

DB v3 adds empty `exercises` and `exerciseIntents` stores. Insertion serializes
source validation, high-water mark, unique bib, new row and receipt in one
transaction. The internal receipt is not a domain relationship. A copy only
carries final editable text: no original targets, set/history links, PR baseline
or imported provenance. There is no personal seed, even for existing demo
workouts. No existing stores or records are rewritten. Preserve the bib
high-water mark and receipt/identity data if adding backups later.

Future-plan hydration, snapshot-at-start, template authorization, production UI
and shell/cache rollout are separate. Do not deploy this storage-only checkpoint
with the unchanged v9 offline manifest. v2 cannot reopen a v3 database. The
standalone S03a shell rehearsal still targets its exact v9/v2 checkpoint via
`SPOTTR_CANDIDATE=253cb159f44203ad86542e3703bd964663459fa6 node tests/shell-upgrade.cjs`.

Verify with `node --test tests/*.test.mjs` and
`SPOTTR_EXERCISE_ONLY=1 node tests/browser.cjs` (installed Chrome, Playwright and
the exact S03a Git objects). The browser test uses a disposable origin, blocks
service workers, and loads the exact S03a storage module graph before v3. It
checks blocked upgrade/reopen, strict post-request abort, concurrent insert and
edit/copy, Unicode equal-name search, and unchanged legacy stores incl. active
Rest, History, sets, template data, gyms, and the PR setting.

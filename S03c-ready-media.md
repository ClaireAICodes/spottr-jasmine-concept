# S03c Ready setup frames — local handoff

Ready mounts the existing setup-frame strip and viewer from the active lineup occurrence selected by the current set. The live exercise library is not queried for these descriptors. Older occurrences without a media list have no strip, even if the exercise now has media. The viewer and previews use the existing exact-key asset reader; incomplete, unavailable, and late media results do not participate in Start or set timing. The app disposes both the viewer and Ready previews before replacing the owning screen. There are no storage schema or workout-model changes. The isolated shell cache advances to v18 to refresh the changed app and stylesheet.

Long setup notes have a short visible cue and a native disclosure containing the complete notes with line breaks. Compact 48px tiles wrap instead of shrinking. The existing Target, Adjust, Start, Skip and Set queue retain their normal reading order. Modal Back/Escape restores the tile, disclosure state and scroll without remounting Ready.

## Reproduce

Run with Chrome and Playwright; set `PLAYWRIGHT_MODULE` if needed and `SPOTTR_EVIDENCE` to a writable folder for 320×568 PNGs.

```sh
SPOTTR_READY_MEDIA_ONLY=1 node tests/browser.cjs
SPOTTR_SNAPSHOT_ONLY=1 node tests/browser.cjs
SPOTTR_RECOVERY_ONLY=stale-no-forward node tests/browser.cjs
node --test tests/*.test.mjs
```

The Ready journey uses an installed worker, disables networking and origin responses, and proves an uncached request fails. Chrome creates a real geometric JPEG and encodes a deterministic silent VP8 clip, which passes through the production video preparation before saving. The journey opens and plays media, verifies a paused initial frame, uses keyboard and browser Back, compares durable workout state before and after browsing, then commits a copy and edits/unlinks the source through the real store. Offline reopen still shows the original five frames and notes. It also checks a queue switch to a media-less occurrence, a missing asset, Start with an unresolved media promise, saved set and running Rest timer, and a prior snapshot with no media list even after a new live attachment. The pending-read probe defers delivery of a completed IndexedDB read, not an unrelated database-wide write lock.

Not covered by this checkpoint: exact combined v15/v3 migration, full independent review, installed OS/PWA Back, or physical-phone playback. No publication.
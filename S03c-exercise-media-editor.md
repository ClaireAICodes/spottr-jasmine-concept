# S03c exercise media editor — local checkpoint

Approved insert map: `s03c-design/NORA.md` (`934a3a5df64849019162a93121e94b971f6fbbda89f481096ad3b940e4e4b7ea`). Base: `049d64ce4d1bffaae4660a2676c217f70c80b466` on `app/exercise-setup-media`.

The same editor section serves new, edit and duplicate. Five slots include queued and processing jobs. One shared lane runs photo or clip preparation; queued cancellation removes a job outright. Active cancellation frees the draft slot immediately while the lane waits for the native operation to drain. An optional `onDrain` callback on each preparation seam receives a promise for native cleanup, separate from the user-facing result. A removed row cannot accept a late result. Only staged immutable outputs and retained link keys reach storage. The browser may offer out-of-filter files; input probing and typed errors still reject unsupported formats, including audio rather than silently removing it.

A failed write leaves the draft and its ordered attachment intent intact. Retry without changes uses the same prepared objects and keys. Deliberate edits invalidate that retry intent without changing identity or bypassing the revision check. Back/Keep preserves the mounted draft; Discard releases queued files, staged previews and URLs without affecting committed links. Restored copies reread the source revision; media stays out of route state. Saved-preview reads are editor-only. The scoped v16 cache includes both preparation modules, the VP8 container parser and the editor module.

## Verification

With Chrome and Playwright available (`PLAYWRIGHT_MODULE` may point to an existing install):

```sh
SPOTTR_EXERCISE_MEDIA_ONLY=1 node tests/browser.cjs
SPOTTR_EXERCISE_EDITOR_ONLY=1 node tests/browser.cjs
SPOTTR_EXERCISE_COPY_ONLY=1 node tests/browser.cjs
SPOTTR_EXERCISE_UI_ONLY=1 node tests/browser.cjs
node tests/photo-preparation-browser.cjs
node tests/video-preparation-browser.cjs
node tests/media-storage-browser.cjs
node --test tests/*.test.mjs
```

The focused test uses Windows desktop Chrome 158 at a 320×568 viewport, disables the origin and browser network after install, verifies an uncached fetch fails, then reloads through the worker. It uses the real Chrome file chooser with generated local geometry only. Representative receipt: JPEG 289,533 → 78,226 bytes at 1,600 px wide; silent VP8 WebM 181,958 → 37,589 bytes at 640 px wide. The test checks rejection, cancellation during a held decode, queued cancellation, one lane across codecs, five slots, Remove, Keep/Discard, URL cleanup on Save, transactional rollback with no orphan, identical retry keys, changed intent after an edit abort, stale duplicate and filtered return. The standalone codec test additionally verifies audio-track rejection and playback of compressed bytes.

Not covered by this checkpoint: exercise detail/Ready viewer, exact v15/v3 **combined** shell handover, OS-installed reopen, physical-device or cross-browser playback/picker, actual device quota exhaustion, screen reader qualification and publication. The v3→v4 storage test is separate from the focused shell test. No candidate published.

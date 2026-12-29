# S03c local media viewer — detail checkpoint

Approved insert map: `spottr-jasmine-delivery/s03c-design/NORA.md` (`934a3a5df64849019162a93121e94b971f6fbbda89f481096ad3b940e4e4b7ea`). Base: `543a412ac8f0876bf67b0c3d41e894ab12097782` on `app/exercise-setup-media`.

Exercise detail renders Setup frames between Notes & setup and Edit, from the saved exercise's ordered descriptors. The roster never reads media assets. Detail previews are optional: it reads one committed reference at a time, uses a separately prepared clip poster when present, and paints eligible photos into a bounded still. Missing or unreadable previews keep their named tile. Opening a tile does not play the preview; it reads that selected key again from the device. The scoped shell cache is v17. Storage schema, editor implementation, workout execution, and Ready are unchanged.

## Viewer interface for Ready

- Reuse the app's one `localMediaViewer()` controller. Call `open({items, index, readAsset, invoker, fallback})` on activation. `items` is the displayed, ordered descriptor list (`key`, `kind`, `type`, `bytes`); pass the frozen occurrence list in Ready, never a fresh exercise lookup. `readAsset(key)` returns the exact immutable record or no record (e.g. `key => store.readMediaAsset(key)`). `invoker` is the tile button and `fallback` is a focusable heading on the same screen. The caller owns thumbnails and can render them independently of the viewer.
- The controller owns the native modal, initial Close focus, Tab containment, kind/position announcement, retry of the same key, native inline playback and cleanup. Close, Escape and Back close the viewer without remounting the underlying screen. Only a route-local modal marker is put into history; Forward or reload do not replay a selection. No asset identity, blobs, or URLs are stored there.
- The existing app calls `interceptBack()` before route guards and `dispose()` before replacing the screen. Preserve those hooks. If a future Ready path tears down its DOM outside `frame`, dispose the viewer at that boundary as well. Do not couple viewer state to Start or workout timing. The viewer never checks the network, consults a newer exercise, writes storage or promises a specific codec across devices.
- Pending IndexedDB reads are not aborted; their results are ignored after selection change or teardown. Decoder sources are detached and object URLs revoked on change or teardown, with playback paused on hide. A paused clip never automatically resumes.

## Verification

Use desktop Chrome and Playwright (`PLAYWRIGHT_MODULE` can point to an existing install). Set `SPOTTR_EVIDENCE` to save 320×568 phone and 1366×900 wide PNGs.

```sh
SPOTTR_LOCAL_VIEWER_ONLY=1 node tests/browser.cjs
SPOTTR_EXERCISE_MEDIA_ONLY=1 node tests/browser.cjs
SPOTTR_EXERCISE_EDITOR_ONLY=1 node tests/browser.cjs
SPOTTR_EXERCISE_COPY_ONLY=1 node tests/browser.cjs
SPOTTR_EXERCISE_UI_ONLY=1 node tests/browser.cjs
SPOTTR_RECOVERY_ONLY=stale-no-forward node tests/browser.cjs
SPOTTR_SNAPSHOT_ONLY=1 node tests/browser.cjs
node --test tests/*.test.mjs
```

The viewer journey disables the origin and browser network after worker install, proves an uncached fetch fails, and reloads through the worker. It uses a generated geometric photo and a real silent prepared VP8 WebM; taps actual native Play and seek controls, checks hidden-state pause on a real video via a simulated visibility event, verifies focus and nonzero scroll restoration, and takes a browser Back while a real IndexedDB transaction holds the selected read. It distinguishes no roster asset reads from bounded detail previews and selected-only viewer reads. Missing retries do not substitute a different file; restoring the same fixture record makes Retry succeed. Corrupt bytes still produce the unavailable state. The editor regression now distinguishes freshly mounted detail poster URLs from draft URLs, and still requires every draft URL to be revoked.

Not covered here: Ready viewer integration, exact combined v15/v3 shell migration, installed OS/PWA navigation, physical mobile and cross-browser playback, or screen-reader qualification. No publication.

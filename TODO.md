# TODO

## High priority

- [x] Implement browser-native export.
  - [x] Render offline with WebCodecs and verify the exact output frame count.
  - [x] Render the trimmed, layered timeline at the project's output resolution, including still images, gaps, and mixed audio.
  - [x] Use Preview's position, scale, rotation, automation, and ordered filter settings, skipping bypassed filters.
  - [x] Add export progress, cancellation, and actionable errors.
  - [x] Combine video settings and export controls; add container selection, custom export frame rates, optional frame blending, and an average speed readout.
  - [x] Harden the offline export pipeline in this order:
    1. [x] Verify the fixed 30 fps grid end to end (10 seconds = exactly 300 frames), with active clips composited at their trimmed source times and no late-frame skipping.
    2. [x] Mix audio in independent sample-clock blocks with trims, offsets, gain, pan, and effects; encode and mux without real-time playback or audio devices.
    3. [x] Verify blur and distortion against Preview before changing the renderer.
    4. [x] Reuse decoded frames and filtered stills, and cache unchanged layers.
    5. [x] Move export work to an `OffscreenCanvas` worker where supported, retaining offline rendering for DOM-dependent filters.
- [ ] Save and reopen projects.
  - [ ] Persist tracks, clips, trims, transforms, keyframes, filters, and project settings.
  - [ ] Restore or relink source media after a reload; report missing files.
  - [ ] Add autosave and recovery for unsaved edits.
- [ ] Add undo and redo.
  - [ ] Cover timeline edits, transforms, filters, and keyframes; record each drag as a single edit.
- [ ] Support multiple video and audio tracks.
  - [x] Add, remove, and reorder tracks; use video track order for compositing.
  - [x] Add video track visibility, audio track mute, and track locking.
  - [ ] Add audio track solo.
- [ ] Keep a video's audio and picture in sync during timeline edits.
  - [ ] Link imported audio/video pairs for move, trim, split, duplicate, and delete; allow unlinking for independent edits.
  - [ ] Don't create an audio clip when the source has no audio stream.
- [ ] Show frame thumbnails in video clips.
- [ ] Show waveforms in audio clips.

## Medium priority

- [ ] Support multi-clip selection with Shift-click or a marquee, then move, duplicate, or delete the selection together.
- [ ] Add ripple delete and an explicit loop range so playback can repeat a section instead of the whole project.
- [ ] Add a project frame-rate setting for frame stepping and timecode, and let export default to that rate.
- [ ] Bring volume automation into the shared curve editor and make key selection and deletion consistent across transform, volume, and filter curves.

## Low priority

- [ ] Make Delete and Backspace remove a selected automation key before deleting the clip when the curve editor has focus.
- [ ] Use icons instead of "Loop".
- [ ] Combine `ScalarSetting` and `StaticRangeSetting` into an accessible control that keeps the numeric readout clear of the controls.

## Stretch
- [ ] Make keyboard shortcuts remappable and surface conflicts with browser or editor shortcuts.
- [ ] Add browser-level tests for clip gestures, keyboard focus, and preview-to-export parity.

## Cleanup

Keep these refactors behavior-preserving and reviewable: work in order, one concern per commit. Characterize existing behavior before moving code, and avoid combining cleanup with new editing or export features.

1. [x] Make `npm run check` a useful regression gate.
   - [x] In `src/test/unit/lib/utils.test.ts`, replace obsolete `src` fixture fields with `videoSrc` and/or `audioSrc` as required by `src/app.d.ts`; reuse typed fixture builders where the media shape repeats. Keep assertions about trims and offsets intact.
   - [x] In `src/test/setup.ts`, replace untyped `global.Image` and `global.URL` writes with typed `globalThis` or Vitest stubs. Keep the JSDOM media-load and object-URL mocks while checking which tests need them.
   - [x] In `src/lib/components/Panel/Inspector/AutomationGraph.svelte`, separate the clickable canvas overlay from the key buttons. Give the overlay proper control semantics and a keyboard equivalent for adding a key (reuse the playhead-key action where appropriate), rather than suppressing another accessibility warning. Preserve Ctrl-click insertion, drag, selection, and key deletion.

2. [x] Centralize clip writes and enforce locks at the mutation boundary.
   - [x] Start in `src/lib/timeline-edits.ts` and `src/lib/track-edits.ts`: resolve the current clip by ID, choose the correct store, and guard its current track before replacing it. Keep separate commands where side effects differ: split/duplicate change selection, delete clears it, and transfer validates both source and destination tracks and updates lane z-order.
   - [x] Migrate `moveClip` and `resizeClip` in `src/lib/components/Timeline/Clip.svelte` first. Keep pointer capture, snapping, and trim math local; replace in-place writes followed by array spreads with guarded updates, including per-clip image duration and the initial drag's z-order change.
   - [x] Route `updateVisual` in `src/lib/components/Preview.svelte`, `update` in `src/lib/components/Panel/Inspector/TransformAutomation.svelte`, `saveAudio` in `src/lib/components/Panel/InspectorPanel.svelte`, and `save` in `src/lib/components/Panel/NodePanel.svelte` through the same guard. Audit `addClip` and `removeMedia` in `src/lib/components/Panel/MediaPanel.svelte` for lock bypasses via import or source removal. Keep disabled controls and read-only Inspector messages as UI feedback, not as the only enforcement.
   - [x] Extend `src/test/unit/lib/timeline-edits.test.ts` and `src/test/unit/lib/timeline-tracks.test.ts` to check rejected edits leave clip data and selection unchanged. Keep browser coverage for drag, trim handles, locked clips, and transform automation.

3. [ ] Give clip timing and track output rules one source of truth.
   - [ ] Extract pure timing calculations from `getClipDuration` and `getClipEndPos` in `src/lib/utils.ts`, `getClipSourceTime` in `src/lib/playback.ts`, `clipProgress` in `src/lib/effects.ts`, and the inline duration math in `src/lib/components/Timeline/Clip.svelte`. Have `src/lib/clip-frame.ts` and `src/lib/export-audio.ts` consume those bounds where appropriate. Preserve half-open clip intervals, decimal trim boundaries, source offsets, and independent audio sample rounding. Keep invalid-timing diagnostics in `planExport`.
   - [ ] In `src/lib/timeline-tracks.ts`, use one enabled-track predicate in `src/lib/components/TimelineLayers.svelte`, `src/lib/components/Preview.svelte`, and `src/lib/export-plan.ts`. Preserve `clipsInPaintOrder` as the shared ordering rule. Compute project duration from the complete timeline, not the filtered render list; hidden and muted clips still occupy time, and locked tracks still render unless disabled.
   - [ ] Extend `src/test/unit/lib/playback.test.ts`, `src/test/unit/lib/export-plan.test.ts`, and `src/test/unit/lib/export-audio.test.ts` for exact trim boundaries, gaps, fractional output rates, and audio tails. Retain Firefox coverage for black output at the original duration when every track is disabled.

4. [ ] Extract track reordering from `src/lib/components/Timeline/Timeline.svelte` without changing the interaction.
   - [ ] Start with `trackOffset`, `slideTrack`, and the edge-scroll calculation in `scrollDuringDrag`. Unit-test slot thresholds, clamps, scroll offsets, and locked-track boundaries alongside `trackMoveRange` in `src/lib/timeline-tracks.ts` and the reorder commands in `src/lib/track-edits.ts`.
   - [ ] Group `startTrackDrag`, `moveTrackDrag`, `finishTrackDrag`, and row settling into one drag controller with explicit capture, cancel, and teardown. Keep ruler measurement, scrubbing, and clip lane rendering in `Timeline.svelte`. Move markup out only if the resulting component has a clear interface.
   - [ ] Keep rows in DOM order while dragging, commit once on drop, and preserve auto-scroll, continuous pointer tracking, keyboard focus, and reduced-motion behavior. Retain the multi-track crossing and reversal regression in `src/test/browser/firefox.mjs`.

5. [ ] Simplify the export worker/document boundary without merging distinct rendering paths.
   - [ ] Extract one pure monitor-sizing helper for the duplicated 480 × 270 fit in `renderExport` (`src/lib/export-job.ts`) and the worker message handler (`src/lib/export-worker.ts`). Preserve aspect ratio, no upscaling, and minimum one-pixel dimensions; test portrait, landscape, and small projects.
   - [ ] Move `WorkerRequest`, `WorkerResponse`, `ExportProgress`, and `ExportResult` into a shared type module if it removes the current cross-entry imports. Keep asset snapshotting, worker startup/failure handling, cancellation, and bitmap disposal in `src/lib/export-job.ts`; retain the actual capability probe in `src/lib/export-worker.ts`.
   - [ ] Keep the common offline loop, codec negotiation, and encoded-frame checks in `src/lib/export-renderer.ts`, SVG distortion in the document-backed path, and sample-clock mixing in `src/lib/export-audio.ts`. Re-run Firefox checks for cancellation, selected containers, blur/distortion parity, and exact packet counts and timestamps; do not introduce a real-time fallback.

6. [ ] Remove confirmed dead code and consolidate test setup.
   - [ ] Search callers before deleting candidates: `selectedNodeUUID` and `panelPos` in `src/lib/stores.ts` have no current source callers; `getCurrentClips` and `getLastTimelineClip` in `src/lib/utils.ts` are only used by their tests. Replace any useful behavior checks with tests of the active timing path before deleting test-only APIs. Verify that `@ffmpeg/ffmpeg`, `@ffmpeg/util`, and `video-to-audio` in `package.json` are not used by runtime imports or scripts before removing them and updating both lockfiles.
   - [ ] In `src/test/browser/fixtures.ts`, consolidate component teardown, object-URL revocation, and store resets around `scene`, and reuse export mounting and decoded media inspection across `renderTrackStates`, `renderFormat`, `decodeFrames`, and `measureExportCadence`. Keep expected colors, audio levels, and timestamps independent of production helpers.
   - [ ] In `src/test/browser/firefox.mjs`, share repeated pointer action sequences and comparison loops without collapsing case labels or losing screenshot diffs on failures. Keep the `preview` and `export` entry points in `package.json` working independently.

For each cleanup, run the focused unit tests, `npm run check`, and `git diff --check`. Run `npm run test:firefox` for changes to gestures, playback, compositing, audio, or export, and `npm run build` after module or dependency changes.

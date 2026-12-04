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
- [ ] Make keyboard shortcuts remappable and surface conflicts with browser or editor shortcuts.
- [ ] Add browser-level tests for clip gestures, keyboard focus, and preview-to-export parity.

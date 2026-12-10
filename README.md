Test linked-list timeline implementation for
[clippy](https://github.com/maxmmyron/clips)

### Live clip effects

Select a clip on the timeline and use the filters section in **Media Inspector**. Add filters to the ordered
**Source → Filters → Output** chain; filters can be reordered or bypassed. **Cue
clip** places the playhead at its start while the preview stays visible.

Click the spline grid to add a key, or drag a key to change its time and amount.
The horizontal axis covers the clip’s trimmed duration. The numeric controls
provide an alternative to dragging. Video and images support fades, blur, and
spatial distortion; audio supports fades and bit-depth reduction.

Effects are stored as ordered clip data. Preview and export use the same
transform, automation, and effect values.

### Transform automation

In **Media Inspector**, open a diamond beside Position, Scale, or Rotation to edit
that channel. Click the graph to place keys, or use **+ Playhead key** to key the
current value. Transform keys interpolate linearly; filter curves use splines.

With a transform graph open and **Key drags** enabled, moving, resizing, or
rotating the selected clip in Preview keys the channels touched by that gesture.
Close the graph or switch **Key drags** off to make adjustments without adding
keys or moving their timestamps.

### Timeline tracks

Use **+V** and **+A** in the timeline header to add video and audio tracks.
Click a track label to target it for **Add at playhead**. Drag clips between
compatible lanes or change **Clip track** in the Media Inspector. Stills belong
on video tracks, and a video's companion audio goes on the targeted audio track.

Drag the dotted grip at the left of a track header to reorder it, or focus the
handle and press ↑ / ↓. Hover or keyboard-focus the header to reveal Remove.
Higher video tracks appear in front in both Preview and export. Removing a lane
moves its clips to an adjacent unlocked track of the same kind without changing
their timing. The timeline keeps at least one track of each kind.

Use the **eye** on a video track to hide its visuals or the **speaker** on an
audio track to mute it. Preview updates immediately, and export uses the track
states at the start of the job. Hidden and muted clips still occupy timeline time.
The **lock** prevents edits, including adding or moving clips into the lane,
without affecting playback or export.

### Export

Open **Export** to set the output resolution, container, and frame rate, then
choose **Export video**. Resolution also sizes Preview. Choose MP4, WebM, or MKV
explicitly, or use **Auto** to pick a supported MP4 or WebM encoder. An explicit
format never silently switches to a different container.

Export defaults to 30 fps and accepts rates from 1 to 120 fps, including decimal
rates. It renders every timestamp on the selected grid. **Blend between source
frames** uses adjacent video frames at intermediate timestamps; turn it off to
hold source frames instead. Neither mode changes clip speed, trim timing, or
audio sync. **Avg. speed** reports timeline time rendered per wall-clock second:
`1.00×` is real time. Audio is mixed separately at 48 kHz without playing the
timeline or using an audio output device. No media is uploaded.

Exports run in an `OffscreenCanvas` worker when the browser supports the needed
APIs. Distortion uses Preview's DOM-backed SVG filters and stays on the main
thread. Both paths use the same offline WebCodecs pipeline. There is no
real-time recording fallback. Export requires a secure context
(HTTPS or localhost), WebCodecs encoding support, and WebCodecs-decodable source
media. The render can finish faster than playback, but complex timelines may
still take longer. Keep the Export panel open; you can cancel at any point.

### Firefox integration tests

With Firefox and Node.js 22+ installed, run `npm run test:firefox` for the full
browser suite, `npm run test:firefox:smoke` for the editor route, or
`npm run test:firefox:preview` and `npm run test:firefox:export` for the
individual fixture suites. Set `FIREFOX_BIN` if Firefox is not on your `PATH`.

The tests generate their own media locally. They compare preview screenshots to
reference pixels and decoded export frames to preview screenshots, with a larger
pixel tolerance for lossy video encoding. They also check stereo audio trims,
gain, pan, and fades; worker rendering and cancellation; and all 300 encoded
frame timestamps and decoded marker positions on a 10-second moving fixture.
On an image mismatch, look in `test-results/firefox/` for the actual image,
reference image, and diff.

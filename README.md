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

Effects are stored as ordered clip data, separate from the browser rendering
implementation. Export does not render these effects yet.

### Transform automation

In **Media Inspector**, open a diamond beside Position, Scale, or Rotation to edit
that channel. Click the graph to place keys, or use **+ Playhead key** to key the
current value. Transform keys interpolate linearly; filter curves use splines.

With a transform graph open and **Key drags** enabled, moving, resizing, or
rotating the selected clip in Preview keys the channels touched by that gesture.
Close the graph or switch **Key drags** off to make adjustments without adding
keys or moving their timestamps.

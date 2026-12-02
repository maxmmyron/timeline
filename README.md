Test linked-list timeline implementation for
[clippy](https://github.com/maxmmyron/clips)

### Live clip effects

Select a clip on the timeline and open **Node Editor**. Add filters to the ordered
**Source → Filters → Output** chain; filters can be reordered or bypassed. **Cue
clip** places the playhead at its start while the preview stays visible.

Click the spline grid to add a key, or drag a key to change its time and amount.
The horizontal axis covers the clip’s trimmed duration. The numeric controls
provide an alternative to dragging. Video and images support fades, blur, and
spatial distortion; audio supports fades and bit-depth reduction.

Effects are stored as ordered clip data, separate from the browser rendering
implementation. Export does not render these effects yet.

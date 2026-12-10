<script lang="ts">
  import {
    scaleFactor,
    videoClips,
    time,
    selected,
    scroll,
    audioClips,
    paused,
    pointerMode,
  } from "#lib/stores.ts";
  import { CLIP_TRIM_HANDLE_WIDTH, getClipTrimEdge } from "#lib/utils.ts";
    import { getClipDuration, getClipEndPos } from "#lib/clip-timing.ts";
  import { splitTimelineClip, toggleClipSelection, updateTimelineClip } from "#lib/timeline-edits.ts";
  import { moveClipToTrack } from "#lib/track-edits.ts";
  import { nextClipZ } from "#lib/timeline-tracks.ts";

  type ResizeMode = "left" | "right";

  let { clip, locked, siblings, getTimelineLeft, getDropTrack, onDropTrack }: {
    clip: App.Clip;
    locked: boolean;
    siblings: App.Clip[];
    getTimelineLeft: () => number;
    getDropTrack: (clip: App.Clip, x: number, y: number) => string | null;
    onDropTrack: (id: string | null) => void;
  } = $props();

  let selectedUUID = $derived($selected ? $selected[0] : null);

  let activePointer = $state<number | null>(null);
  let dragStartX = 0;
  let dragStartY = 0;
  let dragging = false;
  let movedHorizontally = false;
  let suppressClick = false;
  let resizeMode: ResizeMode | null = null;


  let clipEl = $state<HTMLButtonElement>()!;
  $effect.pre(() => {
    if (locked && activePointer !== null && clipEl?.hasPointerCapture(activePointer)) {
      suppressClick = true;
      clipEl.releasePointerCapture(activePointer);
    }
  });

  /**
   * Distance from left of clip to mouse. Used to calculate new offset and to
   * maintain position of mouse on clip.
   */
  let moveOffset = 0;

  /**
   * Initial values of clip when resizing, so resize calculates don't resize
   * based on recently updated start/end/offset values
   */
  let initial = { start: 0, end: 0, offset: 0, media: { duration: 0 }, x: 0 };

  let snapThreshold = $derived(Math.min(1, 8 / $scaleFactor));

  let clipLength = $derived(getClipDuration(clip));

  let transform = $derived(`translateX(${clip.offset * $scaleFactor - $scroll}px)`);
  let width = $derived(`${clipLength * $scaleFactor}px`);

  const moveClip = (e: PointerEvent) => {
    const offsetPos = e.clientX - getTimelineLeft() - moveOffset + $scroll;
    const offset = Math.max(0, offsetPos / $scaleFactor);
    const snapped = e.shiftKey ? offset : Math.max(0, snapOnMove(offset));
    return updateTimelineClip(clip, (current, clips) => ({
      ...current,
      offset: snapped,
      timelineZ: movedHorizontally ? current.timelineZ : nextClipZ(clips, current.trackId),
    }));
  };

  const resizeClip = (e: PointerEvent, edge: ResizeMode) => {
    const dt = (e.clientX - initial.x) / $scaleFactor;
    const { offset, start, end, media: { duration } } = initial;

    updateTimelineClip(clip, (current) => {
      // Stills change their own duration; audio and video trim the source.
      if (current.type === "image") {
        const minDuration = Math.min(duration, 1 / 60);
        if (edge === "left") {
          const right = offset + duration;
          const candidate = offset + dt;
          const snapped = !e.shiftKey && Math.abs(candidate - $time) < snapThreshold ? $time : candidate;
          const nextOffset = Math.min(right - minDuration, Math.max(0, snapped));
          return { ...current, offset: nextOffset, media: { ...current.media, duration: right - nextOffset } };
        }
        const candidate = Math.max(0, duration + dt);
        const snapped = !e.shiftKey && Math.abs(candidate - ($time - offset)) < snapThreshold ? $time - offset : candidate;
        return { ...current, media: { ...current.media, duration: Math.max(minDuration, snapped) } };
      }

      const minDuration = Math.min(1 / 60, getClipDuration(initial));
      if (edge === "left") {
        const nextStart = Math.min(Math.max(0, start - offset, start + dt), duration - end - minDuration);
        const nextOffset = offset + nextStart - start;
        const [snappedOffset, snappedStart] = e.shiftKey ? [nextOffset, nextStart] : snapOnResize(edge, nextOffset, nextStart);
        return { ...current, offset: snappedOffset, start: snappedStart };
      }
      const nextEnd = Math.min(Math.max(0, end - dt), duration - start - minDuration);
      const [snappedOffset, snappedEnd] = e.shiftKey ? [offset, nextEnd] : snapOnResize(edge, offset, nextEnd);
      return { ...current, offset: snappedOffset, end: snappedEnd };
    });
  };

  /**
   * Snaps this clip to the scrubber, or the nearest clip, if within threshold.
   * Returns a new offset if a snap position is found.
   *
   * @param offset - The offset of the clip.
   */
  const snapOnMove = (offset: number) => {
    const threshold = snapThreshold;
    const length = getClipDuration(clip);

    if (Math.abs(offset - $time) < threshold) return $time;
    if ($time >= length && Math.abs(offset + length - $time) < threshold)
      return $time - length;

    const clips = clip.media.type === "audio" ? $audioClips : $videoClips;

    const valid = clips
      .filter((c) => c.uuid !== clip.uuid)
      .map((c) => ({
        clip: c,
        /**
         * The distance from the front of this clip to the back of the moving clip
         *
         *   - - ----------+                 +-----------+
         * eager offset -> | |-- {front} --| | this clip |
         *   - - ----------+                 +-----------+
         */
        front: Math.abs(c.offset - (offset + length)),
        /**
         * The distance from the back of this clip to the front of the moving clip
         *
         * +-----------+                +---------- - -
         * | this clip | |-- {back} --| | <- eager offset
         * +-----------+                +---------- - -
         */
        back: Math.abs(offset - getClipEndPos(c)),
      }))
      .filter((c) => c.front < threshold || c.back < threshold);

    if (!valid.length) return offset;

    let nearest = valid.reduce((prev, curr) =>
      Math.min(prev.front, prev.back) <= Math.min(curr.front, curr.back) ? prev : curr
    );

    if (nearest.front < nearest.back)
      return nearest.clip.offset - length;
    else return getClipEndPos(nearest.clip);
  };

  const snapOnResize = (
    mode: ResizeMode,
    offset: number,
    edge: number
  ): [number, number] => {
    const { start, end, media: { duration } } = initial;
    const minDuration = Math.min(1 / 60, getClipDuration(initial));
    if (mode === "left" && Math.abs(offset - $time) < snapThreshold) {
      const nextStart = start + $time - initial.offset;
      if (nextStart >= 0 && nextStart <= duration - end - minDuration) return [$time, nextStart];
    }
    if (mode === "right" && Math.abs(getClipEndPos({ ...initial, offset, end: edge }) - $time) < snapThreshold) {
      const nextEnd = offset + duration - start - $time;
      if (nextEnd >= 0 && nextEnd <= duration - start - minDuration) return [offset, nextEnd];
    }
    return [offset, edge];
  };

  /**
   * Gets the number of clips that partially obstruct the given clip.
   */
  let coverCount = $derived.by(() => {
    const start = clip.offset;
    const end = getClipEndPos(clip);

    return siblings.filter((c) => {
      // break if z-index is lower
      if (c.timelineZ < clip.timelineZ) return false;

      const cStart = c.offset;
      const cEnd = getClipEndPos(c);

      // if clip is fully covered by another clip, don't count it
      if (cStart < start && cEnd > end) return true;

      return (cStart > start && cStart < end) || (cEnd > start && cEnd < end);
    }).length;
  });


  const setInitialValues = (x: number) => {
    initial = { start: clip.start, end: clip.end, offset: clip.offset, media: { duration: clip.media.duration }, x };
  };


</script>


<button
  data-timeline-clip
  class="timeline-clip absolute h-6 min-w-2 touch-none rounded-sm border"
  class:audio-clip={clip.type === "audio"}
  aria-pressed={selectedUUID === clip.uuid}
  title={clip.media.title}
  aria-label={locked ? `${clip.media.title} (track locked)` : undefined}
  class:cursor-text={!locked && $pointerMode === "slice"}
  class:rounded-bl-none={coverCount > 0}
  style:transform
  style:width
  style:--trim-handle-width="{CLIP_TRIM_HANDLE_WIDTH}px"
  style:z-index={clip.timelineZ}
  bind:this={clipEl}
  onpointerdown={(e) => {
    e.stopPropagation();
    if (!e.isPrimary || e.button !== 0 || activePointer !== null) return;
    suppressClick = false;
    if (locked || $pointerMode === "slice") return;
    const { left, right, top, bottom } = clipEl.getBoundingClientRect();
    // Native buttons can receive the press instead of their decorative handles.
    const edge = e.clientY >= top && e.clientY <= bottom ? getClipTrimEdge(e.clientX, left, right) : null;

    clipEl.setPointerCapture(e.pointerId);
    activePointer = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragging = false;
    movedHorizontally = false;
    if (edge) {
      suppressClick = true;
      $selected = [clip.uuid, clip.type];
      resizeMode = edge;
      setInitialValues(e.clientX);
      return;
    }
    moveOffset = e.clientX - left;
  }}
  onpointermove={(e) => {
    if (locked || e.pointerId !== activePointer) return;
    if (resizeMode) resizeClip(e, resizeMode);
    else {
      const horizontally = Math.abs(e.clientX - dragStartX) >= 3;
      if (!dragging && !horizontally && Math.abs(e.clientY - dragStartY) < 3) return;
      if (!dragging) {
        dragging = true;
        suppressClick = true;
        $selected = [clip.uuid, clip.type];
      }
      onDropTrack(getDropTrack(clip, e.clientX, e.clientY));
      if ((horizontally || movedHorizontally) && moveClip(e)) movedHorizontally = true;
    }
  }}
  onpointerup={(e) => {
    if (locked || e.pointerId !== activePointer || resizeMode || !dragging) return;
    const destination = getDropTrack(clip, e.clientX, e.clientY);
    onDropTrack(null);
    if (destination) moveClipToTrack(clip, destination);
  }}
  onlostpointercapture={(e) => {
    if (e.pointerId !== activePointer) return;
    onDropTrack(null);
    activePointer = null;
    resizeMode = null;
  }}
  ondblclick={(event) => {
    event.stopPropagation();
    if ($pointerMode !== "select") return;
    $selected = [clip.uuid, clip.type];
    $paused = true;
    $time = clip.offset;
  }}
  onclick={(event) => {
    event.stopPropagation();
    if (event.detail && suppressClick) return;
    if (!locked && $pointerMode === "slice") {
      const at = event.detail ? (event.clientX - getTimelineLeft() + $scroll) / $scaleFactor : $time;
      splitTimelineClip(clip, at);
    } else {
      $selected = toggleClipSelection($selected?.[0], clip);
    }
  }}
>
  <span aria-hidden="true" class="absolute left-0 top-0 h-full w-[min(var(--trim-handle-width),25%)] cursor-ew-resize bg-[var(--clip-edge)] hover:bg-[var(--clip-color)]" class:rounded-bl-none={coverCount > 0} class:hidden={locked}></span>
  <span class="pointer-events-none absolute inset-y-0 inset-x-[min(var(--trim-handle-width),25%)] flex items-center overflow-hidden">
    <span class="w-full select-none truncate px-0.5 text-[11px] font-medium">{clip.media.title}</span>
  </span>
  <span aria-hidden="true" class="absolute right-0 top-0 h-full w-[min(var(--trim-handle-width),25%)] cursor-ew-resize bg-[var(--clip-edge)] hover:bg-[var(--clip-color)]" class:hidden={locked}></span>
  {#if coverCount > 0}
    <div
      style:height="{coverCount * 0.5}rem"
      class="absolute left-0 top-full w-4 max-w-full bg-[var(--clip-edge)]"
    ></div>
  {/if}
</button>

<style>
  .timeline-clip {
    --clip-color: var(--video);
    --clip-edge: color-mix(in srgb, var(--clip-color) 34%, var(--surface));
    color: var(--ink);
    border-color: var(--clip-edge);
    background: color-mix(in srgb, var(--clip-color) 13%, var(--surface));
  }

  .audio-clip { --clip-color: var(--audio); }

  .timeline-clip[aria-pressed="true"] {
    border-color: var(--clip-color);
    background: color-mix(in srgb, var(--clip-color) 23%, var(--surface));
  }
</style>

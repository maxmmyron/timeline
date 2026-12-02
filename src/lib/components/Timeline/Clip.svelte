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
  } from "$lib/stores";
  import { CLIP_TRIM_HANDLE_WIDTH, getClipDuration, getClipEndPos, getClipTrimEdge } from "$lib/utils";
  import { onMount } from "svelte";

  onMount(() => {
    // on unmount, deselect the clip if it is selected.
    return () => {
      if ($selected && clip.uuid === $selected[0]) $selected = null;
    };
  });

  type ResizeMode = "left" | "right";

  export let clip: App.Clip;
  export let getTimelineLeft: () => number;

  $: selectedUUID = $selected ? $selected[0] : null;

  let activePointer: number | null = null;
  let dragStartX = 0;
  let dragging = false;
  let resizeMode: ResizeMode | null = null;


  let clipEl: HTMLButtonElement;

  /**
   * Distance from left of clip to mouse. Used to calculate new offset and to
   * maintain position of mouse on clip.
   */
  let moveOffset = 0;

  /**
   * Initial values of clip when resizing, so resize calculates don't resize
   * based on recently updated start/end/offset values
   */
  let initial = { start: 0, end: 0, offset: 0, duration: 0, x: 0 };

  $: snapThreshold = Math.min(1, 8 / $scaleFactor);

  $: clipLength = clip.media.duration - clip.start - clip.end;

  $: transform = `translateX(${clip.offset * $scaleFactor - $scroll}px)`;
  $: width = `${clipLength * $scaleFactor}px`;

  const moveClip = (e: PointerEvent) => {
    const offsetPos = e.clientX - getTimelineLeft() - moveOffset + $scroll;
    const offset = Math.max(0, offsetPos / $scaleFactor);

    // update offset of clip with new offset, snapping if possible
    clip.offset = e.shiftKey ? offset : Math.max(0, snapOnMove(offset));

    // reassign to trigger reactivity
    if (clip.media.type === "audio") $audioClips = [...$audioClips];
    else $videoClips = [...$videoClips];
  };

  const resizeClip = (e: PointerEvent) => {
    const dt = (e.clientX - initial.x) / $scaleFactor;

    let offset, start, end, duration;

    // if we're working with an image, there's a few special rules we need to
    // follow. in particular, images don't use the start and end properties;
    // rather, they solely use offset and duration. likewise, images don't have
    // defined durations, which means it can change!
    if (clip.media.type === "image") {
      const threshold = snapThreshold;
      const minDuration = Math.min(initial.duration, 1 / 60);

      // if we're resizing the left side of the clip, we need to change the
      // offset and duration of the clip
      if (resizeMode === "left") {
        const right = initial.offset + initial.duration;
        offset = initial.offset + dt;
        if (!e.shiftKey && Math.abs(offset - $time) < threshold) offset = $time;
        clip.offset = Math.min(right - minDuration, Math.max(0, offset));
        clip.media.duration = right - clip.offset;
      }
      // if we're resizing the right side of the clip, we need to change the
      // duration of the clip
      else if (resizeMode === "right") {
        duration = Math.max(0, initial.duration + dt);

        const dist = Math.abs(duration - ($time - initial.offset));
        if (!e.shiftKey && dist < threshold) {
          duration = $time - initial.offset;
        }
        clip.media.duration = Math.max(minDuration, duration);
      }
      $videoClips = [...$videoClips];
      return;
    }

    // we're otherwise working with an audio or video clip. these have defined
    // durations which are static, and their bounds are defined by start and end
    // properties.
    const minDuration = Math.min(1 / 60, initial.duration - initial.start - initial.end);
    let snap: [number, number];
    if (resizeMode === "left") {
      start = Math.min(
        Math.max(0, initial.start - initial.offset, initial.start + dt),
        initial.duration - initial.end - minDuration
      );

      offset = initial.offset + start - initial.start;

      if (e.shiftKey) snap = [offset, start];
      else snap = snapOnResize("left", offset, start);

      clip.offset = snap[0];
      clip.start = snap[1];
    } else if (resizeMode === "right") {
      end = Math.min(
        Math.max(0, initial.end - dt),
        initial.duration - initial.start - minDuration
      );

      if (e.shiftKey) snap = [initial.offset, end];
      else snap = snapOnResize("right", initial.offset, end);

      clip.offset = snap[0];
      clip.end = snap[1];
    }

    // reassign to trigger reactivity
    if (clip.media.type === "audio") $audioClips = [...$audioClips];
    else $videoClips = [...$videoClips];
  };

  /**
   * Snaps this clip to the scrubber, or the nearest clip, if within threshold.
   * Returns a new offset if a snap position is found.
   *
   * @param offset - The offset of the clip.
   */
  const snapOnMove = (offset: number) => {
    const threshold = snapThreshold;

    if (Math.abs(offset - $time) < threshold) return $time;
    if ($time >= getClipDuration(clip) && Math.abs(offset + getClipDuration(clip) - $time) < threshold)
      return $time - getClipDuration(clip);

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
        front: Math.abs(c.offset - (offset + getClipDuration(clip))),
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
      return nearest.clip.offset - getClipDuration(clip);
    else return getClipEndPos(nearest.clip);
  };

  const snapOnResize = (
    mode: ResizeMode,
    offset: number,
    edge: number
  ): [number, number] => {
    const { start, end, duration } = initial;
    const minDuration = Math.min(1 / 60, duration - start - end);
    if (mode === "left" && Math.abs(offset - $time) < snapThreshold) {
      const nextStart = start + $time - initial.offset;
      if (nextStart >= 0 && nextStart <= duration - end - minDuration) return [$time, nextStart];
    }
    if (mode === "right" && Math.abs(offset + duration - start - edge - $time) < snapThreshold) {
      const nextEnd = offset + duration - start - $time;
      if (nextEnd >= 0 && nextEnd <= duration - start - minDuration) return [offset, nextEnd];
    }
    return [offset, edge];
  };

  /**
   * Gets the number of clips that partially obstruct the given clip.
   */
  $: coverCount = (() => {
    let start = clip.offset;
    let end = clip.offset + clipLength;

    let arr = clip.media.type === "audio" ? $audioClips : $videoClips;
    return arr.filter((c) => {
      // break if z-index is lower
      if (c.timelineZ < clip.timelineZ) return false;

      const cStart = c.offset;
      const cEnd = c.offset + (c.media.duration - c.start - c.end);

      // if clip is fully covered by another clip, don't count it
      if (cStart < start && cEnd > end) return true;

      return (cStart > start && cStart < end) || (cEnd > start && cEnd < end);
    }).length;
  })();


  const setInitialValues = (x: number) => {
    initial.start = clip.start;
    initial.end = clip.end;
    initial.offset = clip.offset;
    initial.duration = clip.media.duration;
    initial.x = x;
  };

  const slice = (splitTime: number) => {
    let clips = clip.media.type === "audio" ? $audioClips : $videoClips;

    // if the time is outside the clip, do nothing
    // if (
    //   splitTime < clip.offset ||
    //   splitTime > clip.offset + clip.media.duration
    // )
    //   return;

    let splitOffset = splitTime - clip.offset;
    let clipDuration = clip.media.duration - clip.start - clip.end;

    let leftClip = structuredClone(clip);
    let rightClip = structuredClone(clip);

    leftClip.end = clip.end + (clipDuration - splitOffset);

    rightClip.offset = clip.offset + splitOffset;
    rightClip.start = clip.start + splitOffset;

    const oldUUID = clip.uuid;
    $selected = null;

    if (clip.type === "video" || clip.type === "image") {
      clips = [...clips, leftClip, rightClip] as (
        | App.VideoClip
        | App.ImageClip
      )[];
      clips = clips.filter((c) => c.uuid !== oldUUID);
      $videoClips = clips;
    } else {
      clips = [...clips, leftClip, rightClip] as App.AudioClip[];
      clips = clips.filter((c) => c.uuid !== oldUUID);
      $audioClips = clips;
    }
  };
</script>


<button
  class="timeline-clip absolute h-6 min-w-2 touch-none rounded-sm border"
  class:audio-clip={clip.type === "audio"}
  aria-pressed={selectedUUID === clip.uuid}
  title={clip.media.title}
  class:cursor-text={$pointerMode === "slice"}
  class:rounded-bl-none={coverCount > 0}
  style:transform
  style:width
  style:--trim-handle-width="{CLIP_TRIM_HANDLE_WIDTH}px"
  style:z-index={clip.timelineZ}
  bind:this={clipEl}
  on:pointerdown|stopPropagation={(e) => {
    if (!e.isPrimary || e.button !== 0 || activePointer !== null) return;
    const { left, right, top, bottom } = clipEl.getBoundingClientRect();
    // Native buttons can receive the press instead of their decorative handles.
    const edge = e.clientY >= top && e.clientY <= bottom ? getClipTrimEdge(e.clientX, left, right) : null;
    if (!edge && $pointerMode === "slice") {
      slice((e.clientX - getTimelineLeft() + $scroll) / $scaleFactor);
      $pointerMode = "select";
      return;
    }
    clipEl.setPointerCapture(e.pointerId);
    activePointer = e.pointerId;
    dragStartX = e.clientX;
    dragging = false;
    $selected = [clip.uuid, clip.media.type];
    if (edge) {
      resizeMode = edge;
      setInitialValues(e.clientX);
      return;
    }
    if (clip.media.type === "audio")
      clip.timelineZ =
        $audioClips.reduce((acc, clip) => Math.max(acc, clip.timelineZ), 0) + 1;
    else
      clip.timelineZ =
        $videoClips.reduce((acc, clip) => Math.max(acc, clip.timelineZ), 0) + 1;
    moveOffset = e.clientX - left;
  }}
  on:pointermove={(e) => {
    if (e.pointerId !== activePointer) return;
    if (resizeMode) resizeClip(e);
    else if (dragging || Math.abs(e.clientX - dragStartX) >= 3) {
      dragging = true;
      moveClip(e);
    }
  }}
  on:lostpointercapture={(e) => {
    if (e.pointerId !== activePointer) return;
    activePointer = null;
    resizeMode = null;
  }}
  on:dblclick|stopPropagation={() => {
    $paused = true;
    $time = clip.offset;
  }}
  on:click|stopPropagation={() => {
    $selected = [clip.uuid, clip.media.type];
  }}
  on:keydown|stopPropagation={(e) => {
    if (e.key === "Delete" && selectedUUID === clip.uuid) {
      if (clip.media.type === "audio")
        $audioClips = $audioClips.filter((c) => c.uuid !== clip.uuid);
      else $videoClips = $videoClips.filter((c) => c.uuid !== clip.uuid);
    }
  }}
  on:click
>
  <span aria-hidden="true" class="absolute left-0 top-0 h-full w-[min(var(--trim-handle-width),25%)] cursor-ew-resize bg-[var(--clip-edge)] hover:bg-[var(--clip-color)]" class:rounded-bl-none={coverCount > 0}></span>
  <span class="pointer-events-none absolute inset-y-0 inset-x-[min(var(--trim-handle-width),25%)] flex items-center overflow-hidden">
    <span class="w-full select-none truncate px-0.5 text-[11px] font-medium">{clip.media.title}</span>
  </span>
  <span aria-hidden="true" class="absolute right-0 top-0 h-full w-[min(var(--trim-handle-width),25%)] cursor-ew-resize bg-[var(--clip-edge)] hover:bg-[var(--clip-color)]"></span>
  {#if coverCount > 0}
    <div
      style:height="{coverCount * 0.5}rem"
      class="absolute left-0 top-full w-4 max-w-full bg-[var(--clip-edge)]"
    />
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

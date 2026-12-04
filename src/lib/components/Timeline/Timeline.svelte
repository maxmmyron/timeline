<script lang="ts">
  import Clip from "./Clip.svelte";
  import Runtime from "../Runtime.svelte";
  import Icon from "../Icon.svelte";
  import { audioClips, paused, scaleFactor, scroll, time, timelineTracks, timelineWidth, trackTargets, videoClips } from "$lib/stores";
  import { getRulerInterval, getTimelineEnd } from "$lib/utils";
  import { addTrack, moveTrack, removeTrack, reorderTrack, targetTrack, toggleTrack } from "$lib/track-edits";
  import { trackKind, trackLabel, trackMoveRange, trackRemovalDestination, type TrackKind } from "$lib/timeline-tracks";
  import { afterUpdate, onDestroy, tick } from "svelte";


  let viewport: HTMLDivElement;
  let tracksViewport: HTMLDivElement;
  let scrollbar: HTMLDivElement;
  let scrubPointer: number | null = null;
  let dropTrack: string | null = null;
  type TrackDrag = { id: string; pointer: number; from: number; first: number; last: number; height: number; y: number; clientY: number; scrollTop: number; startOffset: number };
  let trackDrag: TrackDrag | null = null;
  let dragTo: number | null = null;
  let dragOffset = 0;
  let dragFrame = 0;
  const settlingRows = new Set<Animation>();
  const getTimelineLeft = () => viewport.getBoundingClientRect().left;

  function groupClips(clips: App.Clip[]) {
    const byTrack = new Map<string, App.Clip[]>();
    for (const clip of clips) {
      const lane = byTrack.get(clip.trackId);
      if (lane) lane.push(clip);
      else byTrack.set(clip.trackId, [clip]);
    }
    return byTrack;
  }


  $: clips = [...$videoClips, ...$audioClips];
  $: lanes = groupClips(clips);
  $: projectEnd = getTimelineEnd(clips);
  $: contentWidth = Math.ceil(Math.max(30 * $scaleFactor, Math.max(projectEnd, $time) * $scaleFactor + $timelineWidth));
  $: scrollLimit = Math.max(0, contentWidth - $timelineWidth);
  $: if ($scroll > scrollLimit) $scroll = scrollLimit;
  afterUpdate(() => {
    if (scrollbar && Math.abs(scrollbar.scrollLeft - $scroll) >= 1) scrollbar.scrollLeft = $scroll;
  });

  $: interval = getRulerInterval($scaleFactor);
  $: tickWidth = interval * $scaleFactor;
  $: firstTick = Math.floor($scroll / tickWidth);
  $: ticks = Array.from({ length: Math.ceil($timelineWidth / tickWidth) + 2 }, (_, i) => firstTick + i);

  async function addLane(kind: TrackKind) {
    const track = addTrack(kind);
    await tick();
    tracksViewport?.querySelector<HTMLElement>(`[data-track-row="${track.id}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function trackOffset(index: number, drag: TrackDrag | null, to: number | null, offset: number) {
    if (!drag || to === null) return 0;
    const { from, height } = drag;
    if (index === from) return offset;
    if (from < index && index <= to) return -height;
    if (to <= index && index < from) return height;
    return 0;
  }

  function measureRows() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return [];
    const scrollTop = tracksViewport.scrollTop;
    return Array.from(tracksViewport.querySelectorAll<HTMLElement>(".track-row-content"),
      (row) => [row, row.getBoundingClientRect().top + scrollTop] as const);
  }

  function settleRows(before: ReturnType<typeof measureRows>) {
    if (!tracksViewport || trackDrag || !before.length) return;
    const scrollTop = tracksViewport.scrollTop;
    const shifts = before.map(([row, top]) => [row, top - row.getBoundingClientRect().top - scrollTop] as const);
    for (const [row, offset] of shifts) {
      if (Math.abs(offset) < 0.5) continue;
      const motion = row.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], {
        duration: 140, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)",
      });
      settlingRows.add(motion);
      motion.onfinish = () => settlingRows.delete(motion);
    }
  }

  function stopSettling() {
    for (const motion of settlingRows) motion.cancel();
    settlingRows.clear();
  }

  function startTrackDrag(event: PointerEvent, id: string) {
    if (!event.isPrimary || event.button !== 0 || trackDrag || scrubPointer !== null) return;
    const from = $timelineTracks.findIndex((track) => track.id === id);
    const row = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-track-row]");
    const { first, last } = trackMoveRange($timelineTracks, from);
    if (!row || first === last) return;
    trackDrag = {
      id, pointer: event.pointerId, from, first, last, height: row.offsetHeight,
      y: event.clientY, clientY: event.clientY, scrollTop: tracksViewport.scrollTop,
      startOffset: row.firstElementChild!.getBoundingClientRect().top - row.getBoundingClientRect().top,
    };
    tracksViewport.setPointerCapture(event.pointerId);
  }

  function slideTrack() {
    if (!trackDrag) return;
    const { from, first, last, height, y, clientY, scrollTop, startOffset } = trackDrag;
    const shift = startOffset + clientY - y + tracksViewport.scrollTop - scrollTop;
    const clamped = Math.min((last - from) * height, Math.max((first - from) * height, shift));
    dragTo = from + Math.round(clamped / height);
    dragOffset = clamped;
  }

  function scrollDuringDrag() {
    if (!trackDrag) return;
    const top = viewport.getBoundingClientRect().bottom;
    const bottom = tracksViewport.getBoundingClientRect().bottom;
    const edge = Math.max(1, Math.min(24, (bottom - top) / 3));
    const { clientY } = trackDrag;
    const penetration = clientY < top + edge ? (clientY - top - edge) / edge
      : clientY > bottom - edge ? (clientY - bottom + edge) / edge : 0;
    if (penetration) tracksViewport.scrollTop += 12 * Math.max(-1, Math.min(1, penetration));
    slideTrack();
    dragFrame = requestAnimationFrame(scrollDuringDrag);
  }

  function moveTrackDrag(event: PointerEvent) {
    if (!trackDrag || event.pointerId !== trackDrag.pointer) return;
    trackDrag.clientY = event.clientY;
    if (dragTo === null) {
      if (Math.abs(event.clientY - trackDrag.y) < 3) return;
      stopSettling();
    }
    slideTrack();
    if (!dragFrame) dragFrame = requestAnimationFrame(scrollDuringDrag);
  }

  async function finishTrackDrag(event: PointerEvent, commit: boolean) {
    if (!trackDrag || event.pointerId !== trackDrag.pointer) return;
    const { id } = trackDrag;
    const before = dragTo === null ? [] : measureRows();
    if (commit && dragTo !== null) {
      trackDrag.clientY = event.clientY;
      slideTrack();
      moveTrack(id, dragTo);
    }
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    trackDrag = null;
    dragTo = null;
    dragOffset = 0;
    await tick();
    settleRows(before);
  }

  onDestroy(() => {
    if (dragFrame) cancelAnimationFrame(dragFrame);
    stopSettling();
  });

  async function reorderFromGrip(event: KeyboardEvent, id: string) {
    if (trackDrag || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const grip = event.currentTarget as HTMLButtonElement;
    const before = measureRows();
    stopSettling();
    reorderTrack(id, event.key === "ArrowUp" ? -1 : 1);
    await tick();
    settleRows(before);
    grip.focus({ preventScroll: true });
    grip.closest("[data-track-row]")?.scrollIntoView({ block: "nearest" });
  }

  function getDropTrack(clip: App.Clip, clientX: number, clientY: number) {
    const lane = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-track-lane]");
    const id = lane?.dataset.trackLane;
    return id && id !== clip.trackId && $timelineTracks.some((track) => track.id === id && track.kind === trackKind(clip.type) && !track.locked) ? id : null;
  }

  function seek(clientX: number) {
    const x = Math.min(Math.max(0, clientX - getTimelineLeft()), $timelineWidth) + $scroll;
    $time = x / $scaleFactor;
  }

  function startScrub(event: PointerEvent) {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.hasAttribute("data-scrub") || !event.isPrimary || event.button !== 0 || scrubPointer !== null) return;
    scrubPointer = event.pointerId;
    target.setPointerCapture(event.pointerId);
    $paused = true;
    seek(event.clientX);
  }

  function moveScrub(event: PointerEvent) {
    if (event.pointerId === scrubPointer) seek(event.clientX);
  }

  function finishScrub(event: PointerEvent) {
    if (event.pointerId === scrubPointer) scrubPointer = null;
  }

  function pan(event: WheelEvent) {
    const delta = event.deltaX || event.deltaY;
    if (event.ctrlKey || event.metaKey || !delta) return;
    if (!event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX) && tracksViewport.scrollHeight > tracksViewport.clientHeight) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? $timelineWidth : 1;
    const next = Math.min(scrollLimit, Math.max(0, $scroll + delta * unit));
    if (next === $scroll) return;
    event.preventDefault();
    $scroll = next;
  }
</script>

<div class="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--inset)]"
  style:--tick-width="{tickWidth}px"
  style:--tick-origin="{-($scroll % tickWidth)}px"
  style:--playhead-x="{$time * $scaleFactor - $scroll}px"
>
  <div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:thin]" role="region" aria-label="Timeline tracks"
    bind:this={tracksViewport}
    class:reordering={dragTo !== null}
    on:wheel|nonpassive={pan}
    on:pointerdown={startScrub}
    on:pointermove={(event) => { moveScrub(event); moveTrackDrag(event); }}
    on:pointerup={(event) => finishTrackDrag(event, true)}
    on:lostpointercapture={(event) => { finishScrub(event); finishTrackDrag(event, false); }}
  >
    <div class="flex min-h-full flex-col">
      <div class="sticky top-0 z-20 flex h-7 shrink-0 bg-[var(--raised)]">
        <div class="track-header flex items-center justify-between gap-1 border-b border-[var(--line)] px-1.5">
          <span class="editor-label sr-only sm:not-sr-only">Tracks</span>
          <div class="ml-auto flex gap-1">
            <button type="button" class="track-button text-[var(--video)]" aria-label="Add video track" title="Add video track" on:click={() => addLane("video")}>+V</button>
            <button type="button" class="track-button text-[var(--audio)]" aria-label="Add audio track" title="Add audio track" on:click={() => addLane("audio")}>+A</button>
          </div>
        </div>
        <div data-scrub class="time-lane ruler touch-none cursor-crosshair border-b border-[var(--line)]" bind:this={viewport} bind:clientWidth={$timelineWidth}>
          {#each ticks as tick (tick)}
            <div class="pointer-events-none absolute top-0 h-full select-none border-l border-[var(--line)] pl-1.5 pt-2 text-[11px] text-[var(--muted)]"
              style:left="{tick * tickWidth - $scroll}px" style:width="{tickWidth}px">
              <Runtime time={tick * interval} />
              {#each [1, 2, 3, 4] as minor}
                <span class="absolute left-0 top-0 h-1.5 border-l border-[var(--line)]" style:left="{minor * 20}%"></span>
              {/each}
            </div>
          {/each}
        </div>
      </div>

      <!-- Keep keyed rows stationary in the DOM until drop. Retarget only the translations during the gesture. -->
      {#each $timelineTracks as track, index (track.id)}
        {@const label = trackLabel(track)}
        {@const isTarget = $trackTargets[track.kind] === track.id}
        {@const hasNeighbor = $timelineTracks[index - 1]?.kind === track.kind || $timelineTracks[index + 1]?.kind === track.kind}
        {@const range = trackMoveRange($timelineTracks, index)}
        {@const siblings = lanes.get(track.id) ?? []}
        {@const canRemove = !track.locked && (siblings.length ? !!trackRemovalDestination($timelineTracks, index) : hasNeighbor)}
        {@const outputAction = track.kind === "video" ? (track.enabled ? `Hide ${label}` : `Show ${label}`) : (track.enabled ? `Mute ${label}` : `Unmute ${label}`)}
        {@const dragging = dragTo !== null && trackDrag?.id === track.id}
        {@const offset = trackOffset(index, trackDrag, dragTo, dragOffset)}
        <div data-track-row={track.id} class="relative h-8 shrink-0 scroll-mt-7" class:dragging>
          <div class="track-row-content flex h-full" style:transform={offset ? `translateY(${offset}px)` : "none"}>
            <div class="track-header flex items-center gap-0.5 border-b border-[var(--line)] px-1.5" class:targeted={isTarget} style:--track-color={track.kind === "video" ? "var(--video)" : "var(--audio)"}>
              <button type="button" class="track-button grip touch-none" aria-label={`Reorder ${label}`} title={`Drag to reorder ${label}, or use the arrow keys`} disabled={range.first === range.last} on:pointerdown={(event) => startTrackDrag(event, track.id)} on:keydown={(event) => reorderFromGrip(event, track.id)}>
                <span class="grip-dots" aria-hidden="true"></span>
              </button>
              <button type="button" class="track-target min-w-0 flex-1 truncate text-left" aria-label={`Target ${label}`} aria-pressed={isTarget} title={`Target ${label} for new clips`} on:click={() => targetTrack(track.id)}>{label}</button>
              <button type="button" class="track-button track-switch" class:engaged={!track.enabled} aria-label={track.kind === "video" ? `Visibility ${label}` : `Mute ${label}`} aria-pressed={track.kind === "video" ? track.enabled : !track.enabled} title={outputAction} on:click={() => toggleTrack(track.id, "enabled")}>
                <span aria-hidden="true"><Icon name={track.kind === "video" ? (track.enabled ? "Eye" : "EyeOff") : (track.enabled ? "Speaker" : "SpeakerOff")} color="currentColor" /></span>
              </button>
              <button type="button" class="track-button track-switch" class:engaged={track.locked} aria-label={`Lock ${label}`} aria-pressed={track.locked} title={track.locked ? `Unlock ${label}` : `Lock ${label}`} on:click={() => toggleTrack(track.id, "locked")}>
                <span aria-hidden="true"><Icon name={track.locked ? "Lock" : "Unlock"} color="currentColor" /></span>
              </button>
              {#if canRemove}
                <button type="button" class="track-button track-remove" aria-label={`Remove ${label}`} title={`Remove ${label} and move its clips to the adjacent ${track.kind} track`} on:click={() => removeTrack(track.id)}>×</button>
              {/if}
            </div>
            <div data-scrub data-track-lane={track.id} class="time-lane time-grid border-b border-[var(--line)]" class:drop-target={dropTrack === track.id}>
              <div data-scrub class="absolute inset-0 isolate" class:opacity-50={!track.enabled}>
                {#each siblings as clip (clip.uuid)}
                  <Clip {clip} {siblings} locked={track.locked} {getTimelineLeft} {getDropTrack} onDropTrack={(id) => (dropTrack = id)} />
                {/each}
              </div>
            </div>
          </div>
        </div>
      {/each}
      <div class="flex min-h-0 flex-1">
        <div class="track-header"></div>
        <div data-scrub class="time-lane time-grid">
          {#if !clips.length}
            <p class="pointer-events-none truncate px-2 py-1.5 text-[11px] text-[var(--muted)]">Add media at the playhead to start editing.</p>
          {/if}
        </div>
      </div>
    </div>
  </div>
  <!-- svelte-ignore a11y-no-noninteractive-tabindex -->
  <div class="flex h-3 shrink-0 border-t border-[var(--line)]">
    <div class="track-header"></div>
    <div class="overflow-x-scroll overflow-y-hidden [scrollbar-width:thin]" style:width="{$timelineWidth}px"
      role="region" aria-label="Timeline horizontal scroll" tabindex="0" bind:this={scrollbar}
      on:scroll={() => {
        if (Math.abs(scrollbar.scrollLeft - $scroll) >= 1) $scroll = scrollbar.scrollLeft;
      }}
    >
      <div class="h-px" style:width="{contentWidth}px"></div>
    </div>
  </div>
</div>

<style>
  .track-header {
    width: 7.75rem;
    flex-shrink: 0;
    border-right: 1px solid var(--line);
    background: var(--raised);
  }
  @media (min-width: 640px) {
    .track-header { width: 8.5rem; }
  }
  .track-header.targeted { box-shadow: inset 2px 0 var(--track-color); }
  .track-target { color: var(--track-color); }
  .track-target[aria-pressed="true"] { font-weight: 700; }
  .track-button {
    display: grid;
    place-items: center;
    height: 1.25rem;
    min-width: 1.25rem;
    padding-inline: 0.125rem;
    border: 1px solid transparent;
    border-radius: 2px;
  }
  .track-button:not(:disabled):hover { border-color: var(--line-strong); background: var(--inset); }
  .track-button:disabled { opacity: 0.28; }
  .track-switch { color: var(--muted); }
  .track-switch.engaged { color: var(--accent); background: var(--accent-soft); }
  .track-switch > span { display: grid; place-items: center; }
  .track-switch :global(svg) { width: 15px; height: 15px; }
  .grip:not(:disabled) { cursor: grab; }
  .grip-dots {
    width: 8px;
    height: 12px;
    color: var(--muted);
    background-image: radial-gradient(circle, currentColor 1px, transparent 1.35px);
    background-size: 4px 4px;
    pointer-events: none;
  }
  .grip:not(:disabled):is(:hover, :focus-visible) .grip-dots { color: var(--ink); }
  .reordering [data-track-row]:not(.dragging) .track-row-content { transition: transform 130ms cubic-bezier(0.2, 0.75, 0.25, 1); }
  .dragging { z-index: 2; }
  .dragging .track-row-content { background: var(--raised); box-shadow: 0 0 0 1px var(--line-strong); }
  .dragging .grip { cursor: grabbing; }
  .dragging .grip-dots { color: var(--accent); }
  .track-remove { opacity: 0; pointer-events: none; transition: opacity 100ms ease-out; }
  .track-header:hover .track-remove, .track-header:has(:focus-visible) .track-remove { opacity: 1; pointer-events: auto; }
  .track-button.track-remove:hover { color: var(--danger); }
  @media (prefers-reduced-motion: reduce) {
    .reordering [data-track-row]:not(.dragging) .track-row-content, .track-remove { transition: none; }
  }
  .time-lane { position: relative; isolation: isolate; min-width: 0; flex: 1; overflow: hidden; }
  .time-lane::after, .ruler::before {
    content: "";
    position: absolute;
    pointer-events: none;
    z-index: 1;
    left: var(--playhead-x);
    background: var(--accent);
  }
  .time-lane::after { inset-block: 0; width: 1px; }
  .ruler::before { top: 0; width: 7px; height: 6px; margin-left: -3px; }
  .time-grid {
    background-image: linear-gradient(to right, var(--line) 1px, transparent 1px);
    background-size: var(--tick-width) 100%;
    background-position-x: var(--tick-origin);
  }
  .time-grid.drop-target { box-shadow: inset 0 0 0 1px var(--accent); background-color: var(--accent-soft); }
</style>

<script lang="ts">
  import Clip from "./Clip.svelte";
  import Runtime from "../Runtime.svelte";
  import { audioClips, paused, scaleFactor, scroll, selected, time, timelineWidth, videoClips } from "$lib/stores";
  import { getRulerInterval, getTimelineEnd } from "$lib/utils";
  import { afterUpdate } from "svelte";

  let viewport: HTMLDivElement;
  let scrollbar: HTMLDivElement;
  let scrubPointer: number | null = null;
  const getTimelineLeft = () => viewport.getBoundingClientRect().left;

  $: projectEnd = getTimelineEnd([...$videoClips, ...$audioClips]);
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


  function seek(clientX: number) {
    const x = Math.min(Math.max(0, clientX - getTimelineLeft()), $timelineWidth) + $scroll;
    $time = x / $scaleFactor;

  }

  function startScrub(event: PointerEvent) {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.hasAttribute("data-scrub") || !event.isPrimary || event.button !== 0 || scrubPointer !== null) return;
    scrubPointer = event.pointerId;
    target.setPointerCapture(event.pointerId);
    $selected = null;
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
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? $timelineWidth : 1;
    const next = Math.min(scrollLimit, Math.max(0, $scroll + delta * unit));
    if (next === $scroll) return;
    event.preventDefault();
    $scroll = next;
  }
</script>

<div class="relative flex min-h-0 flex-1 overflow-hidden bg-[var(--inset)]">
  <aside class="z-20 w-14 shrink-0 border-r border-[var(--line)] bg-[var(--raised)] sm:w-28">
    <div class="editor-label flex h-7 items-center border-b border-[var(--line)] px-2">Track</div>
    <div class="flex h-8 items-center gap-2 border-b border-[var(--line)] px-2">
      <span class="font-semibold text-[var(--video)]" title="Video track 1">V1</span><span class="hidden sm:inline">Video</span>
    </div>
    <div class="flex h-8 items-center gap-2 border-b border-[var(--line)] px-2">
      <span class="font-semibold text-[var(--audio)]" title="Audio track 1">A1</span><span class="hidden sm:inline">Audio</span>
    </div>
  </aside>

  <div class="flex min-w-0 flex-1 flex-col">
    <!-- svelte-ignore a11y-no-static-element-interactions -->
    <div
      class="time-grid relative isolate flex min-h-0 flex-1 flex-col overflow-hidden"
      style:background-size="{tickWidth}px 100%"
      style:background-position-x="{-($scroll % tickWidth)}px"
      bind:this={viewport}
      bind:clientWidth={$timelineWidth}
      on:wheel|nonpassive={pan}
      on:pointerdown={startScrub}
      on:pointermove={moveScrub}
      on:lostpointercapture={finishScrub}
    >
      <div data-scrub class="relative h-7 shrink-0 touch-none cursor-crosshair border-b border-[var(--line)] bg-[var(--raised)]">
        {#each ticks as tick (tick)}
          <div
            class="pointer-events-none absolute top-0 h-full select-none border-l border-[var(--line)] pl-1.5 pt-2 text-[11px] text-[var(--muted)]"
            style:left="{tick * tickWidth - $scroll}px"
            style:width="{tickWidth}px"
          >
            <Runtime time={tick * interval} />
            {#each [1, 2, 3, 4] as minor}
              <span class="absolute left-0 top-0 h-1.5 border-l border-[var(--line)]" style:left="{minor * 20}%"></span>
            {/each}
          </div>
        {/each}
      </div>

      <div data-scrub class="relative isolate flex h-8 shrink-0 touch-none items-center border-b border-[var(--line)]">
        {#each $videoClips as clip (clip.uuid)}
          <Clip {clip} {getTimelineLeft} />
        {/each}
      </div>
      <div data-scrub class="relative isolate flex h-8 shrink-0 touch-none items-center border-b border-[var(--line)]">
        {#each $audioClips as clip (clip.uuid)}
          <Clip {clip} {getTimelineLeft} />
        {/each}
      </div>
      {#if !$videoClips.length && !$audioClips.length}
        <p class="pointer-events-none truncate px-2 py-1.5 text-[11px] text-[var(--muted)]">Add media at the playhead to start editing.</p>
      {/if}
      <div
        class="pointer-events-none absolute inset-y-0 left-0 z-10 w-px bg-[var(--accent)] before:absolute before:-left-[3px] before:h-1.5 before:w-[7px] before:bg-[var(--accent)]"
        style:transform="translateX({$time * $scaleFactor - $scroll}px)"
      ></div>
    </div>
    <!-- svelte-ignore a11y-no-noninteractive-tabindex -->
    <div
      class="h-3 shrink-0 overflow-x-scroll overflow-y-hidden border-t border-[var(--line)] [scrollbar-width:thin]"
      role="region"
      aria-label="Timeline horizontal scroll"
      tabindex="0"
      bind:this={scrollbar}
      on:scroll={() => {
        if (Math.abs(scrollbar.scrollLeft - $scroll) >= 1) $scroll = scrollbar.scrollLeft;
      }}
    >
      <div class="h-px" style:width="{contentWidth}px"></div>
    </div>
  </div>
</div>

<style>
  .time-grid {
    background-image: linear-gradient(to right, var(--line) 1px, transparent 1px);
  }
</style>

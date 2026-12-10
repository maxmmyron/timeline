<script lang="ts">
  import { aCtx, paused, safeRes } from "#lib/stores.ts";
  import { onMount, type Snippet } from "svelte";
  import { on } from "svelte/events";
  import "../app.pcss";

  const { children }: { children: Snippet } = $props();
  let light = $state(false);
  let workspace = $state<HTMLElement>();
  let timelineHeight = $state<number>();

  function resizeTimeline(event: KeyboardEvent) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing || event.defaultPrevented) return;
    const direction = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
    if (!direction) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, dialog[open]"))) return;

    const timeline = workspace?.querySelector<HTMLElement>("[data-timeline-pane]");
    if (!timeline) return;
    adjustTimelineHeight(timeline, direction * 32, event);
  }

  function resizeTimelineWithWheel(event: WheelEvent) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    const target = event.target;
    const timeline = target instanceof Element ? target.closest<HTMLElement>("[data-timeline-pane]") : null;
    if (!timeline || !workspace?.contains(timeline)) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 96 : 1;
    const delta = event.deltaY * unit;
    if (delta) adjustTimelineHeight(timeline, -Math.max(-96, Math.min(96, delta)), event);
  }

  function adjustTimelineHeight(timeline: HTMLElement, delta: number, event: KeyboardEvent | WheelEvent) {
    event.preventDefault();
    event.stopPropagation();
    // Step from the rendered height so reversing direction works immediately at a layout limit.
    timelineHeight = timeline.getBoundingClientRect().height + delta;
  }

  onMount(() => {
    light = document.documentElement.dataset.theme === "light";
    $aCtx = new AudioContext();
    return on(window, "wheel", resizeTimelineWithWheel, { capture: true, passive: false });
  });

  function toggleTheme() {
    light = !light;
    const theme = light ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("timeline-theme", theme);
    } catch {
      // The current page still follows the selected theme when storage is unavailable.
    }
  }
</script>

<svelte:head>
  <title>Timeline · Editing workspace</title>
</svelte:head>

<svelte:window onkeydowncapture={resizeTimeline} />

<div class="flex min-h-dvh flex-col lg:h-dvh">
  <header class="editor-bar flex items-center justify-between gap-3 px-2 sm:px-3">
    <div class="flex min-w-0 items-center gap-2">
      <span class="bg-[var(--accent)] px-1.5 font-bold text-[var(--workspace)]" class:light-mark={light} aria-hidden="true">&gt;_</span>
      <h1 class="font-bold tracking-widest">TIMELINE</h1>
      <span class="hidden border-l border-[var(--line)] pl-2 text-[var(--muted)] sm:inline">Editing workspace</span>
    </div>
    <div class="flex shrink-0 items-center gap-3">
      <span class="hidden text-[var(--muted)] sm:inline">OUT <span class="text-[var(--ink)]">{$safeRes[0]}×{$safeRes[1]}</span></span>
      <button type="button" class="editor-control px-2 py-0.5" aria-label="Light theme" aria-pressed={light} onclick={toggleTheme}>
        {light ? "Light" : "Dark"}
      </button>
    </div>
  </header>

  <main class="workspace grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(12rem,1fr)_minmax(0,3fr)_minmax(17rem,1.3fr)]" bind:this={workspace} style:--timeline-height={timelineHeight === undefined ? null : `${timelineHeight}px`}>
    {#if $aCtx}
      {@render children()}
    {:else}
      <p class="editor-label col-span-full row-span-full grid place-items-center">Starting workspace…</p>
    {/if}
  </main>

  <footer class="flex min-h-7 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-[var(--line)] bg-[var(--raised)] px-2 py-1 text-[11px] text-[var(--muted)] sm:px-3">
    <span class="flex items-center gap-2" class:running={!$paused}>
      <span class="h-1.5 w-1.5 bg-current" aria-hidden="true"></span>
      {$paused ? "PAUSED" : "PLAYING"}
    </span>
    <div class="flex flex-wrap gap-x-3">
      <span><kbd>Space</kbd> Play / pause</span>
      <span><kbd>← / →</kbd> Frame</span>
      <span><kbd>Alt + ↑ / ↓</kbd> or <kbd>Alt + scroll</kbd> Timeline height</span>
      <span class="hidden sm:inline"><kbd>Home / End</kbd> Jump</span>
    </div>
  </footer>
</div>

<style>
  .workspace {
    grid-template-rows: 11rem minmax(17rem, 48vh) 18rem clamp(10rem, var(--timeline-height, 14rem), 40rem);
  }

  @media (min-width: 1024px) {
    .workspace {
      --timeline-min: min(11rem, 48dvh);
      --timeline-max: max(var(--timeline-min), calc(100% - 9rem));
      grid-template-rows: minmax(0, 1fr) clamp(var(--timeline-min), var(--timeline-height, clamp(11rem, 30dvh, 20rem)), var(--timeline-max));
    }
  }

  .light-mark { color: var(--surface); }
  .running { color: var(--accent); }
  kbd { color: var(--ink); }
</style>

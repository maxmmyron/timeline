<script lang="ts">
  import { aCtx, paused, safeRes } from "$lib/stores";
  import { onMount } from "svelte";
  import "../app.pcss";

  let light = false;

  onMount(() => {
    light = document.documentElement.dataset.theme === "light";
    $aCtx = new AudioContext();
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

<div class="flex min-h-dvh flex-col lg:h-dvh">
  <header class="editor-bar flex items-center justify-between gap-3 px-2 sm:px-3">
    <div class="flex min-w-0 items-center gap-2">
      <span class="bg-[var(--accent)] px-1.5 font-bold text-[var(--workspace)]" class:light-mark={light} aria-hidden="true">&gt;_</span>
      <h1 class="font-bold tracking-widest">TIMELINE</h1>
      <span class="hidden border-l border-[var(--line)] pl-2 text-[var(--muted)] sm:inline">Editing workspace</span>
    </div>
    <div class="flex shrink-0 items-center gap-3">
      <span class="hidden text-[var(--muted)] sm:inline">OUT <span class="text-[var(--ink)]">{$safeRes[0]}×{$safeRes[1]}</span></span>
      <button type="button" class="editor-control px-2 py-0.5" aria-label="Light theme" aria-pressed={light} on:click={toggleTheme}>
        {light ? "Light" : "Dark"}
      </button>
    </div>
  </header>

  <main class="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[11rem,minmax(17rem,48vh),11rem,14rem] lg:grid-cols-[minmax(12rem,1fr)_minmax(0,3fr)_minmax(14rem,1.1fr)] lg:grid-rows-[minmax(0,1fr)_clamp(11rem,30dvh,20rem)]">
    {#if $aCtx}
      <slot />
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
      <span class="hidden sm:inline"><kbd>Home / End</kbd> Jump</span>
    </div>
  </footer>
</div>

<style>
  .light-mark { color: var(--surface); }
  .running { color: var(--accent); }
  kbd { color: var(--ink); }
</style>

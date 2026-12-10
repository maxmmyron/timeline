<script lang="ts">
  import AutomationCurve from "./AutomationCurve.svelte";
  import { paused, time } from "#lib/stores.ts";
  import { createEffect, effectKinds, effectLabels, effectProgress, sampleCurve, type ClipEffect, type EffectKind } from "#lib/effects.ts";
  import { updateScrubberAndScroll } from "#lib/utils.ts";
  import { onDestroy } from "svelte";
  import { clipProgress, getClipSourceTime } from "#lib/clip-timing.ts";
  import { claimAutomationKey, releaseAutomationKey } from "#lib/editor-shortcuts.ts";
  import { updateTimelineClip } from "#lib/timeline-edits.ts";

  let { current }: { current: App.Clip } = $props();

  let selectedId = $state<string | null>(null);
  let nextKind = $state<EffectKind>("fade-in");
  let effects = $derived(current.effects ?? []);
  let active = $derived(effects.find((effect) => effect.id === selectedId));
  let progress = $derived(clipProgress(current, $time));

  function selectEffect(id: string | null) {
    selectedId = id;
    if (id) claimAutomationKey(keyPlayhead);
    else releaseAutomationKey(keyPlayhead);
  }

  function keyPlayhead() {
    if (!active || getClipSourceTime(current, $time) === null) return;
    $paused = true;
    const x = effectProgress(active, clipProgress(current, $time));
    const point = { x, y: sampleCurve(active.points, x) };
    const points = [...active.points.filter((key) => Math.abs(key.x - x) > 1e-6), point].sort((a, b) => a.x - b.x);
    edit(active.id, { points });
  }

  onDestroy(() => releaseAutomationKey(keyPlayhead));

  function save(change: (effects: readonly ClipEffect[]) => ClipEffect[] | undefined) {
    return updateTimelineClip(current, (clip) => {
      const effects = change(clip.effects ?? []);
      if (effects) return { ...clip, effects };
    });
  }

  function edit(id: string, patch: Partial<ClipEffect>) {
    save((effects) => effects.map((effect) => effect.id === id ? { ...effect, ...patch } : effect));
  }

  function move(id: string, direction: -1 | 1) {
    save((effects) => {
      const from = effects.findIndex((effect) => effect.id === id);
      const to = from + direction;
      if (from < 0 || !effects[to]) return;
      const reordered = [...effects];
      [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
      return reordered;
    });
  }
</script>

<section class="flex min-h-0 flex-col border-t border-[var(--line)]" aria-label="Clip effects">
  <div class="editor-bar flex flex-wrap items-center gap-2 px-2 py-1">
    <h2 class="editor-label min-w-0 flex-1 truncate" title={current.media.title}>{current.type} FX · {current.media.title}</h2>
    <button class="editor-control shrink-0 px-2 py-0.5" type="button" onclick={() => {
      $paused = true;
      updateScrubberAndScroll(current.offset);
    }}>Cue clip</button>
    <form class="flex shrink-0 gap-1" onsubmit={(event) => {
      event.preventDefault();
      const effect = createEffect(nextKind);
      if (save((effects) => [...effects, effect])) selectEffect(effect.id);
    }}>
      <select class="editor-control px-1 py-0.5" aria-label="Filter to add" bind:value={nextKind}>
        {#each effectKinds(current.type) as kind}
          <option value={kind}>{effectLabels[kind]}</option>
        {/each}
      </select>
      <button class="editor-control px-2 py-0.5" type="submit">+ Filter</button>
    </form>
  </div>

  <div class="p-2">
    <div class="flex flex-wrap items-center gap-1" aria-label="Source to output filter chain">
      <span class="editor-label">Source</span>
      {#each effects as effect, i (effect.id)}
        <span class="text-[var(--muted)]" aria-hidden="true">→</span>
        <button class="editor-control px-1.5 py-0.5" class:bypassed={!effect.enabled} type="button" aria-pressed={selectedId === effect.id} onclick={() => selectEffect(effect.id)}>{i + 1} {effectLabels[effect.kind]}</button>
      {/each}
      <span class="text-[var(--muted)]" aria-hidden="true">→</span>
      <span class="editor-label">Output</span>
    </div>

    {#if active}
      {@const index = effects.indexOf(active)}
      <div class="mt-2 border border-[var(--line)] p-2">
        <div class="mb-2 flex flex-wrap items-center gap-1">
          <h3 class="mr-auto">{effectLabels[active.kind]}</h3>
          <button class="editor-control px-1.5" type="button" disabled={index === 0} aria-label="Move filter earlier" onclick={() => move(active.id, -1)}>←</button>
          <button class="editor-control px-1.5" type="button" disabled={index === effects.length - 1} aria-label="Move filter later" onclick={() => move(active.id, 1)}>→</button>
          <button class="editor-control px-1.5" type="button" aria-pressed={!active.enabled} onclick={() => edit(active.id, { enabled: !active.enabled })}>Bypass</button>
          <button class="editor-control px-1.5" type="button" onclick={() => {
            const next = effects[index + 1]?.id ?? effects[index - 1]?.id ?? null;
            if (save((effects) => effects.filter(({ id }) => id !== active.id))) selectEffect(next);
          }}>Remove filter</button>
        </div>
        {#key active.id}
          <AutomationCurve points={active.points} progress={effectProgress(active, progress)} onchange={(points) => edit(active.id, { points })} />
        {/key}
      </div>
    {:else}
      <p class="mt-2 text-[var(--muted)]">Add or select a filter to edit its automation. Click the curve grid to add keys, then drag them to shape the effect.</p>
    {/if}
  </div>
</section>

<style>
  .bypassed { text-decoration: line-through; }
  button:disabled { opacity: 0.45; }
</style>

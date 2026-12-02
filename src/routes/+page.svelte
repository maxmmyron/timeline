<script lang="ts">
  import { onMount } from "svelte";
  import { videoClips, playerScale, safeRes, selected, paused, audioClips, aCtx } from "$lib/stores";
  import TimelineRibbon from "$lib/components/TimelineRibbon/TimelineRibbon.svelte";
  import Timeline from "$lib/components/Timeline/Timeline.svelte";
  import InspectorPanel from "$lib/components/Panel/InspectorPanel.svelte";
  import { frame } from "$lib/utils";
  import MediaPanel from "$lib/components/Panel/MediaPanel.svelte";
  import TimelineMedia from "$lib/components/TimelineMedia.svelte";
  import PreferencesPanel from "$lib/components/Panel/PreferencesPanel.svelte";
  import VolumeMeter from "$lib/components/VolumeMeter.svelte";
  import Panel from "$lib/components/Panel/Panel.svelte";
  import ExportPanel from "$lib/components/Panel/ExportPanel.svelte";
  import NodePanel from "$lib/components/Panel/NodePanel.svelte";

  $: if ($aCtx) {
    void ($paused ? $aCtx.suspend() : $aCtx.resume()).catch(() => {});
  }

  let containerHeight = 0;
  let containerWidth = 0;

  $: if (containerWidth > 0 && containerHeight > 0 && $safeRes[0] > 0 && $safeRes[1] > 0) {
    $playerScale = Math.min(containerWidth / $safeRes[0], containerHeight / $safeRes[1]) / 1.5;
  }

  onMount(() => requestAnimationFrame(frame));

  let currentPanel: string;
  $: nodeClip = $selected
    ? ($selected[1] === "audio" ? $audioClips : $videoClips).find((clip) => clip.uuid === $selected?.[0])
    : undefined;
</script>

<Panel index="01" panels={["Media Browser"]}>
  <MediaPanel />
</Panel>

<Panel
  index="02"
  panels={["Preview", "Node Editor", "Export", "Preferences"]}
  bind:currentPanel
>
  {#if currentPanel === "Preview" || currentPanel === "Node Editor"}
    <div class="preview-workspace grid h-full" class:editing-effects={currentPanel === "Node Editor"}>
      <div
        class="monitor-grid relative flex h-full w-full items-center justify-center overflow-hidden"
        bind:clientHeight={containerHeight}
        bind:clientWidth={containerWidth}
      >
        <div
          class="program-frame relative shrink-0 overflow-hidden bg-black ring-1 ring-[var(--line-strong)]"
          style:width="{$safeRes[0] * $playerScale}px"
          style:height="{$safeRes[1] * $playerScale}px"
        >
          {#if !$videoClips.length}
            <div class="pointer-events-none absolute inset-0 grid place-content-center gap-1 text-center text-zinc-400">
              <span class="tracking-widest">[ NO VIDEO ]</span>
              <span class="text-[11px]">Add a visual clip to the timeline</span>
            </div>
          {/if}
          {#each $videoClips as clip (clip.uuid)}
            {#if clip.outputNode}
              <TimelineMedia {clip} />
            {/if}
          {/each}
          {#each $audioClips as clip (clip.uuid)}
            {#if clip.outputNode}
              <TimelineMedia {clip} />
            {/if}
          {/each}
        </div>
        <span class="editor-label pointer-events-none absolute bottom-2 right-2 bg-[var(--inset)] px-1.5">Program</span>
      </div>
      <div class="effects-drawer grid min-h-0 min-w-0 overflow-hidden">
        {#if currentPanel === "Node Editor"}
          {#if nodeClip}
            {#key nodeClip.uuid}
              <NodePanel current={nodeClip} />
            {/key}
          {:else}
            <div class="grid place-items-center border-t border-[var(--line)]">
              <p class="editor-empty">Select a timeline clip to add filters.</p>
            </div>
          {/if}
        {/if}
      </div>
    </div>
  {:else if currentPanel === "Export"}
    <ExportPanel />
  {:else if currentPanel === "Preferences"}
    <PreferencesPanel />
  {/if}
</Panel>

<Panel index="03" panels={["Media Inspector"]}>
  {#if $selected}
    {#key $selected[0]}
      <InspectorPanel uuid={$selected[0]} type={$selected[1]} />
    {/key}
  {:else}
    <div class="w-full h-full flex items-center justify-center">
      <p class="editor-empty">Select a clip to inspect its settings.</p>
    </div>
  {/if}
</Panel>

<div class="col-span-full grid min-h-0 grid-cols-[minmax(0,1fr)_3.5rem]">
  <div class="editor-frame flex flex-col overflow-hidden">
    <TimelineRibbon />
    <Timeline />
  </div>

  <VolumeMeter />
</div>

<style>
  .preview-workspace {
    --panel-motion: 250ms cubic-bezier(0.2, 0, 0.2, 1);
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 2fr) minmax(0, 0fr);
    transition: grid-template-rows var(--panel-motion);
  }

  .editing-effects {
    grid-template-rows: minmax(0, 2fr) minmax(0, 3fr);
  }

  .program-frame {
    scale: 1;
    transition: scale var(--panel-motion);
  }

  .editing-effects .program-frame { scale: 0.94; }

  .effects-drawer {
    opacity: 0;
    transition: opacity var(--panel-motion);
  }

  .editing-effects .effects-drawer { opacity: 1; }

  @media (min-width: 1440px) {
    .preview-workspace {
      grid-template-columns: minmax(0, 1fr) minmax(0, 0fr);
      grid-template-rows: minmax(0, 1fr);
      transition-property: grid-template-columns;
    }

    .editing-effects {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .preview-workspace, .program-frame, .effects-drawer { transition: none; }
  }
</style>

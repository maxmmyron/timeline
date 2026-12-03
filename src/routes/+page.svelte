<script lang="ts">
  import { onMount } from "svelte";
  import { videoClips, selected, paused, audioClips, aCtx } from "$lib/stores";
  import TimelineRibbon from "$lib/components/TimelineRibbon/TimelineRibbon.svelte";
  import Timeline from "$lib/components/Timeline/Timeline.svelte";
  import InspectorPanel from "$lib/components/Panel/InspectorPanel.svelte";
  import { frame } from "$lib/utils";
  import { deleteSelectedClip } from "$lib/timeline-edits";
  import MediaPanel from "$lib/components/Panel/MediaPanel.svelte";
  import Preview from "$lib/components/Preview.svelte";
  import PreferencesPanel from "$lib/components/Panel/PreferencesPanel.svelte";
  import VolumeMeter from "$lib/components/VolumeMeter.svelte";
  import Panel from "$lib/components/Panel/Panel.svelte";
  import ExportPanel from "$lib/components/Panel/ExportPanel.svelte";

  $: if ($aCtx) {
    void ($paused ? $aCtx.suspend() : $aCtx.resume()).catch(() => {});
  }

  onMount(() => requestAnimationFrame(frame));

  let currentPanel: string;
  $: inspectedClip = $selected
    ? ($selected[1] === "audio" ? $audioClips : $videoClips).find((clip) => clip.uuid === $selected?.[0])
    : undefined;
</script>

<svelte:window on:keydown={deleteSelectedClip} on:keydown|capture={(event) => {
  if (event.key === "Escape" && !event.isComposing && !(event.target instanceof Element && event.target.closest("dialog[open]"))) $selected = null;
}} />

<Panel index="01" panels={["Media Browser"]}>
  <MediaPanel />
</Panel>

<Panel index="02" panels={["Preview", "Export", "Preferences"]} bind:currentPanel>
  {#if currentPanel === "Preview"}
    <Preview />
  {:else if currentPanel === "Export"}
    <ExportPanel />
  {:else if currentPanel === "Preferences"}
    <PreferencesPanel />
  {/if}
</Panel>

<Panel index="03" panels={["Media Inspector"]}>
  {#if inspectedClip}
    {#key inspectedClip.uuid}
      <InspectorPanel clip={inspectedClip} />
    {/key}
  {:else}
    <div class="w-full h-full flex items-center justify-center">
      <p class="editor-empty">Select a clip to inspect its settings.</p>
    </div>
  {/if}
</Panel>

<div data-timeline-pane class="col-span-full grid min-h-0 grid-cols-[minmax(0,1fr)_3.5rem]">
  <div class="editor-frame flex flex-col overflow-hidden">
    <TimelineRibbon />
    <Timeline />
  </div>
  <VolumeMeter />
</div>

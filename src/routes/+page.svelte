<script lang="ts">
  import { onMount } from "svelte";
  import { videoClips, selected, paused, audioClips, aCtx } from "#lib/stores.ts";
  import TimelineRibbon from "#lib/components/TimelineRibbon/TimelineRibbon.svelte";
  import Timeline from "#lib/components/Timeline/Timeline.svelte";
  import InspectorPanel from "#lib/components/Panel/InspectorPanel.svelte";
  import { frame } from "#lib/utils.ts";
  import { deleteSelectedClip } from "#lib/timeline-edits.ts";
  import MediaPanel from "#lib/components/Panel/MediaPanel.svelte";
  import Preview from "#lib/components/Preview.svelte";

  import VolumeMeter from "#lib/components/VolumeMeter.svelte";
  import Panel from "#lib/components/Panel/Panel.svelte";
  import ExportPanel from "#lib/components/Panel/ExportPanel.svelte";

  $effect(() => {
    if ($aCtx) void ($paused ? $aCtx.suspend() : $aCtx.resume()).catch(() => {});
  });

  onMount(() => requestAnimationFrame(frame));

  let currentPanel = $state("Preview");
  const inspectedClip = $derived.by(() => {
    if (!$selected) return;
    const [uuid, type] = $selected;
    return (type === "audio" ? $audioClips : $videoClips).find((clip) => clip.uuid === uuid);
  });
</script>

<svelte:window onkeydown={deleteSelectedClip} onkeydowncapture={(event) => {
  if (event.key === "Escape" && !event.isComposing && !(event.target instanceof Element && event.target.closest("dialog[open]"))) $selected = null;
}} />

<Panel panels={["Media Browser"]}>
  <MediaPanel />
</Panel>

<Panel panels={["Preview", "Export"]} bind:currentPanel>
  {#if currentPanel === "Preview"}
    <Preview />
  {:else if currentPanel === "Export"}
    <ExportPanel />

  {/if}
</Panel>

<Panel panels={["Media Inspector"]}>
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

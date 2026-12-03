<script lang="ts">
  import { audioClips, paused, time } from "$lib/stores";
  import { getClipDuration, lerpAutomation } from "$lib/utils";
  import { onDestroy } from "svelte";
  import { claimAutomationKey, releaseAutomationKey } from "$lib/editor-shortcuts";
  import { getClipSourceTime } from "$lib/playback";
  import { keyAutomationAt } from "$lib/transform-automation";
  import IconButton from "../IconButton.svelte";
  import ScalarSetting from "./Inspector/ScalarSetting.svelte";
  import AutomationGraph from "./Inspector/AutomationGraph.svelte";
  import StaticRangeSetting from "./Inspector/StaticRangeSetting.svelte";
  import TransformAutomation from "./Inspector/TransformAutomation.svelte";
  import NodePanel from "./NodePanel.svelte";

  export let clip: App.Clip;

  const id = clip.uuid;
  let volume = clip.type === "audio" ? clip.volume : null;
  let pan = clip.type === "audio" ? clip.pan : 0;
  let volumeOpen = false;

  $: if (volume) saveAudio(volume, pan);
  $: if (volumeOpen) claimAutomationKey(keyVolume);
  else releaseAutomationKey(keyVolume);

  onDestroy(() => releaseAutomationKey(keyVolume));

  function keyVolume() {
    if (!volume || getClipSourceTime(clip, $time) === null) return;
    $paused = true;
    volume = keyAutomationAt(volume, $time - clip.offset, lerpAutomation(volume, clip.offset, $time));
  }

  function saveAudio(value: App.AudioClip["volume"], balance: number) {
    audioClips.update((clips) => clips.map((item) => item.uuid === id ? { ...item, volume: value, pan: balance } : item));
  }
</script>

<div class="h-full overflow-auto">
  <div class="space-y-2 p-2">
    <h2 class="truncate" title={clip.media.title}>{clip.media.title}</h2>
    <section class="border-y border-[var(--line)] py-1.5">
      <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
        <dt class="text-[var(--muted)]">Length</dt>
        <dd>{Number(getClipDuration(clip).toFixed(3))} s</dd>
        {#if clip.type !== "audio"}
          <dt class="text-[var(--muted)]">Dimensions</dt>
          <dd>{clip.media.dimensions[0]} × {clip.media.dimensions[1]} px</dd>
        {/if}
        <dt class="text-[var(--muted)]">Clip ID</dt>
        <dd class="truncate" title={clip.uuid}>{clip.uuid}</dd>
      </dl>
    </section>

    {#if clip.type !== "audio"}
      <TransformAutomation {clip} />
    {:else if volume}
      <section class="space-y-2">
        <h3>Audio</h3>
        <div class="flex items-center gap-2">
          <h4 class="w-16 text-[var(--muted)]">Volume</h4>
          <ScalarSetting supportsAutomation bind:scalar={volume.staticVal} props={{ min: 0, max: 1, step: 0.01 }} defaultVal={1} bind:automation={volume} bind:isAutomationVisible={volumeOpen} />
        </div>
        <div class="flex items-center gap-2">
          <h4 class="w-16 text-[var(--muted)]">Pan</h4>
          <StaticRangeSetting bind:scalar={pan} props={{ min: -1, max: 1, step: 0.01 }} />
        </div>
      </section>
      {#if volumeOpen}
        <section class="border-t border-[var(--line)] pt-2">
          <div class="flex items-center justify-between gap-2">
            <h3>Automation: Volume</h3>
            <IconButton name="Close" alt="Close volume automation" on:click={() => (volumeOpen = false)} />
          </div>
          <AutomationGraph bind:automation={volume} />
        </section>
      {/if}
    {/if}
  </div>
  <NodePanel current={clip} />
</div>

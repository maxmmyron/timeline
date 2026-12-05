<script lang="ts">
  import { paused, time, timelineTracks } from "$lib/stores";
  import { lerpAutomation } from "$lib/utils";
  import { onDestroy } from "svelte";
  import { claimAutomationKey, releaseAutomationKey } from "$lib/editor-shortcuts";
  import { getClipDuration, getClipSourceTime } from "$lib/clip-timing";
  import { keyAutomationAt } from "$lib/transform-automation";
  import IconButton from "../IconButton.svelte";
  import ScalarSetting from "./Inspector/ScalarSetting.svelte";
  import AutomationGraph from "./Inspector/AutomationGraph.svelte";
  import StaticRangeSetting from "./Inspector/StaticRangeSetting.svelte";
  import TransformAutomation from "./Inspector/TransformAutomation.svelte";
  import NodePanel from "./NodePanel.svelte";
  import { isTrackLocked, trackKind, trackLabel } from "$lib/timeline-tracks";
  import { moveClipToTrack } from "$lib/track-edits";
  import { updateTimelineClip } from "$lib/timeline-edits";

  export let clip: App.Clip;

  // The controls mutate their bound automation, so keep the draft separate from the store.
  let volume = clip.type === "audio" ? structuredClone(clip.volume) : null;
  let pan = clip.type === "audio" ? clip.pan : 0;
  let volumeOpen = false;

  $: locked = isTrackLocked($timelineTracks, clip.trackId);
  $: if (locked) resetAudioDraft();
  $: if (volume && !locked) saveAudio(volume, pan);
  $: if (volumeOpen && !locked) claimAutomationKey(keyVolume);
  else releaseAutomationKey(keyVolume);

  onDestroy(() => releaseAutomationKey(keyVolume));

  function keyVolume() {
    if (locked || !volume || getClipSourceTime(clip, $time) === null) return;
    $paused = true;
    volume = keyAutomationAt(volume, $time - clip.offset, lerpAutomation(volume, clip.offset, $time));
  }

  function resetAudioDraft() {
    volumeOpen = false;
    if (clip.type === "audio") {
      volume = structuredClone(clip.volume);
      pan = clip.pan;
    }
  }

  function saveAudio(value: App.AudioClip["volume"], balance: number) {
    if (clip.type === "audio") updateTimelineClip(clip, (current) => ({ ...current, volume: structuredClone(value), pan: balance }));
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
        <dt class="text-[var(--muted)]">Track</dt>
        <dd>
          <select class="editor-control max-w-full px-1.5" aria-label="Clip track" disabled={locked} value={clip.trackId} on:change={(event) => moveClipToTrack(clip, event.currentTarget.value)}>
            {#each $timelineTracks.filter((target) => target.kind === trackKind(clip.type)) as track (track.id)}
              <option value={track.id} disabled={track.locked && track.id !== clip.trackId}>{trackLabel(track)}{track.locked ? " · locked" : ""}</option>
            {/each}
          </select>
        </dd>
        <dt class="text-[var(--muted)]">Clip ID</dt>
        <dd class="truncate" title={clip.uuid}>{clip.uuid}</dd>
      </dl>
    </section>

    {#if locked}
      <p class="text-[var(--muted)]" role="status">Track locked. Unlock it on the timeline to edit this clip.</p>
    {:else if clip.type !== "audio"}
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
          <AutomationGraph bind:automation={volume} addPlayheadKey={keyVolume} />
        </section>
      {/if}
    {/if}
  </div>
  {#if !locked}<NodePanel current={clip} />{/if}
</div>

<script lang="ts">
  import { paused, selected, time, timelineTracks } from "#lib/stores.ts";
  import { lerpAutomation } from "#lib/utils.ts";
  import { onDestroy } from "svelte";
  import { claimAutomationKey, releaseAutomationKey } from "#lib/editor-shortcuts.ts";
  import { getClipDuration, getClipSourceTime } from "#lib/clip-timing.ts";
  import { keyAutomationAt } from "#lib/transform-automation.ts";
  import IconButton from "../IconButton.svelte";
  import ScalarSetting from "./Inspector/ScalarSetting.svelte";
  import AutomationCurve from "./AutomationCurve.svelte";
  import { unit, type EffectPoint } from "#lib/effects.ts";

  import TransformAutomation from "./Inspector/TransformAutomation.svelte";
  import NodePanel from "./NodePanel.svelte";
  import { isTrackLocked, trackKind, trackLabel } from "#lib/timeline-tracks.ts";
  import { moveClipToTrack } from "#lib/track-edits.ts";
  import { updateTimelineClip } from "#lib/timeline-edits.ts";

  type Volume = App.AudioClip["volume"];
  let { clip }: { clip: App.Clip } = $props();

  let audio = $derived(clip.type === "audio" ? clip : null);
  let volume = $derived(audio?.volume);
  let volumeOpen = $state(false);
  let locked = $derived(isTrackLocked($timelineTracks, clip.trackId));
  let volumeProgress = $derived(volume ? unit(($time - clip.offset - volume.offset) / Math.max(0.001, volume.duration)) : 0);
  let editEpoch = 0;

  // Invalidate queued edits even if the track is unlocked again before the UI flushes.
  const stopWatchingLocks = timelineTracks.subscribe((tracks) => {
    if (!isTrackLocked(tracks, clip.trackId)) return;
    editEpoch++;
    setVolumeOpen(false);
  });
  onDestroy(() => {
    editEpoch++;
    stopWatchingLocks();
    releaseAutomationKey(keyVolume);
  });

  function editAudio(change: (current: Readonly<App.AudioClip>) => App.AudioClip | undefined) {
    if (!audio || locked) return;
    const { uuid, trackId } = audio;
    const epoch = editEpoch;
    const selection = $selected;
    // A lock in the same task must win over the gesture. updateTimelineClip also checks the live track.
    queueMicrotask(() => {
      if (epoch !== editEpoch || audio?.uuid !== uuid || $selected !== selection) return;
      updateTimelineClip({ uuid, type: "audio" }, (current) => {
        if (current.trackId === trackId) return change(current);
      });
    });
  }

  function editVolume(change: (current: Readonly<App.AudioClip>) => Volume | undefined, graphOnly = false) {
    if (graphOnly && !volumeOpen) return;
    editAudio((current) => {
      const next = change(current);
      if (next && next !== current.volume) return { ...current, volume: next };
    });
  }

  function seedVolume(volume: Volume): Volume {
    return volume.curves.length ? volume : { ...volume, curves: [[0, volume.staticVal], [1, volume.staticVal]] };
  }

  function setVolumeOpen(open: boolean) {
    if (open === volumeOpen || (open && (!audio || locked))) return;
    volumeOpen = open;
    if (open) {
      claimAutomationKey(keyVolume);
      editVolume(({ volume }) => seedVolume(volume), true);
    } else {
      editEpoch++;
      releaseAutomationKey(keyVolume);
    }
  }

  function keyVolume() {
    const at = $time;
    editVolume((current) => {
      if (getClipSourceTime(current, at) === null) return;
      $paused = true;
      return keyAutomationAt(current.volume, at - current.offset, lerpAutomation(current.volume, current.offset, at));
    }, true);
  }

  function editVolumePoints(points: EffectPoint[]) {
    const previous = volume;
    editVolume(({ volume }) => {
      if (volume === previous) return { ...volume, curves: points.map(({ x, y }) => [x, y]) };
    }, true);
  }

  function setVolumeScalar(field: "staticVal" | "duration" | "offset", value: number) {
    editVolume(({ volume }) => volume[field] === value ? volume : { ...volume, [field]: value }, field !== "staticVal");
  }

  function resetVolume(staticVal: number) {
    editVolume(({ volume }) => {
      const reset = { ...volume, staticVal, curves: [] };
      return volumeOpen ? seedVolume(reset) : reset;
    });
  }

  function setPan(pan: number) {
    editAudio((current) => current.pan === pan ? current : { ...current, pan });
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
          <select class="editor-control max-w-full px-1.5" aria-label="Clip track" disabled={locked} value={clip.trackId} onchange={(event) => moveClipToTrack(clip, event.currentTarget.value)}>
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
          <ScalarSetting aria-label="Volume" bind:scalar={() => volume.staticVal, (value) => setVolumeScalar("staticVal", value)} min={0} max={1} defaultVal={1} automatable disabled={!!volume.curves.length} onscalarreset={resetVolume} bind:isAutomationVisible={() => volumeOpen, setVolumeOpen} />
        </div>
        <div class="flex items-center gap-2">
          <h4 class="w-16 text-[var(--muted)]">Pan</h4>
          <ScalarSetting mode="range" aria-label="Pan" bind:scalar={() => audio?.pan ?? 0, setPan} min={-1} max={1} />
        </div>
      </section>
      {#if volumeOpen}
        <section class="border-t border-[var(--line)] pt-2">
          <div class="flex items-center justify-between gap-2">
            <h3>Automation: Volume</h3>
            <IconButton name="Close" alt="Close volume automation" onclick={() => setVolumeOpen(false)} />
          </div>
          <div class="my-1 flex flex-wrap gap-2">
            <ScalarSetting label="Duration" bind:scalar={() => volume.duration, (value) => setVolumeScalar("duration", value)} min={0.01} strictBounds />
            <ScalarSetting label="Offset" bind:scalar={() => volume.offset, (value) => setVolumeScalar("offset", value)} min={0} max={volume.duration} strictBounds />
          </div>
          <AutomationCurve name="Volume automation" points={volume.curves.map(([x, y]) => ({ x, y }))}
            progress={volumeProgress} value={lerpAutomation(volume, clip.offset, $time)}
            min={volume.staticVal - 1} max={volume.staticVal + 1} timeWindow={volume} valueFactor={1} unitLabel=""
            smooth={false} insertWithCtrl addPlayheadKey={keyVolume} onchange={editVolumePoints} />
          <p class="text-[11px] text-[var(--muted)]">Ctrl-click to add a key, or focus the graph and press Enter to key the playhead. Shift-drag to constrain movement.</p>
        </section>
      {/if}
    {/if}
  </div>
  {#if !locked}<NodePanel current={clip} />{/if}
</div>

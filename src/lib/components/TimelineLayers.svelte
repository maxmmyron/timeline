<script lang="ts">
  import { audioClips, timelineTracks, videoClips } from "$lib/stores";
  import { clipsInRenderOrder, isTrackLocked } from "$lib/timeline-tracks";
  import TimelineMedia from "./TimelineMedia.svelte";

  const layers = $derived(clipsInRenderOrder([...$videoClips, ...$audioClips], $timelineTracks));
</script>

{#each layers as clip, layer (clip.uuid)}
  <TimelineMedia {clip} {layer} locked={isTrackLocked($timelineTracks, clip.trackId)} />
{/each}

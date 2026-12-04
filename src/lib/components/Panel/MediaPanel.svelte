<script lang="ts">
  import { audioClips, videoClips, selected, timelineTracks, trackTargets, uploaded } from "$lib/stores";
  import { createClip } from "$lib/utils";
  import { createMediaFromFile, releaseMedia } from "$lib/loader";
  import { tick } from "svelte";
  import Icon from "../Icon.svelte";
  import { isTrackLocked, trackLabel } from "$lib/timeline-tracks";

  let uploadInput: HTMLInputElement;
  let dragDepth = 0;
  let announcement = "";

  $: destinations = Object.fromEntries($timelineTracks.map((track) => [track.id, trackLabel(track)]));
  $: videoTarget = destinations[$trackTargets.video];
  $: audioTarget = destinations[$trackTargets.audio];
  $: videoLocked = isTrackLocked($timelineTracks, $trackTargets.video);
  $: audioLocked = isTrackLocked($timelineTracks, $trackTargets.audio);
  $: protectedMedia = new Set([...$videoClips, ...$audioClips]
    .filter((clip) => isTrackLocked($timelineTracks, clip.trackId)).map((clip) => clip.media.uuid));

  function blockedImport(type: App.MediaType, video: boolean, audio: boolean) {
    return type === "video" ? video || audio : type === "audio" ? audio : video;
  }

  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");

  function upload(files: FileList) {
    const entries = Array.from(files, createMediaFromFile);
    if (!entries.length) return;
    // The row handles the error once it renders; a fast rejection can arrive first.
    for (const entry of entries) void entry.media.catch(() => {});
    $uploaded = [...$uploaded, ...entries];
  }

  function addClip(media: App.Media) {
    if (blockedImport(media.type, videoLocked, audioLocked)) return;
    if (media.type === "video") {
      const video = createClip<"video">(media);
      const audio = createClip<"audio">({ ...media, type: "audio" }, { offset: video.offset });
      $videoClips = [...$videoClips, video];
      $audioClips = [...$audioClips, audio];
      $selected = [video.uuid, video.type];
    } else if (media.type === "audio") {
      const clip = createClip<"audio">(media);
      $audioClips = [...$audioClips, clip];
      $selected = [clip.uuid, clip.type];
    } else {
      // Image trims change the clip's duration, not the source or sibling clips.
      const clip = createClip<"image">({ ...media });
      $videoClips = [...$videoClips, clip];
      $selected = [clip.uuid, clip.type];
    }
    announcement = `Added ${media.title} at the playhead on ${media.type === "video" ? `${videoTarget} and ${audioTarget}` : media.type === "audio" ? audioTarget : videoTarget}.`;
  }

  async function removeMedia(entry: (typeof $uploaded)[number]) {
    if (protectedMedia.has(entry.uuid)) return;
    const usedBy = [...$videoClips, ...$audioClips].filter((clip) => clip.media.uuid === entry.uuid);
    if (usedBy.length && !window.confirm(`Remove ${entry.title} and its ${usedBy.length} timeline ${usedBy.length === 1 ? "clip" : "clips"}?`)) return;

    if (usedBy.some((clip) => clip.uuid === $selected?.[0])) $selected = null;
    $videoClips = $videoClips.filter((clip) => clip.media.uuid !== entry.uuid);
    $audioClips = $audioClips.filter((clip) => clip.media.uuid !== entry.uuid);
    $uploaded = $uploaded.filter((item) => item.uuid !== entry.uuid);
    announcement = `Removed ${entry.title}.`;
    await tick();
    await entry.media.then(releaseMedia, () => {});
  }
</script>

<!-- svelte-ignore a11y-no-static-element-interactions -->
<div
  class="flex h-full flex-col gap-1.5 border border-transparent p-2"
  class:drop-active={dragDepth > 0}
  on:dragenter={(event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth++;
  }}
  on:dragover={(event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  }}
  on:dragleave={() => (dragDepth = Math.max(0, dragDepth - 1))}
  on:drop={(event) => {
    dragDepth = 0;
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    upload(event.dataTransfer.files);
  }}
>
  <input
    bind:this={uploadInput}
    class="hidden"
    type="file"
    accept="video/*,audio/*,image/*"
    multiple
    on:change={(event) => {
      const input = event.currentTarget;
      if (input.files) upload(input.files);
      input.value = "";
    }}
  />
  <div class="flex items-center justify-between gap-2">
    <button type="button" class="editor-control flex items-center gap-1.5 px-2 py-1 font-medium" on:click={() => uploadInput.click()}>
      <span class="h-4 w-4" aria-hidden="true"><Icon name="Import" color="currentColor" /></span>
      Import media
    </button>
    {#if $uploaded.length}
      <span class="text-xs text-[var(--muted)]">{$uploaded.length} {$uploaded.length === 1 ? "file" : "files"}</span>
    {/if}
  </div>
  <span class="sr-only" role="status">{announcement}</span>

  {#if !$uploaded.length}
    <div class="editor-empty !mx-0">
          <p class="editor-label mb-1">Drop media here</p>
          <p>Video, audio, or images</p>
        </div>
  {:else}
    <ul class="flex min-h-0 flex-1 flex-col divide-y divide-[var(--line)] overflow-auto border-y border-[var(--line)] [scrollbar-width:thin]">
      {#each $uploaded as entry (entry.uuid)}
        <li class="flex shrink-0 items-start justify-between gap-2 bg-[var(--inset)] px-2 py-1.5">
          <div class="min-w-0 flex-1">
            <p class="truncate font-medium" title={entry.title}>{entry.title}</p>
            {#await entry.media}
              <p role="status" class="text-xs text-[var(--muted)]">Reading file…</p>
            {:then media}
              <p class="text-xs capitalize text-[var(--muted)]">{media.type}{media.type !== "image" ? ` · ${Number(media.duration.toFixed(2))} s` : ""}</p>
              {@const blocked = blockedImport(media.type, videoLocked, audioLocked)}
              <button type="button" class="editor-control mt-1.5 px-2 py-0.5 text-xs disabled:opacity-50" disabled={blocked} title={blocked ? "Choose an unlocked target track first" : undefined} on:click={() => addClip(media)}>Add at playhead</button>
              <span class="text-[10px] text-[var(--muted)]" title="Target tracks">{media.type === "video" ? `${videoTarget}/${audioTarget}` : media.type === "audio" ? audioTarget : videoTarget}{blocked ? " · locked" : ""}</span>
            {:catch error}
              <p role="status" class="text-xs text-[var(--danger)]">{error instanceof Error ? error.message : "Could not import this file."}</p>
            {/await}
          </div>
          <button type="button" class="editor-control h-6 w-6 shrink-0 disabled:opacity-50" disabled={protectedMedia.has(entry.uuid)} title={protectedMedia.has(entry.uuid) ? "This source is used on a locked track" : undefined} aria-label={`Remove ${entry.title}`} on:click={() => removeMedia(entry)}>×</button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .drop-active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
</style>

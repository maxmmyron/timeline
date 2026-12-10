<script lang="ts">
  import { aCtx, paused, scrubbing, time, volumeMultiplier } from "#lib/stores.ts";
  import { rightChannelAnalyzer, leftChannelAnalyzer } from "#lib/components/VolumeMeter.svelte";
  import { createPlaybackSync } from "#lib/playback.ts";
  import { createAudioEffects, videoFilter } from "#lib/effects.ts";
  import { sampleClipFrame } from "#lib/clip-frame.ts";
  import { getMediaSource } from "#lib/loader.ts";
  import { onMount } from "svelte";

  const { clip, layer, locked }: { clip: App.Clip; layer: number; locked: boolean } = $props();
  let element = $state<HTMLMediaElement>();
  let audio = $state.raw<{ gain: GainNode; pan: StereoPannerNode; chain: ReturnType<typeof createAudioEffects> }>();

  const sync = createPlaybackSync();
  const src = $derived(getMediaSource(clip.media));
  const sample = $derived(sampleClipFrame(clip, $time, $volumeMultiplier));
  const sourceTime = $derived(sample?.sourceTime ?? null);
  const effects = $derived(sample?.effects ?? []);
  const visual = $derived.by(() => {
    if (clip.type === "audio") return;
    const [width, height] = clip.media.dimensions;
    const filter = videoFilter(effects, clip.uuid);
    const transform = sample?.kind === "visual"
      ? `translate(-50%, -50%) translate(${sample.x}px, ${sample.y}px) rotate(${sample.rotation}deg) scale(${sample.scaleX}, ${sample.scaleY})`
      : "";
    return {
      class: ["absolute top-1/2 left-1/2 max-w-none select-none", { "cursor-move": !locked, hidden: !src || sourceTime === null }],
      "data-preview-clip": clip.uuid,
      draggable: false,
      src,
      title: clip.uuid,
      style: `width:${width}px; height:${height}px; z-index:${layer}; filter:${filter ?? ""}; transform:${transform}`,
    };
  });

  function syncMedia(metadataLoaded = false) {
    sync(element, src, clip, sourceTime, $paused, { metadataLoaded, scrubbing: clip.type === "video" && $scrubbing });
  }

  $effect(() => syncMedia());
  const onMetadata = () => syncMedia(true);
  const onSeeked = () => {
    if ($paused && $scrubbing) syncMedia();
  };

  $effect(() => {
    if (!audio) return;
    audio.chain.update(effects);
    if (sample?.kind === "audio") {
      audio.gain.gain.value = sample.gain;
      audio.pan.pan.value = sample.pan;
    }
  });

  onMount(() => {
    const media = element;
    if (!media) return;
    if (clip.type !== "audio" || !$aCtx) return () => media.pause();

    const context = $aCtx;
    const source = context.createMediaElementSource(media);
    const gain = context.createGain();
    const pan = context.createStereoPanner();
    const splitter = context.createChannelSplitter(2);

    const chain = createAudioEffects(context, source, gain);
    gain.connect(pan);
    pan.connect(splitter);
    splitter.connect(leftChannelAnalyzer, 0);
    splitter.connect(rightChannelAnalyzer, 1);
    pan.connect(context.destination);
    audio = { chain, gain, pan };

    return () => {
      media.pause();
      chain.disconnect();
      gain.disconnect();
      pan.disconnect();
      splitter.disconnect();
    };
  });
</script>

{#if clip.type !== "audio" && effects.some(({ kind }) => kind === "distort")}
  <svg class="pointer-events-none absolute" aria-hidden="true" width="0" height="0" xmlns="http://www.w3.org/2000/svg">
    <defs>
      {#each effects as effect (effect.id)}
        {#if effect.kind === "distort"}
          <filter id={`distort-${clip.uuid}-${effect.id}`} x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.022" numOctaves="2" seed="5" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale={48 * effect.amount} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        {/if}
      {/each}
    </defs>
  </svg>
{/if}

{#if clip.type === "video"}
  <video {...visual} bind:this={element} onloadedmetadata={onMetadata} onseeked={onSeeked} preload="auto" muted>
    <track kind="captions" />
  </video>
{:else if clip.type === "image"}
  <img {...visual} alt="" />
{:else}
  <audio class="hidden" {src} title={clip.uuid} bind:this={element} onloadedmetadata={onMetadata} preload="metadata"></audio>
{/if}

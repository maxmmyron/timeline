<script lang="ts">
  import { aCtx, paused, playerScale, time, volumeMultiplier } from "$lib/stores";
  import { rightChannelAnalyzer, leftChannelAnalyzer } from "$lib/components/VolumeMeter.svelte";
  import { createPlaybackSync, getClipSourceTime } from "$lib/playback";
  import { clipProgress, createAudioEffects, sampleEffects, videoFilter } from "$lib/effects";
  import { lerpAutomation } from "$lib/utils";
  import { afterUpdate, onMount } from "svelte";

  export let clip: App.Clip;

  let element: HTMLMediaElement | undefined;
  let gainNode: GainNode | undefined;
  let panNode: StereoPannerNode | undefined;
  let audioEffects: ReturnType<typeof createAudioEffects> | undefined;

  const sync = createPlaybackSync();
  $: output = clip.outputNode.outputs;
  $: src = typeof $output.src === "string" && $output.src ? $output.src : undefined;
  $: sourceTime = getClipSourceTime(clip, $time);
  $: visible = !!src && sourceTime !== null;
  $: effects = sampleEffects(clip.effects ?? [], clipProgress(clip, $time));
  $: filter = clip.type === "audio" ? undefined : videoFilter(effects, clip.uuid);
  $: audioEffects?.update(effects);

  afterUpdate(() => sync(element, src, clip, sourceTime, $paused));
  const onMetadata = () => sync(element, src, clip, sourceTime, $paused, true);

  $: if (clip.type === "audio" && gainNode)
    gainNode.gain.value = lerpAutomation(clip.volume, clip.offset, $time) * $volumeMultiplier;
  $: if (clip.type === "audio" && panNode) panNode.pan.value = clip.pan;

  let scaleX: number, scaleY: number, translateX: number, translateY: number;

  $: if (clip.type !== "audio")
    scaleX = lerpAutomation(clip.matrix[0], clip.offset, $time) * $playerScale;
  $: if (clip.type !== "audio")
    scaleY = lerpAutomation(clip.matrix[3], clip.offset, $time) * $playerScale;
  $: if (clip.type !== "audio")
    translateX = lerpAutomation(clip.matrix[4], clip.offset, $time);
  $: if (clip.type !== "audio")
    translateY = lerpAutomation(clip.matrix[5], clip.offset, $time);

  $: lerpedMatrix = [scaleX, 0, 0, scaleY, translateX, translateY];

  onMount(() => {
    const media = element;
    if (!media) return;
    if (clip.type !== "audio" || !$aCtx) return () => media.pause();

    const context = $aCtx;
    const source = context.createMediaElementSource(media);
    const gain = gainNode = context.createGain();
    const pan = panNode = context.createStereoPanner();
    const splitter = context.createChannelSplitter(2);

    const chain = audioEffects = createAudioEffects(context, source, gain);
    chain.update(effects);
    gain.connect(pan);
    pan.connect(splitter);
    splitter.connect(leftChannelAnalyzer, 0);
    splitter.connect(rightChannelAnalyzer, 1);
    pan.connect(context.destination);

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
  <video
    class="absolute top-1/2 left-1/2 max-w-none"
    {src}
    title={clip.uuid}
    bind:this={element}
    on:loadedmetadata={onMetadata}
    style:filter
    style:transform="translate(-50%, -50%) matrix({lerpedMatrix.join(",")})"
    style:z-index={clip.timelineZ}
    class:hidden={!visible}
    preload="auto"
    muted
  >
    <track kind="captions" />
  </video>
{:else if clip.type === "image"}
  <img
    class="absolute top-1/2 left-1/2 max-w-none"
    {src}
    title={clip.uuid}
    alt=""
    style:filter
    style:transform="translate(-50%, -50%) matrix({lerpedMatrix.join(",")})"
    style:z-index={clip.timelineZ}
    class:hidden={!visible}
  />
{:else if clip.type === "audio"}
  <audio class="hidden" {src} title={clip.uuid} bind:this={element} on:loadedmetadata={onMetadata} preload="metadata" />
{/if}

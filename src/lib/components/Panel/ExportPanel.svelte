<script lang="ts">
  import { onDestroy } from "svelte";
  import { audioClips, exportSettings, paused, res, timelineTracks, videoClips, volumeMultiplier } from "$lib/stores";
  import { outputFrameCount, planExport } from "$lib/export-plan";
  import { EXPORT_FORMATS, MAX_EXPORT_FPS, MIN_EXPORT_FPS, validExportDimension, validExportFps, type ExportFormat } from "$lib/export-settings";
  import type { ExportProgress } from "$lib/export-renderer";
  import { renderExport } from "$lib/export-job";
  import { getTimelineEnd } from "$lib/utils";

  const formats = Object.keys(EXPORT_FORMATS) as ExportFormat[];
  let width: number | undefined = $res[0];
  let height: number | undefined = $res[1];
  let fps: number | undefined = $exportSettings.fps;
  let job: AbortController | null = null;
  let status: ExportProgress | null = null;
  let speed: number | null = null;
  let hasFrame = false;
  let error = "";
  let canvas: HTMLCanvasElement;
  let download: { url: string; filename: string } | null = null;
  $: duration = getTimelineEnd([...$videoClips, ...$audioClips]);
  $: validSize = validExportDimension(width) && validExportDimension(height);
  $: validFps = validExportFps(fps);
  $: frames = validExportFps(fps) && duration > 0 ? outputFrameCount(duration, fps) : 0;

  function commitResolution() {
    if (validExportDimension(width) && validExportDimension(height)) $res = [width, height];
  }

  function commitFps() {
    if (validExportFps(fps)) $exportSettings.fps = fps;
  }

  function clearDownload() {
    if (download) URL.revokeObjectURL(download.url);
    download = null;
  }

  onDestroy(() => {
    job?.abort();
    clearDownload();
  });

  async function start() {
    if (job || !validExportFps(fps)) return;
    const controller = new AbortController();
    const startedAt = performance.now();
    job = controller;
    clearDownload();
    error = "";
    speed = null;
    hasFrame = false;
    status = { text: "Preparing export…", progress: null };
    try {
      const plan = planExport([...$videoClips, ...$audioClips], width, height, $volumeMultiplier, { ...$exportSettings, fps }, $timelineTracks);
      commitResolution();
      commitFps();
      $paused = true;

      const updateSpeed = (fraction: number) => {
        const elapsed = (performance.now() - startedAt) / 1000;
        if (elapsed > 0) speed = plan.duration * fraction / elapsed;
      };
      const result = await renderExport(plan, canvas, controller.signal, (progress) => {
        status = progress;
        if (progress.progress !== null && progress.progress > 0) {
          hasFrame = true;
          updateSpeed(progress.progress);
        }
      });
      controller.signal.throwIfAborted();
      updateSpeed(1);
      download = { url: URL.createObjectURL(result.blob), filename: result.filename };
      status = { text: "Ready to download", progress: 1 };
    } catch (cause) {
      if (controller.signal.aborted) status = { text: "Export canceled.", progress: null };
      else {
        status = null;
        error = cause instanceof Error ? cause.message : String(cause);
      }
    } finally {
      job = null;
    }
  }
</script>

<section class="export-shell h-full overflow-auto" aria-label="Export project">
  <div class="mx-auto grid max-w-3xl content-start gap-3 p-3">
    <header class="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--line)] pb-2">
      <div>
        <p class="editor-label text-[var(--accent)]">Output</p>
        <h2 class="text-base">Export timeline</h2>
      </div>
      <p class="text-[11px] text-[var(--muted)]">Offline · WebCodecs</p>
    </header>

    <div class="export-grid grid min-w-0 gap-3">
      <fieldset disabled={!!job} class="min-w-0 border border-[var(--line)] bg-[var(--inset)] px-3 pb-3 disabled:opacity-70">
        <legend class="editor-label px-1">Video settings</legend>
        <div class="grid grid-cols-2 gap-x-2 gap-y-3 pt-1">
          <label class="grid min-w-0 gap-1">
            <span>Width <small class="text-[var(--muted)]">px</small></span>
            <input class="editor-control w-full min-w-0 px-2 py-1.5" type="number" name="width" min="2" step="2" bind:value={width} on:change={commitResolution} />
          </label>
          <label class="grid min-w-0 gap-1">
            <span>Height <small class="text-[var(--muted)]">px</small></span>
            <input class="editor-control w-full min-w-0 px-2 py-1.5" type="number" name="height" min="2" step="2" bind:value={height} on:change={commitResolution} />
          </label>
          <label class="grid min-w-0 gap-1">
            <span>Format</span>
            <select class="editor-control w-full min-w-0 px-2 py-1.5" name="format" bind:value={$exportSettings.format} aria-describedby="format-detail">
              {#each formats as format}
                <option value={format}>{EXPORT_FORMATS[format].label}</option>
              {/each}
            </select>
          </label>
          <label class="grid min-w-0 gap-1">
            <span>Frame rate <small class="text-[var(--muted)]">fps</small></span>
            <input class="editor-control w-full min-w-0 px-2 py-1.5" type="number" name="fps" min={MIN_EXPORT_FPS} max={MAX_EXPORT_FPS} step="any" bind:value={fps} on:change={commitFps} />
          </label>
          <p id="format-detail" class="col-span-2 text-[11px] text-[var(--muted)]">{EXPORT_FORMATS[$exportSettings.format].detail}</p>
        </div>
        <label class="mt-3 flex items-start gap-2 border-t border-[var(--line)] pt-2">
          <input type="checkbox" class="mt-0.5 accent-[var(--accent)]" name="interpolate" bind:checked={$exportSettings.interpolate} />
          <span>Blend between source frames<br /><small class="text-[var(--muted)]">Smooths frame-rate conversion. Off holds source frames.</small></span>
        </label>
        {#if !validSize || !validFps}
          <p class="mt-2 text-[var(--danger)]">{!validSize ? "Use even dimensions of at least 2 px." : `Enter a frame rate from ${MIN_EXPORT_FPS} to ${MAX_EXPORT_FPS} fps.`}</p>
        {/if}
      </fieldset>

      <div class="grid min-w-0 grid-rows-[auto_1fr] border border-[var(--line)] bg-[var(--inset)]">
        <div class="flex items-center justify-between gap-2 border-b border-[var(--line)] px-3 py-1.5">
          <h3 class="editor-label">Render preview</h3>
          <span class="text-[10px] uppercase text-[var(--muted)]">{job ? "Active" : download ? "Complete" : "Idle"}</span>
        </div>
        <div class="monitor-grid grid min-h-24 place-items-center overflow-hidden p-2">
          <canvas bind:this={canvas} class="max-h-48 max-w-full bg-black" class:hidden={!hasFrame} aria-label="Export preview"></canvas>
          {#if !hasFrame}<span class="border border-[var(--line)] bg-[var(--inset)] px-2 py-1 text-[11px] text-[var(--muted)]">Awaiting frames</span>{/if}
        </div>
      </div>
    </div>

    <div class="grid gap-3 border border-[var(--line)] bg-[var(--inset)] p-3">
      <dl class="flex flex-wrap gap-x-5 gap-y-2 tabular-nums">
        <div><dt class="editor-label">Duration</dt><dd>{duration.toFixed(2)} s</dd></div>
        <div><dt class="editor-label">Frames</dt><dd>{frames.toLocaleString()}</dd></div>
        <div><dt class="editor-label">Avg. speed</dt><dd class="text-[var(--accent)]" aria-label="Export speed" title="Timeline seconds rendered per elapsed second">{speed === null ? "—" : speed < 0.01 ? "<0.01×" : `${speed.toFixed(2)}×`}</dd></div>
      </dl>
      {#if job || download}
        {#if status?.progress != null}
          <progress class="h-1.5 w-full" max="1" value={status.progress} aria-label="Export progress"></progress>
        {:else}
          <progress class="h-1.5 w-full" aria-label="Export progress"></progress>
        {/if}
      {/if}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p role="status" class="text-[11px] text-[var(--muted)]">{status?.text ?? (duration > 0 ? "Ready to export locally" : "Add a clip to start")}</p>
        <div class="flex flex-wrap gap-2">
          {#if job}
            <button class="editor-control px-3 py-1.5" type="button" on:click={() => job?.abort()}>Cancel</button>
          {:else}
            <button class="export-primary px-3 py-1.5" type="button" disabled={duration <= 0 || !validSize || !validFps} on:click={start}>Export video</button>
          {/if}
          {#if download}
            <a class="editor-control px-3 py-1.5 text-[var(--accent)] hover:underline" href={download.url} download={download.filename}>Download {download.filename}</a>
          {/if}
        </div>
      </div>
      {#if error}<p role="alert" class="border-l-2 border-[var(--danger)] pl-2 text-[var(--danger)]">{error}</p>{/if}
    </div>
  </div>
</section>

<style>
  .export-shell { container-type: inline-size; }
  @container (min-width: 32rem) {
    .export-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  }
  .export-primary { border: 1px solid var(--accent); color: var(--accent); background: var(--accent-soft); }
  .export-primary:hover:not(:disabled) { color: var(--accent-soft); background: var(--accent); }
  .export-primary:disabled { opacity: 0.45; }
  progress { accent-color: var(--accent); }
</style>

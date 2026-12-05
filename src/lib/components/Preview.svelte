<script lang="ts">
  import { openTransformAutomation, paused, recordTransformDrags, safeRes, selected, time, timelineTracks, videoClips } from "$lib/stores";
  import { getClipSourceTime } from "$lib/clip-timing";
  import { lerpAutomation } from "$lib/utils";
  import { angleDelta, boxCenter, clipBounds, cornerPoint, moveBox, pointerAngle, resizeBox, rotatedBounds, type Box, type Corner, type Guide } from "$lib/preview-transform";
  import { editTransform, rotationTrack, sampleRotation, shouldRecordTransform } from "$lib/transform-automation";
  import Icon from "./Icon.svelte";
  import TimelineLayers from "./TimelineLayers.svelte";
  import { clipsOnEnabledTracks, isTrackLocked } from "$lib/timeline-tracks";
  import { clampPreviewPan, wheelPreview, type PreviewCamera } from "$lib/preview-camera";
  import { updateTimelineClip } from "$lib/timeline-edits";

  const corners = ["nw", "ne", "sw", "se"] as const;
  const cornerNames = { nw: "top left", ne: "top right", sw: "bottom left", se: "bottom right" };
  let containerWidth = 0;
  let containerHeight = 0;
  let stage: HTMLDivElement;
  let camera: PreviewCamera = { x: 0, y: 0, zoom: 1 };
  let guides: Guide[] = [];
  let drag: {
    pointer: number;
    target: App.VideoClip | App.ImageClip;
    corner?: Corner;
    rotate: boolean;
    angle?: { previous: number; total: number };
    x: number;
    y: number;
    started?: { time: number; box: Box; record: boolean };
    resizeDelta?: { x: number; y: number };
  } | null = null;

  $: [width, height] = $safeRes;
  $: viewportSize = { width: containerWidth, height: containerHeight };
  $: fitScale = width > 0 && height > 0 ? Math.min(containerWidth / width, containerHeight / height) / 1.5 : 0;
  $: fittedFrame = { width: width * fitScale, height: height * fitScale };
  $: view = clampPreviewPan(camera, viewportSize, fittedFrame);
  $: scale = fitScale * view.zoom;
  $: visibleClips = clipsOnEnabledTracks($videoClips, $timelineTracks);
  $: active = visibleClips.find((clip) => clip.uuid === $selected?.[0] && !isTrackLocked($timelineTracks, clip.trackId) && getClipSourceTime(clip, $time) !== null);
  $: bounds = active && clipBounds(active, $time, width, height);
  $: rotation = active ? sampleRotation(active, $time) : 0;
  $: recording = active && shouldRecordTransform(active.uuid, $openTransformAutomation, $recordTransformDrags);
  $: aspectLocked = active?.lockAspectRatio ?? true;
  $: if (drag && (drag.target.uuid !== $selected?.[0] || isTrackLocked($timelineTracks, drag.target.trackId) || !visibleClips.some((clip) => clip.uuid === drag?.target.uuid))) {
    const { pointer } = drag;
    drag = null;
    guides = [];
    if (stage?.hasPointerCapture(pointer)) stage.releasePointerCapture(pointer);
  }

  function onWheel(event: WheelEvent) {
    if (scale <= 0) return;
    event.preventDefault();
    // Keep the interaction coordinate system fixed for the duration of a drag.
    if (drag) return;
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const cursor = { x: event.clientX - bounds.left - bounds.width / 2, y: event.clientY - bounds.top - bounds.height / 2 };
    camera = wheelPreview(view, event, cursor, viewportSize, fittedFrame);
  }

  function startDrag(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary || drag) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-aspect-lock]")) return;
    const handle = target.closest<HTMLElement>("[data-corner]");
    const rotate = !!target.closest("[data-rotate]");
    const hit = target.closest<HTMLElement>("[data-preview-clip]")?.dataset.previewClip;
    const clip = handle || rotate ? active : visibleClips.find((clip) => clip.uuid === hit);
    if (!clip) {
      $selected = null;
      return;
    }
    if (scale <= 0) return;
    $selected = [clip.uuid, clip.type];
    if (isTrackLocked($timelineTracks, clip.trackId)) return;
    drag = { pointer: event.pointerId, target: clip, corner: handle?.dataset.corner as Corner | undefined, rotate, x: event.clientX, y: event.clientY };
    stage.setPointerCapture(event.pointerId);
  }

  function applyBox(clip: App.VideoClip | App.ImageClip, before: Box, next: Box, at: number, resize: boolean, record: boolean) {
    const matrix: App.Matrix = [...clip.matrix];
    const elapsed = at - clip.offset;
    const x = (next.x - before.x) + (next.width - before.width) / 2;
    const y = (next.y - before.y) + (next.height - before.height) / 2;
    if (Math.abs(x) > 1e-6) matrix[4] = editTransform(matrix[4], elapsed, lerpAutomation(matrix[4], clip.offset, at) + x, record);
    if (Math.abs(y) > 1e-6) matrix[5] = editTransform(matrix[5], elapsed, lerpAutomation(matrix[5], clip.offset, at) + y, record);
    if (resize && Math.abs(next.width - before.width) > 1e-6) {
      matrix[0] = editTransform(matrix[0], elapsed, lerpAutomation(matrix[0], clip.offset, at) * next.width / before.width, record);
    }
    if (resize && Math.abs(next.height - before.height) > 1e-6) {
      matrix[3] = editTransform(matrix[3], elapsed, lerpAutomation(matrix[3], clip.offset, at) * next.height / before.height, record);
    }
    updateVisual(clip, { matrix });
  }

  function updateVisual(clip: Pick<App.VideoClip | App.ImageClip, "uuid" | "type">, changes: Partial<App.VisualTransform>) {
    updateTimelineClip(clip, (current) => ({ ...current, ...changes }));
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId || scale <= 0) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.started) {
      if (Math.hypot(dx, dy) < 3) return;
      $paused = true;
      const box = clipBounds(drag.target, $time, width, height);
      if (drag.corner && (box.width <= 0 || box.height <= 0)) return;
      drag.started = { time: $time, box, record: shouldRecordTransform(drag.target.uuid, $openTransformAutomation, $recordTransformDrags) };
    }
    const { box, time: at, record } = drag.started;
    const rotation = sampleRotation(drag.target, at);
    if (drag.rotate) {
      const center = boxCenter(box);
      const rect = stage.getBoundingClientRect();
      const pivot = { x: rect.left + center.x * scale, y: rect.top + center.y * scale };
      if (Math.hypot(event.clientX - pivot.x, event.clientY - pivot.y) < 2) return;
      const angle = pointerAngle(pivot, { x: event.clientX, y: event.clientY });
      const state = drag.angle ??= { previous: pointerAngle(pivot, drag), total: rotation };
      state.total += angleDelta(state.previous, angle);
      state.previous = angle;
      const angleValue = event.shiftKey ? Math.round(state.total / 15) * 15 : state.total;
      updateVisual(drag.target, { rotation: editTransform(rotationTrack(drag.target), at - drag.target.offset, angleValue, record) });
      return;
    }
    const delta = { x: dx / scale, y: dy / scale };
    if (drag.corner) {
      drag.resizeDelta = delta;
      updateResize(event);
    } else {
      const extent = rotatedBounds(box, rotation);
      const result = moveBox(extent, delta, width, height, scale, !event.shiftKey);
      guides = result.guides;
      applyBox(drag.target, box, { ...box, x: box.x + (result.box.x - extent.x), y: box.y + (result.box.y - extent.y) }, at, false, record);
    }
  }

  function updateResize(modifiers: Pick<MouseEvent, "shiftKey" | "ctrlKey">) {
    if (!drag?.corner || !drag.started || !drag.resizeDelta) return;
    const { box, time: at, record } = drag.started;
    const result = resizeBox(box, drag.corner, drag.resizeDelta, width, height, scale, true, {
      rotation: sampleRotation(drag.target, at),
      centered: modifiers.shiftKey,
      locked: modifiers.ctrlKey || (drag.target.lockAspectRatio ?? true),
    });
    guides = result.guides;
    applyBox(drag.target, box, result.box, at, true, record);
  }

  function onResizeModifier(event: KeyboardEvent) {
    if (!event.repeat && (event.key === "Shift" || event.key === "Control")) updateResize(event);
  }

  function endDrag(event: PointerEvent) {
    if (event.pointerId !== drag?.pointer) return;
    drag = null;
    guides = [];
  }

  function resizeWithKeys(event: KeyboardEvent, corner: Corner) {
    if (!active || !bounds?.width || !bounds.height) return;
    const delta = { x: 0, y: 0 };
    if (event.key === "ArrowLeft") delta.x = -1;
    else if (event.key === "ArrowRight") delta.x = 1;
    else if (event.key === "ArrowUp") delta.y = -1;
    else if (event.key === "ArrowDown") delta.y = 1;
    else return;
    event.preventDefault();
    $paused = true;
    const next = resizeBox(bounds, corner, delta, width, height, scale, false, { rotation, centered: event.shiftKey, locked: event.ctrlKey || aspectLocked });
    applyBox(active, bounds, next.box, $time, true, !!recording);
  }

  function rotateWithKeys(event: KeyboardEvent) {
    if (!active || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    $paused = true;
    const step = event.shiftKey ? 15 : 1;
    updateVisual(active, { rotation: editTransform(rotationTrack(active), $time - active.offset, rotation + (event.key === "ArrowRight" ? step : -step), !!recording) });
  }
</script>

<svelte:window on:keydown|capture={onResizeModifier} on:keyup|capture={onResizeModifier} />

<!-- svelte-ignore a11y-no-static-element-interactions -->
<div
  class="monitor-grid relative flex h-full w-full items-center justify-center overflow-hidden"
  bind:clientHeight={containerHeight}
  bind:clientWidth={containerWidth}
  on:wheel|nonpassive={onWheel}
  on:pointerdown={startDrag}
>
  <div
    class="relative shrink-0 touch-none bg-black ring-1 ring-[var(--line-strong)]"
    style:width="{width * scale}px"
    style:height="{height * scale}px"
    style:transform="translate({view.x}px, {view.y}px)"
    bind:this={stage}
    on:pointermove={moveDrag}
    on:lostpointercapture={endDrag}
  >
    <div class="absolute inset-0 overflow-hidden">
      {#if !visibleClips.length}
        <div class="pointer-events-none absolute inset-0 grid place-content-center gap-1 text-center text-zinc-400">
          <span class="tracking-widest">[ NO VIDEO ]</span>
          <span class="text-[11px]">{$videoClips.length ? "All video clips are on hidden tracks" : "Add a visual clip to the timeline"}</span>
        </div>
      {/if}
      <div class="absolute left-0 top-0 isolate origin-top-left" style:width="{width}px" style:height="{height}px" style:transform="scale({scale})">
        <TimelineLayers />
      </div>
    </div>

    <div class="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
      {#each ["x", "y"] as axis}
        {#each [0, 0.5, 1] as fraction}
          {@const at = (axis === "x" ? width : height) * fraction}
          {@const guide = guides.find((guide) => guide.axis === axis && guide.at === at)}
          <div class="snap-guide absolute bg-[var(--accent)]" class:vertical={axis === "x"} style:--at="{at * scale}px" style:--strength={guide?.opacity ?? 0}></div>
        {/each}
      {/each}
    </div>

    {#if bounds && bounds.width > 0 && bounds.height > 0}
      <div class="pointer-events-none absolute z-20 border border-[var(--accent)]" style:left="{bounds.x * scale}px" style:top="{bounds.y * scale}px" style:width="{bounds.width * scale}px" style:height="{bounds.height * scale}px" style:transform="rotate({rotation}deg)">
        <span class="absolute left-1/2 top-0 h-6 w-px -translate-y-full bg-[var(--accent)]" aria-hidden="true"></span>
        <span class="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--accent)]" aria-hidden="true"></span>
        <button type="button" data-rotate class="rotation-handle pointer-events-auto absolute -top-6 left-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--accent)] bg-[var(--inset)] text-[var(--accent)]" aria-label="Rotate clip" title="Rotate clip · Shift for 15° steps" on:keydown={rotateWithKeys}>
          <span class="block" style:transform="rotate({-rotation}deg)" aria-hidden="true">↻</span>
        </button>
        <button type="button" data-aspect-lock class="editor-control pointer-events-auto absolute -top-2.5 left-full ml-2 grid h-5 w-5 place-items-center p-0.5" style:transform="rotate({-rotation}deg)" aria-label="Lock aspect ratio" aria-pressed={aspectLocked} title={aspectLocked ? "Unlock aspect ratio" : "Lock aspect ratio"} on:click={() => {
          if (active) updateVisual(active, { lockAspectRatio: !aspectLocked });
        }}>
          <Icon name={aspectLocked ? "Link" : "Unlink"} color="currentColor" />
        </button>
        {#each corners as corner}
          {@const point = cornerPoint({ ...bounds, x: 0, y: 0 }, corner)}
          <button type="button" data-corner={corner} class="preview-handle pointer-events-auto absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2" style:left="{point.x * scale}px" style:top="{point.y * scale}px" aria-label={`Resize from ${cornerNames[corner]}`} title="Resize · Shift: from center · Ctrl: lock aspect ratio" on:keydown={(event) => resizeWithKeys(event, corner)}></button>
        {/each}
      </div>
    {/if}
  </div>
  <span class="editor-label pointer-events-none absolute bottom-2 right-2 bg-[var(--inset)] px-1.5">
      {#if recording}<span class="mr-2 text-[var(--rotation)]">◆ Key drags</span>{/if}Program
    </span>
</div>

<style>
  .snap-guide { top: var(--at); left: 0; width: 100%; height: 1px; opacity: var(--strength); transition: opacity 100ms ease-out; }
  .snap-guide.vertical { top: 0; left: var(--at); width: 1px; height: 100%; }
  .rotation-handle { cursor: grab; }
  .rotation-handle:active { cursor: grabbing; }
  .preview-handle { cursor: nesw-resize; }
  .preview-handle[data-corner="nw"], .preview-handle[data-corner="se"] { cursor: nwse-resize; }
  .preview-handle::after { content: ""; position: absolute; inset: 4px; border: 1px solid var(--accent); background: var(--inset); }
  .preview-handle:hover::after, .preview-handle:focus-visible::after { background: var(--accent); }
  @media (prefers-reduced-motion: reduce) { .snap-guide { transition: none; } }
</style>

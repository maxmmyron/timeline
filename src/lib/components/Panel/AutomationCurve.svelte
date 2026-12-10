<script lang="ts">
  import { untrack } from "svelte";
  import { sampleCurve, unit, type EffectPoint } from "#lib/effects.ts";

  interface Props {
    points: readonly EffectPoint[];
    progress: number;
    color?: string;
    min?: number;
    max?: number;
    value?: number;
    valueFactor?: number;
    unitLabel?: string;
    smooth?: boolean;
    lockEnds?: boolean;
    name?: string;
    timeWindow?: { offset: number; duration: number };
    insertWithCtrl?: boolean;
    addPlayheadKey?: () => void;
    onchange: (points: EffectPoint[]) => void;
  }

  let {
    points,
    progress,
    color = "var(--accent)",
    min = 0,
    max = 1,
    value,
    valueFactor = 100,
    unitLabel = "%",
    smooth = true,
    lockEnds = true,
    name = "Effect amount",
    timeWindow,
    insertWithCtrl = false,
    addPlayheadKey,
    onchange,
  }: Props = $props();
  const gap = 1e-6;
  const round = (value: number) => Number(value.toFixed(3));
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  let plot = $state<HTMLDivElement>();
  let surface = $state<HTMLButtonElement>();
  let selected = $state(untrack(() => insertWithCtrl ? -1 : 0));
  let drag = $state.raw<{ id: number; point: EffectPoint; clientX: number; clientY: number }>();
  let range = $derived(max - min || 1);
  let point = $derived(points[selected]);
  let timeLocked = $derived(fixedTime(selected));
  let atPlayhead = $derived(value ?? sampleCurve(points, progress, smooth));
  let timeFrom = $derived(timeWindow?.offset ?? 0);
  let timeScale = $derived(timeWindow?.duration ?? 100);
  const yPct = (value: number) => 100 * (1 - unit((value - min) / range));
  let path = $derived(points.reduce((d, point, i) => {
    const x = 100 * point.x;
    const y = yPct(point.y);
    if (!i) return `M ${x} ${y}`;
    if (!smooth) return `${d} L ${x} ${y}`;
    const previous = points[i - 1];
    const left = 100 * previous.x;
    const dx = (x - left) / 3;
    return `${d} C ${left + dx} ${yPct(previous.y)}, ${x - dx} ${y}, ${x} ${y}`;
  }, ""));

  function fixedTime(index: number) {
    return lockEnds && (index === 0 || index === points.length - 1);
  }

  function change(index: number, x: number, y: number, limitValue = true) {
    const current = points[index];
    if (!current || !Number.isFinite(x) || !Number.isFinite(y)) return current;
    const left = points[index - 1];
    const right = points[index + 1];
    const next = {
      x: x === current.x || fixedTime(index) ? current.x : clamp(x, left ? left.x + gap : 0, right ? right.x - gap : 1),
      y: limitValue ? clamp(y, min, max) : y,
    };
    onchange(points.map((point, i) => i === index ? next : point));
    return next;
  }

  function insert(point: EffectPoint) {
    const nearest = points.findIndex(({ x }) => Math.abs(x - point.x) <= gap);
    if (nearest >= 0) return nearest;
    const next = points.findIndex(({ x }) => x > point.x);
    const index = next === -1 ? points.length : next;
    onchange([...points.slice(0, index), point, ...points.slice(index)]);
    return index;
  }

  function remove(index: number) {
    if (!points[index] || fixedTime(index)) return;
    // The focused key or its controls may disappear when the curve updates.
    surface?.focus({ preventScroll: true });
    onchange(points.filter((_, i) => i !== index));
    selected = insertWithCtrl ? -1 : Math.max(0, index - 1);
  }

  function deleteKey(event: KeyboardEvent) {
    if ((event.key !== "Delete" && event.key !== "Backspace") || event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target;
    if (target instanceof HTMLInputElement) return;
    // Consume the shortcut even when no key can be removed; focus is still in the curve.
    event.preventDefault();
    if (event.repeat || drag) return;
    const key = target instanceof HTMLElement ? target.dataset.curveKey : undefined;
    remove(key === undefined ? selected : Number(key));
  }

  function coordinates({ clientX, clientY }: MouseEvent): EffectPoint {
    const bounds = plot!.getBoundingClientRect();
    return {
      x: unit((clientX - bounds.left) / bounds.width),
      y: min + range * unit(1 - (clientY - bounds.top) / bounds.height),
    };
  }

  function beginDrag(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || (insertWithCtrl && event.ctrlKey)) return;
    const key = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-curve-key]");
    if (!key && insertWithCtrl) return;
    const start = key ? points[Number(key.dataset.curveKey)] : coordinates(event);
    selected = key ? Number(key.dataset.curveKey) : insert(start);
    key?.focus({ preventScroll: true });
    drag = { id: event.pointerId, point: start, clientX: event.clientX, clientY: event.clientY };
    plot?.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    let { x, y } = coordinates(event);
    if (event.shiftKey && !fixedTime(selected)) {
      if (Math.abs(event.clientX - drag.clientX) > Math.abs(event.clientY - drag.clientY)) y = drag.point.y;
      else x = drag.point.x;
    }
    change(selected, x, y);
  }

  function ctrlInsert(event: MouseEvent) {
    if (!insertWithCtrl || !event.ctrlKey) return;
    const point = coordinates(event);
    if (point.x > 0 && point.x < 1) selected = insert(point);
  }

  function setNumber(input: HTMLInputElement, axis: "time" | "value") {
    const amount = input.valueAsNumber;
    if (!point) return;
    const next = axis === "time"
      ? change(selected, (amount - timeFrom) / timeScale, point.y, false)
      : change(selected, point.x, amount / valueFactor, lockEnds);
    input.value = String(round(axis === "time" ? timeFrom + next.x * timeScale : next.y * valueFactor));
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Delegate key presses from the focused controls without adding a tab stop.) -->
<div class="grid gap-1.5" style:--channel={color} role="group" aria-label={name} onkeydown={deleteKey}>
  <div class="flex justify-between gap-2 text-[11px] text-[var(--muted)]">
    <span>{smooth ? "SPLINE" : "KEYFRAMES"} · {points.length}</span>
    <span class="text-[var(--channel)]">{round(atPlayhead * valueFactor)}{unitLabel} at playhead</span>
  </div>
  <div class="h-24 border border-[var(--line)] bg-[var(--inset)] p-2">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="relative h-full touch-none" bind:this={plot}
      onpointerdown={beginDrag} onpointermove={moveDrag} onlostpointercapture={() => (drag = undefined)}>
      <svg class="pointer-events-none absolute h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {#each [0, 25, 50, 75, 100] as step}
          <path d={`M ${step} 0 V 100 M 0 ${step} H 100`} stroke="var(--line)" fill="none" vector-effect="non-scaling-stroke" />
        {/each}
        <path d={`M ${progress * 100} 0 V 100`} stroke="var(--muted)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" />
        <path d={points.length > 1 ? path : `M 0 ${yPct(atPlayhead)} H 100`} fill="none" stroke="var(--channel)" stroke-width="1.5" vector-effect="non-scaling-stroke" />
      </svg>
      <!-- Use a direct listener so non-bubbling clicks on the surface also work. -->
      <button type="button" class="absolute inset-0 cursor-crosshair" bind:this={surface} aria-label={addPlayheadKey ? "Add or update automation key at playhead" : name}
        tabindex={addPlayheadKey ? 0 : -1} onclickcapture={(event) => event.detail === 0 ? addPlayheadKey?.() : ctrlInsert(event)}
        onkeydown={(event) => {
          if (!addPlayheadKey || event.key !== "Enter") return;
          event.preventDefault();
          if (!event.repeat) addPlayheadKey();
        }}></button>
      {#each points as key, i}
        <button type="button" class="absolute grid h-4 w-4 -translate-x-1/2 -translate-y-1/2 cursor-grab place-items-center"
          style:left="{100 * key.x}%" style:top="{yPct(key.y)}%" data-curve-key={i}
          aria-label={`Automation key ${i + 1}`} aria-pressed={selected === i}
          onfocus={() => (selected = i)}
          onclick={(event) => insertWithCtrl && event.ctrlKey && event.detail > 0 ? ctrlInsert(event) : (selected = i)}>
          <span class="pointer-events-none h-2 w-2 rounded-full border border-[var(--channel)]" style:background={selected === i ? "var(--channel)" : "var(--surface)"}></span>
        </button>
      {/each}
    </div>
  </div>
  {#if timeWindow}
    <div class="flex justify-between text-[11px] text-[var(--muted)]">
      <span>{round(timeFrom)} s</span><span>Range {round(min)}–{round(max)}</span><span>{round(timeFrom + timeScale)} s</span>
    </div>
  {/if}
  <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
    {#if point}
      <button class="editor-control px-1.5" type="button" aria-label="Previous key" disabled={selected === 0} onclick={() => selected--}>‹</button>
      <button class="editor-control px-1.5" type="button" aria-label="Next key" disabled={selected === points.length - 1} onclick={() => selected++}>›</button>
      <label>Time <input class="editor-control w-14 px-1" type="number" step={timeWindow ? 0.01 : 0.1} value={round(timeFrom + point.x * timeScale)} disabled={timeLocked} onchange={(event) => setNumber(event.currentTarget, "time")} />{timeWindow ? " s" : "%"}</label>
      <label>Value <input class="editor-control w-16 px-1" type="number" step={timeWindow ? 0.01 : "any"} value={round(point.y * valueFactor)} onchange={(event) => setNumber(event.currentTarget, "value")} />{unitLabel}</label>
      <button class="editor-control px-1.5" type="button" disabled={timeLocked} onclick={() => remove(selected)}>Remove</button>
    {/if}
    {#if lockEnds && !insertWithCtrl}
      <button class="editor-control px-1.5" type="button" onclick={() => {
        if (!point) return;
        const other = points[selected + 1] ?? points[selected - 1];
        if (!other) return;
        const x = (point.x + other.x) / 2;
        selected = insert({ x, y: sampleCurve(points, x, smooth) });
      }}>Add key</button>
    {/if}
  </div>
</div>

<style>
  button:disabled { opacity: 0.45; }
</style>

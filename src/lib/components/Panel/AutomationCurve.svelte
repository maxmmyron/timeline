<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import { sampleCurve, unit, type EffectPoint } from "$lib/effects";

  export let points: EffectPoint[];
  export let progress: number;
  export let color = "var(--accent)";
  export let min = 0;
  export let max = 1;
  export let value: number | undefined = undefined;
  export let valueFactor = 100;
  export let unitLabel = "%";
  export let smooth = true;
  export let lockEnds = true;
  export let name = "Effect amount";

  const dispatch = createEventDispatcher<{ change: EffectPoint[] }>();
  const gap = 1e-6;
  const xPx = (x: number) => 8 + x * 304;
  const yPx = (y: number) => 84 - y * 76;
  const round = (number: number) => Number(number.toFixed(3));
  const clamp = (number: number, min: number, max: number) => Math.max(min, Math.min(max, number));
  let selected = 0;
  let drag: number | null = null;
  $: range = max - min || 1;
  $: keys = points.map(({ x, y }) => ({ x, y: unit((y - min) / range) }));
  $: point = points[selected];
  $: atPlayhead = value ?? sampleCurve(points, progress);
  $: path = keys.reduce((d, point, i) => {
    const x = xPx(point.x);
    const y = yPx(point.y);
    if (!i) return `M ${x} ${y}`;
    if (!smooth) return `${d} L ${x} ${y}`;
    const previous = keys[i - 1];
    const left = xPx(previous.x);
    const fromY = yPx(previous.y);
    const dx = (x - left) / 3;
    return `${d} C ${left + dx} ${fromY}, ${x - dx} ${y}, ${x} ${y}`;
  }, "");

  function fixedTime(index: number) {
    return lockEnds && (index === 0 || index === points.length - 1);
  }

  function change(index: number, x: number, y: number, limitValue = true) {
    if (!points[index] || !Number.isFinite(x) || !Number.isFinite(y)) return;
    if (fixedTime(index)) x = points[index].x;
    else x = clamp(x, index > 0 ? points[index - 1].x + gap : 0, index < points.length - 1 ? points[index + 1].x - gap : 1);
    dispatch("change", points.map((point, i) => i === index ? { x, y: limitValue ? clamp(y, min, max) : y } : point));
  }

  function insert(x: number, y: number) {
    const nearest = points.findIndex((point) => Math.abs(point.x - x) <= gap);
    if (nearest >= 0) return nearest;
    const next = points.findIndex((point) => point.x > x);
    const index = next === -1 ? points.length : next;
    dispatch("change", [...points.slice(0, index), { x, y }, ...points.slice(index)]);
    return index;
  }

  function coordinates(event: PointerEvent, target: SVGSVGElement) {
    const bounds = target.getBoundingClientRect();
    return {
      x: unit(((event.clientX - bounds.left) / bounds.width * 320 - 8) / 304),
      y: unit((84 - (event.clientY - bounds.top) / bounds.height * 92) / 76),
    };
  }
</script>

<div class="grid gap-1.5" style:--channel={color}>
  <div class="flex justify-between gap-2 text-[11px] text-[var(--muted)]">
    <span>{smooth ? "SPLINE" : "KEYFRAMES"} · {points.length}</span>
    <span class="text-[var(--channel)]">{round(atPlayhead * valueFactor)}{unitLabel} at playhead</span>
  </div>
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <svg
    class="h-24 w-full touch-none cursor-crosshair border border-[var(--line)] bg-[var(--inset)]"
    viewBox="0 0 320 92" preserveAspectRatio="none" aria-label={name}
    on:pointerdown={(event) => {
      if (!event.isPrimary || event.button !== 0) return;
      const target = event.currentTarget;
      const { x, y } = coordinates(event, target);
      const index = keys.findIndex((point) => Math.abs(x - point.x) < 0.025 && Math.abs(y - point.y) < 0.09);
      selected = index >= 0 ? index : insert(x, min + y * range);
      drag = event.pointerId;
      target.setPointerCapture(event.pointerId);
    }}
    on:pointermove={(event) => {
      if (event.pointerId !== drag) return;
      const { x, y } = coordinates(event, event.currentTarget);
      change(selected, x, min + y * range);
    }}
    on:lostpointercapture={() => (drag = null)}
  >
    {#each [0, 0.25, 0.5, 0.75, 1] as step}
      <path d={`M ${xPx(step)} 8 V 84 M 8 ${yPx(step)} H 312`} stroke="var(--line)" fill="none" />
    {/each}
    <path d={`M ${xPx(progress)} 8 V 84`} stroke="var(--muted)" stroke-dasharray="3 3" />
    <path d={keys.length > 1 ? path : `M 8 ${yPx(unit((atPlayhead - min) / range))} H 312`} fill="none" stroke="var(--channel)" stroke-width="1.5" vector-effect="non-scaling-stroke" />
    {#each keys as key, i}
      <circle cx={xPx(key.x)} cy={yPx(key.y)} r={selected === i ? 4 : 3} fill={selected === i ? "var(--channel)" : "var(--surface)"} stroke="var(--channel)" />
    {/each}
  </svg>
  <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
    {#if point}
      <button class="editor-control px-1.5" type="button" aria-label="Previous key" disabled={selected === 0} on:click={() => selected--}>‹</button>
      <button class="editor-control px-1.5" type="button" aria-label="Next key" disabled={selected === points.length - 1} on:click={() => selected++}>›</button>
      <label>Time <input class="editor-control w-14 px-1" type="number" min="0" max="100" step="0.1" value={round(point.x * 100)} disabled={fixedTime(selected)} on:change={(event) => change(selected, event.currentTarget.valueAsNumber / 100, point.y)} />%</label>
      <label>Value <input class="editor-control w-16 px-1" type="number" step="any" value={round(point.y * valueFactor)} on:change={(event) => change(selected, point.x, event.currentTarget.valueAsNumber / valueFactor, lockEnds)} />{unitLabel}</label>
      <button class="editor-control px-1.5" type="button" disabled={fixedTime(selected)} on:click={() => {
        dispatch("change", points.filter((_, i) => i !== selected));
        selected = Math.max(0, selected - 1);
      }}>Remove</button>
    {/if}
    {#if lockEnds}
      <button class="editor-control px-1.5" type="button" on:click={() => {
        if (!point) return;
        const other = points[selected + 1] ?? points[selected - 1];
        if (!other) return;
        const x = (point.x + other.x) / 2;
        selected = insert(x, sampleCurve(points, x));
      }}>Add key</button>
    {/if}
  </div>
</div>

<style>
  button:disabled { opacity: 0.45; }
</style>

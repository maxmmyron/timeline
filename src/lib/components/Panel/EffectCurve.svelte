<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import { sampleCurve, unit, type EffectPoint } from "$lib/effects";

  export let points: EffectPoint[];
  export let progress: number;

  const dispatch = createEventDispatcher<{ change: EffectPoint[] }>();
  const gap = 0.005;
  const xPx = (x: number) => 8 + x * 304;
  const yPx = (y: number) => 100 - y * 92;
  const percent = (value: number) => Math.round(value * 1000) / 10;
  let selected = 0;
  let drag: number | null = null;
  $: point = points[selected];
  $: path = points.reduce((d, point, i) => {
    const x = xPx(point.x);
    const y = yPx(point.y);
    if (!i) return `M ${x} ${y}`;
    const previous = points[i - 1];
    const left = xPx(previous.x);
    const fromY = yPx(previous.y);
    const dx = (x - left) / 3;
    return `${d} C ${left + dx} ${fromY}, ${x - dx} ${y}, ${x} ${y}`;
  }, "");

  function change(index: number, x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (index === 0 || index === points.length - 1) x = points[index].x;
    else x = Math.max(points[index - 1].x + gap, Math.min(points[index + 1].x - gap, x));
    dispatch("change", points.map((point, i) => i === index ? { x, y: unit(y) } : point));
  }

  function insert(x: number, y: number) {
    const nearest = points.findIndex((point) => Math.abs(point.x - x) < gap);
    if (nearest >= 0) return (selected = nearest);
    const index = points.findIndex((point) => point.x > x);
    if (index < 1) return selected;
    selected = index;
    dispatch("change", [...points.slice(0, index), { x, y }, ...points.slice(index)]);
    return index;
  }

  function coordinates(event: PointerEvent, target: SVGSVGElement) {
    const bounds = target.getBoundingClientRect();
    return {
      x: unit(((event.clientX - bounds.left) / bounds.width * 320 - 8) / 304),
      y: unit((100 - (event.clientY - bounds.top) / bounds.height * 108) / 92),
    };
  }
</script>

<div class="grid gap-2">
  <div class="flex justify-between gap-2 text-[11px] text-[var(--muted)]">
    <span>SPLINE · {points.length} keys</span>
    <span>{percent(sampleCurve(points, progress))}% at playhead</span>
  </div>
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <svg
    class="h-28 w-full touch-none cursor-crosshair border border-[var(--line)] bg-[var(--inset)]"
    viewBox="0 0 320 108"
    preserveAspectRatio="none"
    aria-label="Effect amount over trimmed clip duration"
    on:pointerdown={(event) => {
      if (!event.isPrimary || event.button !== 0) return;
      const target = event.currentTarget;
      const { x, y } = coordinates(event, target);
      const index = points.findIndex((point) => Math.abs(x - point.x) < 0.025 && Math.abs(y - point.y) < 0.09);
      selected = index >= 0 ? index : insert(x, y);
      drag = event.pointerId;
      target.setPointerCapture(event.pointerId);
    }}
    on:pointermove={(event) => {
      if (event.pointerId !== drag) return;
      const { x, y } = coordinates(event, event.currentTarget);
      change(selected, x, y);
    }}
    on:lostpointercapture={() => (drag = null)}
  >
    {#each [0, 0.25, 0.5, 0.75, 1] as step}
      <path d={`M ${xPx(step)} 8 V 100 M 8 ${yPx(step)} H 312`} stroke="var(--line)" fill="none" />
    {/each}
    <path d={`M ${xPx(progress)} 8 V 100`} stroke="var(--muted)" stroke-dasharray="3 3" />
    <path d={path} fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" />
    {#each points as key, i}
      <circle cx={xPx(key.x)} cy={yPx(key.y)} r={selected === i ? 4 : 3} fill={selected === i ? "var(--accent)" : "var(--surface)"} stroke="var(--accent)" />
    {/each}
  </svg>
  {#if point}
    <div class="flex flex-wrap items-center gap-2 text-[11px]">
      <button class="editor-control px-1.5 py-0.5" type="button" aria-label="Previous key" on:click={() => (selected = Math.max(0, selected - 1))}>‹</button>
      <button class="editor-control px-1.5 py-0.5" type="button" aria-label="Next key" on:click={() => (selected = Math.min(points.length - 1, selected + 1))}>›</button>
      <label>Time <input class="editor-control w-14 px-1" type="number" min="0" max="100" step="0.1" value={percent(point.x)} disabled={selected === 0 || selected === points.length - 1} on:change={(event) => change(selected, event.currentTarget.valueAsNumber / 100, point.y)} />%</label>
      <label>Amount <input class="editor-control w-14 px-1" type="number" min="0" max="100" step="0.1" value={percent(point.y)} on:change={(event) => change(selected, point.x, event.currentTarget.valueAsNumber / 100)} />%</label>
      <button class="editor-control px-1.5 py-0.5" type="button" disabled={selected === 0 || selected === points.length - 1} on:click={() => {
        dispatch("change", points.filter((_, i) => i !== selected));
        selected--;
      }}>Remove key</button>
      <button class="editor-control px-1.5 py-0.5" type="button" on:click={() => {
        const other = points[selected + 1] ?? points[selected - 1];
        const x = (point.x + other.x) / 2;
        insert(x, sampleCurve(points, x));
      }}>Add key</button>
    </div>
  {/if}
</div>

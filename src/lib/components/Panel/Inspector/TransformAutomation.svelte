<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { openTransformAutomation, paused, recordTransformDrags, time } from "#lib/stores.ts";
  import { editTransform, type TransformChannel, type VisualClip } from "#lib/transform-automation.ts";
  import { lerpAutomation } from "#lib/utils.ts";
  import { getClipSourceTime } from "#lib/clip-timing.ts";
  import Icon from "#lib/components/Icon.svelte";
  import AutomationCurve from "../AutomationCurve.svelte";
  import type { EffectPoint } from "#lib/effects.ts";
  import { claimAutomationKey, releaseAutomationKey } from "#lib/editor-shortcuts.ts";
  import { updateTimelineClip } from "#lib/timeline-edits.ts";

  let { clip }: { clip: VisualClip } = $props();
  const id = untrack(() => clip.uuid);
  const channels = {
    x: { label: "X", units: " px", step: 1 },
    y: { label: "Y", units: " px", step: 1 },
    scaleX: { label: "W", units: "×", step: 0.01 },
    scaleY: { label: "H", units: "×", step: 0.01 },
    rotation: { label: "°", units: "°", step: 1 },
  } as const;
  const groups = [
    { label: "Position", axes: ["x", "y"], color: "var(--video)" },
    { label: "Scale", axes: ["scaleX", "scaleY"], color: "var(--audio)" },
    { label: "Rotation", axes: ["rotation"], color: "var(--rotation)" },
  ] as const;
  let active = $state<TransformChannel | null>(null);
  let linkedPosition = $state(false);

  let group = $derived(groups.find(({ axes }) => active && (axes as readonly TransformChannel[]).includes(active)));
  let track = $derived(active && clip.transform[active]);
  let elapsed = $derived($time - clip.offset);
  let progress = $derived(track ? Math.max(0, Math.min(1, (elapsed - track.offset) / Math.max(0.001, track.duration))) : 0);
  let sample = $derived(track ? lerpAutomation(track, clip.offset, $time) : 0);
  let withinClip = $derived(getClipSourceTime(clip, $time) !== null);
  let range = $derived(track ? axisRange(track) : [0, 1]);

  function axisRange(track: App.Automation) {
    const defaults = track.type === "scale" ? [0, 2] : track.type === "rotation" ? [-180, 180] : [-240, 240];
    const values = [track.staticVal, ...track.curves.map(([, y]) => y)];
    return [Math.min(defaults[0], ...values), Math.max(defaults[1], ...values)];
  }

  function open(channel: TransformChannel | null) {
    active = channel;
    $openTransformAutomation = channel ? id : null;
    if (channel) claimAutomationKey(keyPlayhead);
    else releaseAutomationKey(keyPlayhead);
  }

  onDestroy(() => {
    releaseAutomationKey(keyPlayhead);
    openTransformAutomation.update((current) => current === id ? null : current);
  });

  function keyPlayhead() {
    const channel = active;
    if (!channel || !withinClip) return;
    $paused = true;
    updateTrack(channel, (track) => editTransform(track, elapsed, sample, true));
  }

  function update(change: (clip: Readonly<VisualClip>) => VisualClip) {
    updateTimelineClip(clip, change);
  }

  function updateTrack<K extends TransformChannel>(channel: K, change: (track: App.Transform[K]) => App.Transform[K]) {
    update((item) => ({ ...item, transform: { ...item.transform, [channel]: change(item.transform[channel]) } }));
  }

  function editPoints(channel: TransformChannel, points: EffectPoint[]) {
    const curves = points.map(({ x, y }): [number, number] => [x, y]);
    updateTrack(channel, (track) => ({ ...track, curves, staticVal: sample }));
  }

  function enterValue(channel: TransformChannel, input: HTMLInputElement) {
    const amount = input.valueAsNumber;
    if (!Number.isFinite(amount)) {
      input.value = String(Number(lerpAutomation(clip.transform[channel], clip.offset, $time).toFixed(3)));
      return;
    }
    update((item) => {
      const current = item.transform[channel];
      const record = active === channel && withinClip;
      const value = current.type === "scale" ? Math.max(0, amount) : amount;
      const transform = { ...item.transform, [channel]: editTransform(current, elapsed, value, record) };
      if ((channel === "x" || channel === "y") && linkedPosition) {
        const peer = channel === "x" ? "y" : "x";
        transform[peer] = editTransform(item.transform[peer], elapsed, value, record);
      } else if ((channel === "scaleX" || channel === "scaleY") && (item.lockAspectRatio ?? true)) {
        const from = lerpAutomation(current, item.offset, $time);
        const peer = channel === "scaleX" ? "scaleY" : "scaleX";
        const other = item.transform[peer];
        const peerValue = Math.abs(from) > 1e-6 ? lerpAutomation(other, item.offset, $time) * value / from : value;
        transform[peer] = editTransform(other, elapsed, peerValue, record);
      }
      return { ...item, transform };
    });
  }
</script>

<section class="space-y-1.5" aria-label="Clip transforms">
  <h3 class="editor-label">Transforms</h3>
  {#each groups as row}
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[var(--line)] py-1" style:--channel={row.color}>
      <h4 class="w-[4.5rem] text-[var(--channel)]">{row.label}</h4>
      {#each row.axes as channel}
        {@const entry = channels[channel]}
        {@const automation = clip.transform[channel]}
        <div class="flex items-center gap-0.5">
          <label class="flex items-center gap-1 text-[var(--muted)]" title={`${row.label} ${entry.label}${entry.units}`}>
            {entry.label}
            <input class="editor-control h-6 w-14 px-1 text-right tabular-nums" type="number" step={entry.step} value={Number(lerpAutomation(automation, clip.offset, $time).toFixed(3))} onfocus={() => ($paused = true)} onchange={(event) => enterValue(channel, event.currentTarget)} />
          </label>
          <button type="button" class="key-toggle grid h-5 w-5 place-items-center rounded-sm" class:has-keys={automation.curves.length > 0} aria-label={`Edit ${row.label} ${entry.label} automation`} aria-pressed={active === channel} onclick={() => open(active === channel ? null : channel)}>
            <span class="h-2 w-2 rotate-45 border border-current" aria-hidden="true"></span>
          </button>
        </div>
      {/each}
      {#if row.label !== "Rotation"}
        {@const linked = row.label === "Scale" ? clip.lockAspectRatio ?? true : linkedPosition}
        <button type="button" class="editor-control h-6 w-6 p-1" aria-pressed={linked} aria-label={`Link ${row.label.toLowerCase()}`} onclick={() => {
          if (row.label === "Scale") update((item) => ({ ...item, lockAspectRatio: !linked }));
          else linkedPosition = !linkedPosition;
        }}><Icon name={linked ? "Link" : "Unlink"} color="currentColor" /></button>
      {/if}
    </div>
  {/each}

  {#if active && group && track}
    {@const channel = active}
    <div class="automation-card grid gap-1.5 border border-[var(--line)] p-2" style:--channel={group.color}>
      <div class="flex flex-wrap items-center gap-1.5">
        <h4 class="mr-auto text-[var(--channel)]">{group.label} · {channels[channel].label}</h4>
        <button type="button" class="editor-control px-1.5" title="Write transform keys when dragging in Preview while this editor is open" aria-pressed={$recordTransformDrags} onclick={() => ($recordTransformDrags = !$recordTransformDrags)}>Key drags</button>
        <button type="button" class="editor-control px-1.5" aria-label="Close transform automation" onclick={() => open(null)}>×</button>
      </div>
      <div class="flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted)]">
        <label>Start <input class="editor-control w-14 px-1" type="number" step="0.1" value={track.offset} onchange={(event) => {
          const offset = event.currentTarget.valueAsNumber;
          if (Number.isFinite(offset)) updateTrack(channel, (track) => ({ ...track, offset }));
        }} /> s</label>
        <label>Span <input class="editor-control w-14 px-1" type="number" min="0.001" step="0.1" value={track.duration} onchange={(event) => {
          const duration = event.currentTarget.valueAsNumber;
          if (Number.isFinite(duration) && duration > 0) updateTrack(channel, (track) => ({ ...track, duration }));
        }} /> s</label>
        <button type="button" class="editor-control px-1.5 disabled:opacity-50" disabled={!withinClip} title="Add playhead key (K)" onclick={keyPlayhead}>+ Playhead key</button>
      </div>
      {#key channel}
        <AutomationCurve name={`${group.label} ${channels[channel].label} automation`} color={group.color} points={track.curves.map(([x, y]) => ({ x, y }))} {progress} min={range[0]} max={range[1]} value={sample} valueFactor={1} unitLabel={channels[channel].units} smooth={false} lockEnds={false} onchange={(points) => editPoints(channel, points)} />
      {/key}
    </div>
  {/if}
</section>

<style>
  .key-toggle { color: var(--muted); }
  .key-toggle.has-keys, .key-toggle[aria-pressed="true"] { color: var(--channel); }
  .key-toggle.has-keys span { background: currentColor; }
  .key-toggle:hover, .key-toggle[aria-pressed="true"] { background: var(--raised); }
  .automation-card { border-left-color: var(--channel); }
</style>

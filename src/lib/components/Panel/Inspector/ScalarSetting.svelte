<script lang="ts">
  import IconButton from "#lib/components/IconButton.svelte";
  import type { SvelteHTMLElements } from "svelte/elements";
  import { on } from "svelte/events";

  type InputAttributes = SvelteHTMLElements["input"];
  interface Props extends InputAttributes {
    label?: string;
    mode?: "number" | "range";
    scalar: number;
    min?: number;
    max?: number;
    step?: number;
    defaultVal?: number;
    strictBounds?: boolean;
    automatable?: boolean;
    isAutomationVisible?: boolean;
    onscalarreset?: (value: number) => void;
  }

  let {
    label,
    mode = "number",
    scalar = $bindable(),
    min = -Infinity,
    max = Infinity,
    step = 0.01,
    defaultVal = 0,
    strictBounds = false,
    automatable = false,
    isAutomationVisible = $bindable(false),
    class: className,
    oninput,
    onchange,
    onscalarreset,
    ...restProps
  }: Props = $props();

  let isHovered = false;
  const clamp = (value: number) => Math.min(max, Math.max(min, value));

  function wheel(node: HTMLInputElement) {
    // Svelte's onwheel is passive by default, but the control must consume scrolling while hovered.
    return on(node, "wheel", (event) => {
      if (!isHovered) return;
      event.preventDefault();
      scalar = clamp(scalar - Math.sign(event.deltaY) * step * (event.shiftKey ? 10 : 1));
    }, { passive: false });
  }
</script>

<label class={["flex items-center gap-1", className]} class:w-full={mode === "range"}>
  {#if label}<p class="mr-1 text-ellipsis text-[var(--muted)]">{label}</p>{/if}
  {#if mode === "range"}<p class="text-[var(--muted)]">{min}</p>{/if}
  <input
    class="h-6 disabled:cursor-not-allowed disabled:opacity-50 {mode === 'range'
      ? 'min-w-0 flex-1'
      : 'editor-control w-11 px-1 text-right tabular-nums'}"
    {...restProps}
    type={mode}
    {min}
    {max}
    {step}
    value={scalar}
    oninput={(event) => {
      const value = event.currentTarget.valueAsNumber;
      if ((mode === "range" || !strictBounds) && Number.isFinite(value)) scalar = value;
      oninput?.call(event.currentTarget, event);
    }}
    onchange={(event) => {
      const value = event.currentTarget.valueAsNumber;
      const next = Number.isFinite(value) ? (strictBounds ? clamp(value) : value) : scalar;
      if (Number.isFinite(value)) scalar = next;
      if (mode === "number") event.currentTarget.value = String(next);
      onchange?.call(event.currentTarget, event);
    }}
    onmouseenter={() => (isHovered = true)}
    onmouseleave={() => (isHovered = false)}
    onauxclick={(event) => {
      if (event.button !== 1) return;
      event.preventDefault();
      if (onscalarreset) onscalarreset(defaultVal);
      else scalar = defaultVal;
    }}
    {@attach wheel}
  />
  {#if mode === "range"}
    <p class="text-[var(--muted)]">{max}</p>
    <output class="editor-control flex h-6 w-11 items-center justify-end px-1 tabular-nums">{scalar.toFixed(2)}</output>
  {/if}
  {#if automatable}
    <IconButton name="Automation" alt="Edit automation" toggles bind:toggled={isAutomationVisible} showOutline={false} />
  {/if}
</label>

<style>
  input[type="number"]::-webkit-inner-spin-button {
    -webkit-appearance: none;
  }
</style>

<script lang="ts">
  import IconButton from "$lib/components/IconButton.svelte";
  import type { SvelteHTMLElements } from "svelte/elements";

  export let name = "";
  export let mode: "number" | "range" = "number";
  export let scalar: number;
  export let automation: App.Automation | null = null;
  export let defaultVal = 0;
  export let strictBounds = false;
  export let isAutomationVisible = false;
  export let props: SvelteHTMLElements["input"] & {
    min: number;
    max: number;
    step: number;
  } = { min: -Infinity, max: Infinity, step: 0.01 };

  let isHovered = false;
  let clazz = "";
  export { clazz as class };

  const clamp = (value: number) => Math.min(props.max, Math.max(props.min, value));
</script>

<label class="flex items-center gap-1 {clazz}" class:w-full={mode === "range"}>
  {#if name}<p class="mr-1 text-ellipsis text-[var(--muted)]">{name}</p>{/if}
  {#if mode === "range"}<p class="text-[var(--muted)]">{props.min}</p>{/if}
  <input
    class="h-6 disabled:cursor-not-allowed disabled:opacity-50 {mode === 'range'
      ? 'min-w-0 flex-1'
      : 'editor-control w-11 px-1 text-right tabular-nums'}"
    disabled={!!automation?.curves.length}
    {...props}
    {...$$restProps}
    type={mode}
    value={scalar}
    on:input={(event) => {
      const value = event.currentTarget.valueAsNumber;
      if ((mode === "range" || !strictBounds) && Number.isFinite(value)) scalar = value;
    }}
    on:change={(event) => {
      const value = event.currentTarget.valueAsNumber;
      if (Number.isFinite(value)) scalar = strictBounds ? clamp(value) : value;
      if (mode === "number") event.currentTarget.value = String(scalar);
    }}
    on:mouseenter={() => (isHovered = true)}
    on:mouseleave={() => (isHovered = false)}
    on:auxclick={(event) => {
      if (event.button !== 1) return;
      event.preventDefault();
      scalar = defaultVal;
      if (automation) automation.curves = [];
    }}
    on:wheel={(event) => {
      if (!isHovered) return;
      event.preventDefault();
      scalar = clamp(scalar - Math.sign(event.deltaY) * props.step * (event.shiftKey ? 10 : 1));
    }}
    on:change
    on:input
  />
  {#if mode === "range"}
    <p class="text-[var(--muted)]">{props.max}</p>
    <output class="editor-control flex h-6 w-11 items-center justify-end px-1 tabular-nums">{scalar.toFixed(2)}</output>
  {/if}
  {#if automation}
    <IconButton name="Automation" alt="Edit automation" toggles bind:toggled={isAutomationVisible} showOutline={false} />
  {/if}
</label>

<style>
  input[type="number"]::-webkit-inner-spin-button {
    -webkit-appearance: none;
  }
</style>

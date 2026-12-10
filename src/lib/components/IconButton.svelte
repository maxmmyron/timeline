<script lang="ts">
  import type { SvelteHTMLElements } from "svelte/elements";
  import Icon from "./Icon.svelte";

  type ButtonAttributes = SvelteHTMLElements["button"];

  interface Props extends ButtonAttributes {
    name: App.Icon;
    alt: string;
    toggles?: boolean;
    toggled?: boolean;
    showOutline?: boolean;
    color?: string;
  }

  let {
    name,
    alt,
    toggles = false,
    toggled = $bindable(false),
    showOutline = true,
    color = "currentColor",
    class: className,
    onclick,
    ...restProps
  }: Props = $props();
</script>

<button
  class={[
    "flex h-6 w-6 shrink-0 items-center justify-center rounded-sm p-1 text-[var(--muted)] transition-colors hover:bg-[var(--inset)] hover:text-[var(--ink)] aria-pressed:border-[var(--line-strong)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]",
    showOutline && "border border-[var(--line)]",
    className,
  ]}
  type="button"
  title={alt}
  aria-label={alt}
  aria-pressed={toggles || toggled ? toggled : undefined}
  {...restProps}
  onclick={(event) => {
    onclick?.call(event.currentTarget, event);
    if (toggles) toggled = !toggled;
  }}
>
  <Icon {name} {color} />
</button>

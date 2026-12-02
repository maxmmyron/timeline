<script lang="ts">
  import Icon from "./Icon.svelte";

  export let name: App.Icon;
  export let alt: string;

  export let toggles: boolean = false;
  export let toggled = false;

  export let showOutline: boolean = true;

  export let color: string = "currentColor";

  let className: string | undefined;
  let restProps: Record<string, unknown>;
  $: ({ class: className, ...restProps } = $$restProps);
</script>

<button
  on:click
  class="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm p-1 text-[var(--muted)] transition-colors hover:bg-[var(--inset)] hover:text-[var(--ink)] aria-pressed:border-[var(--line-strong)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)] {showOutline ? 'border border-[var(--line)]' : ''} {className ?? ''}"
  type="button"
  title={alt}
  aria-label={alt}
  aria-pressed={toggles || toggled ? toggled : undefined}
  {...restProps}
  on:click={() => {
    if (toggles) toggled = !toggled;
  }}
>
  <Icon bind:name {color} />
</button>

<script lang="ts">
  import type { Snippet } from "svelte";

  let { panels, currentPanel = $bindable(), children }: {
    panels: string[];
    currentPanel?: string;
    children: Snippet;
  } = $props();
  const active = $derived(currentPanel ?? panels[0]);
</script>

<section class="editor-frame flex flex-col overflow-hidden">
  <header class="editor-bar flex items-stretch overflow-x-auto [scrollbar-width:thin]">
    {#if panels.length === 1}
      <h2 class="editor-label flex items-center px-2.5">{active}</h2>
    {:else}
      {#each panels as panel}
        <button
          type="button"
          class="panel-tab editor-label shrink-0 px-2.5 hover:bg-[var(--surface)]"
          aria-pressed={panel === active}
          onclick={() => (currentPanel = panel)}
        >
          {panel}
        </button>
      {/each}
    {/if}
  </header>
  <div class="relative min-h-0 flex-1 overflow-hidden">
    {@render children()}
  </div>
</section>

<style>
  .panel-tab[aria-pressed="true"] {
    color: var(--accent);
    background: var(--surface);
    box-shadow: inset 0 -2px var(--accent);
  }
</style>

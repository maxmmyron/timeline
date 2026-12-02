<script lang="ts">
  export let panels: string[];
  export let index: string;
  export let currentPanel = panels[0];
</script>

<section class="editor-frame flex flex-col overflow-hidden">
  <header class="editor-bar flex items-stretch overflow-x-auto [scrollbar-width:thin]">
    <span class="grid shrink-0 place-items-center border-r border-[var(--line)] px-2 text-[11px] text-[var(--accent)]" aria-hidden="true">{index}</span>
    {#if panels.length === 1}
      <h2 class="editor-label flex items-center px-2.5">{currentPanel}</h2>
    {:else}
      {#each panels as panel}
        <button
          type="button"
          class="panel-tab editor-label shrink-0 px-2.5 hover:bg-[var(--surface)]"
          aria-pressed={panel === currentPanel}
          on:click={() => (currentPanel = panel)}
        >
          {panel}
        </button>
      {/each}
    {/if}
  </header>
  <div class="relative min-h-0 flex-1 overflow-hidden">
    <slot />
  </div>
</section>

<style>
  .panel-tab[aria-pressed="true"] {
    color: var(--accent);
    background: var(--surface);
    box-shadow: inset 0 -2px var(--accent);
  }
</style>

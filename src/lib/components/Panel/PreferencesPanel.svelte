<script lang="ts">
  import { res } from "$lib/stores";
</script>

<section class="h-full overflow-auto p-3">
  <div class="editor-control mx-auto max-w-md space-y-3 p-4">
    <h2>Video settings</h2>
    <fieldset class="space-y-2">
      <legend class="mb-2 text-[var(--muted)]">Output resolution</legend>
      <label class="flex items-center gap-3">
        <span class="w-12">Width</span>
        <input class="editor-control w-24 px-2 py-1" type="number" min="480" step="2" bind:value={$res[0]} />
        <span class="text-[var(--muted)]">px</span>
      </label>
      <label class="flex items-center gap-3">
        <span class="w-12">Height</span>
        <input class="editor-control w-24 px-2 py-1" type="number" min="320" step="2" bind:value={$res[1]} />
        <span class="text-[var(--muted)]">px</span>
      </label>
    </fieldset>
  </div>
</section>

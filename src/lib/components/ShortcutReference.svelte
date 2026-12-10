<script lang="ts">
  import { editorShortcuts } from "#lib/editor-shortcuts.ts";

  let dialog = $state<HTMLDialogElement>();
  export function show() {
    if (dialog && !dialog.open) dialog.showModal();
  }

  const existing = [
    ["Space", "Play or pause"],
    ["← / →", "Step by a frame; hold Shift for half a second"],
    ["Home / End", "Jump to the beginning or end"],
    ["Esc", "Deselect clip"],
    ["Delete / Backspace", "Delete the selected automation key when the curve editor has focus; otherwise delete the selected clip"],
    ["Ctrl + Alt + = / − / 0", "Zoom the timeline in, out, or reset"],
    ["Alt + ↑ / ↓ or Alt + scroll", "Resize the timeline pane"],
    ["Ctrl / Cmd + scroll", "Zoom the Preview around the pointer"],
    ["Shift / Ctrl + corner drag", "Resize from center / lock aspect ratio in Preview"],
  ];
</script>

<dialog bind:this={dialog} aria-labelledby="shortcut-title" class="editor-frame m-auto max-h-[80dvh] w-[calc(100%_-_2rem)] max-w-xl overflow-auto text-[var(--ink)]">
  <header class="editor-bar sticky top-0 flex items-center justify-between px-3">
    <h2 id="shortcut-title" class="editor-label">Editor shortcuts</h2>
    <form method="dialog">
      <button class="editor-control px-2" type="submit">Close</button>
    </form>
  </header>
  <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 p-3">
    {#each editorShortcuts as shortcut (shortcut.action)}
      <dt><kbd>{shortcut.label}</kbd></dt><dd>{shortcut.description}</dd>
    {/each}
    {#each existing as [keys, description] (keys)}
      <dt><kbd>{keys}</kbd></dt><dd>{description}</dd>
    {/each}
  </dl>
</dialog>

<style>
  dialog::backdrop { background: rgb(0 0 0 / 0.65); }
  kbd { color: var(--accent); }
</style>

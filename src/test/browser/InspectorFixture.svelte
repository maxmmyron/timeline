<script lang="ts">
  import InspectorPanel from "#lib/components/Panel/InspectorPanel.svelte";
  import { audioClips, selected, videoClips } from "#lib/stores.ts";

  const clip = $derived.by(() => {
    if (!$selected) return;
    const [uuid, type] = $selected;
    return (type === "audio" ? $audioClips : $videoClips).find((clip) => clip.uuid === uuid);
  });
</script>

{#if clip}
  {#key clip.uuid}
    <InspectorPanel {clip} />
  {/key}
{/if}

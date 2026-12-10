<script lang="ts">
  const { time = 0 }: { time?: number } = $props();
  const timestamp = $derived.by(() => {
    const ms = Math.max(0, Math.round(time * 1000));
    const clock = [Math.floor(ms / 3_600_000), Math.floor(ms / 60_000) % 60, Math.floor(ms / 1000) % 60];
    return [...clock.map((part) => String(part).padStart(2, "0")), String(ms % 1000).padStart(3, "0")].join(":");
  });
</script>

<span class="whitespace-nowrap font-mono tabular-nums">{timestamp}</span>

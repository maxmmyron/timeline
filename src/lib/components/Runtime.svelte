<script lang="ts">
  export let time = 0;

  $: milliseconds = Math.max(0, Math.round(time * 1000));
  $: hours = Math.floor(milliseconds / 3_600_000);
  $: minutes = Math.floor(milliseconds / 60_000) % 60;
  $: seconds = Math.floor(milliseconds / 1000) % 60;
  $: fraction = String(milliseconds % 1000).padStart(3, "0");
  $: timestamp = [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
</script>

<span class="whitespace-nowrap font-mono tabular-nums">{timestamp}:{fraction}</span>

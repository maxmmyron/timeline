export function handlePlaybackSpace(event: KeyboardEvent, togglePlayback: () => void) {
  if (event.code !== "Space" && event.key !== " ") return;
  if (event.target instanceof Element && event.target.closest("dialog[open]")) return;

  // Claim both phases before a focused control can use Space for activation.
  event.preventDefault();
  event.stopPropagation();
  if (event.type === "keydown" && !event.repeat) togglePlayback();
}

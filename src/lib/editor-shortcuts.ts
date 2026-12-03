import { get, writable } from "svelte/store";

export const editorShortcuts = [
  { key: "v", label: "V", action: "selectTool", description: "Select tool" },
  { key: "c", label: "C", action: "sliceTool", description: "Split Clip tool" },
  { key: "s", label: "S", action: "split", description: "Split selected clip at the playhead" },
  { key: "ArrowUp", label: "↑", action: "previousBoundary", description: "Jump to the previous clip boundary" },
  { key: "ArrowDown", label: "↓", action: "nextBoundary", description: "Jump to the next clip boundary" },
  { key: "l", label: "L", action: "loop", description: "Toggle timeline looping" },
  { key: "f", label: "F", action: "fit", description: "Fit project to the timeline viewport" },
  { key: "k", label: "K", action: "keyframe", description: "Add or update a key in the last opened automation graph" },
  { key: "d", label: "Ctrl / Cmd + D", action: "duplicate", description: "Duplicate selected clip immediately after it" },
  { key: "?", label: "?", action: "help", description: "Open the shortcut reference" },
] as const;

export function getEditorShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.getModifierState("AltGraph")) return;
  const target = event.target;
  if (target instanceof Element && target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), dialog[open]")) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (event.ctrlKey || event.metaKey) return !event.shiftKey && key === "d" ? "duplicate" : undefined;
  if (event.shiftKey && key !== "?") return;
  if (key === "ArrowUp" || key === "ArrowDown") {
    const control = target instanceof Element && target.closest('button, a, [role="grid"], [aria-label="Timeline horizontal scroll"]');
    if (control && !control.hasAttribute("data-timeline-clip")) return;
  }
  return editorShortcuts.find((shortcut) => shortcut.key === key && shortcut.action !== "duplicate")?.action;
}

// Each inspector editor claims K when opened and releases it when closed.
// Comparing callbacks prevents an older editor from clearing a newer claim.
const automationKeys = writable<(() => void)[]>([]);
export function claimAutomationKey(callback: () => void) {
  automationKeys.update((current) => [...current.filter((key) => key !== callback), callback]);
}
export function releaseAutomationKey(callback: () => void) {
  automationKeys.update((current) => current.filter((key) => key !== callback));
}
export function keyOpenAutomation() { get(automationKeys).at(-1)?.(); }
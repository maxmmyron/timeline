import { describe, expect, it, vi } from "vitest";
import { claimAutomationKey, getEditorShortcut, keyOpenAutomation, releaseAutomationKey } from "#lib/editor-shortcuts.ts";

function match(key: string, init: KeyboardEventInit = {}, target: HTMLElement = document.body) {
  const event = new KeyboardEvent("keydown", { key, ...init });
  let action: ReturnType<typeof getEditorShortcut>;
  target.addEventListener("keydown", () => { action = getEditorShortcut(event); }, { once: true });
  target.dispatchEvent(event);
  return action;
}

describe("editor shortcuts", () => {
  it.each([
    ["v", "selectTool"], ["c", "sliceTool"], ["s", "split"], ["ArrowUp", "previousBoundary"],
    ["ArrowDown", "nextBoundary"], ["l", "loop"], ["f", "fit"], ["k", "keyframe"],
  ])("maps %s to %s", (key, action) => expect(match(key)).toBe(action));

  it("handles Ctrl/Cmd + D and Shift + ? without claiming edit history", () => {
    expect(match("d", { ctrlKey: true })).toBe("duplicate");
    expect(match("d", { metaKey: true })).toBe("duplicate");
    expect(match("?", { shiftKey: true })).toBe("help");
    expect(match("z", { ctrlKey: true })).toBeUndefined();
  });

  it("ignores text inputs and allows arrows on timeline clips but not preview handles", () => {
    expect(match("s", {}, document.createElement("input"))).toBeUndefined();
    const button = document.createElement("button");
    expect(match("ArrowUp", {}, button)).toBeUndefined();
    button.setAttribute("data-timeline-clip", "");
    expect(match("ArrowUp", {}, button)).toBe("previousBoundary");
    expect(match("ArrowUp", { altKey: true }, button)).toBeUndefined();
  });

  it("keys the most recently opened automation and returns to the other graph when it closes", () => {
    const first = vi.fn();
    const second = vi.fn();
    claimAutomationKey(first);
    claimAutomationKey(second);
    keyOpenAutomation();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    releaseAutomationKey(second);
    keyOpenAutomation();
    expect(first).toHaveBeenCalledTimes(1);
    releaseAutomationKey(first);
  });
});

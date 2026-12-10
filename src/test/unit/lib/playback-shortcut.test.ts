import { handlePlaybackSpace } from "#lib/playback-shortcut.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("global Space playback shortcut", () => {
  const togglePlayback = vi.fn();
  const capture = (event: KeyboardEvent) => handlePlaybackSpace(event, togglePlayback);
  let addButton: HTMLButtonElement;
  const addClip = vi.fn<() => void>();

  beforeEach(() => {
    togglePlayback.mockClear();
    addClip.mockClear();
    addButton = document.createElement("button");
    addButton.textContent = "Add at playhead";
    addButton.addEventListener("click", addClip);
    document.body.append(addButton);
    window.addEventListener("keydown", capture, true);
    window.addEventListener("keyup", capture, true);
  });

  afterEach(() => {
    window.removeEventListener("keydown", capture, true);
    window.removeEventListener("keyup", capture, true);
    addButton.remove();
  });

  function press(type: "keydown" | "keyup", options: KeyboardEventInit = {}) {
    return addButton.dispatchEvent(new KeyboardEvent(type, {
      code: "Space", key: " ", bubbles: true, cancelable: true, ...options,
    }));
  }

  it("plays instead of adding another clip when Add at playhead still has focus", () => {
    addButton.focus();
    addButton.click();
    expect(document.activeElement).toBe(addButton);

    // jsdom does not synthesize a button click from Space, so assert that both
    // default actions are canceled rather than relying on the click count alone.
    const localKeyHandler = vi.fn();
    addButton.addEventListener("keydown", localKeyHandler);
    expect(press("keydown")).toBe(false);
    expect(press("keyup")).toBe(false);
    expect(localKeyHandler).not.toHaveBeenCalled();
    expect(togglePlayback).toHaveBeenCalledTimes(1);
    expect(addClip).toHaveBeenCalledTimes(1);
  });

  it("does not toggle again on repeat or key release", () => {
    press("keydown");
    expect(press("keydown", { repeat: true })).toBe(false);
    press("keyup");
    expect(togglePlayback).toHaveBeenCalledTimes(1);
    press("keydown");
    expect(togglePlayback).toHaveBeenCalledTimes(2);
  });

  it("leaves Enter available to activate the focused button", () => {
    expect(press("keydown", { code: "Enter", key: "Enter" })).toBe(true);
    expect(togglePlayback).not.toHaveBeenCalled();
  });
});

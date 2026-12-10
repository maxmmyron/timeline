import { get } from "svelte/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTrackReorderController, trackDragPlacement, trackEdgeScroll, trackOffset, type TrackDragOrigin } from "#lib/components/Timeline/track-reorder.ts";
import { DEFAULT_TRACKS, trackMoveRange, type TimelineTrack } from "#lib/timeline-tracks.ts";

const origin: TrackDragOrigin = { from: 2, first: 1, last: 4, height: 32, startY: 100, startScrollTop: 40, startOffset: 0 };
const video = (number: number, locked = false): TimelineTrack => ({ ...DEFAULT_TRACKS[0], id: `v${number}`, number, locked });

describe("track drag geometry", () => {
  it("changes the destination at the midpoint while keeping the dragged row on the pointer", () => {
    expect(trackDragPlacement(origin, 115, 40)).toMatchObject({ to: 2, offset: 15 });
    expect(trackDragPlacement(origin, 116, 40)).toMatchObject({ to: 3, offset: 16 });
    expect(trackDragPlacement(origin, 84, 40)).toMatchObject({ to: 2, offset: -16 });
    expect(trackDragPlacement(origin, 83, 40)).toMatchObject({ to: 1, offset: -17 });
  });

  it("includes scroll movement and the current settling offset", () => {
    const startedWhileSettling = { ...origin, startOffset: -7 };
    expect(trackDragPlacement(startedWhileSettling, 110, 56)).toMatchObject({ to: 3, offset: 19 });
    expect(trackDragPlacement(startedWhileSettling, 110, 20)).toMatchObject({ to: 1, offset: -17 });
  });

  it("shifts only the rows crossed in either direction, including on reversal", () => {
    const down = trackDragPlacement(origin, 154, 40);
    const up = trackDragPlacement(origin, 70, 40);
    expect([0, 1, 2, 3, 4, 5].map((i) => trackOffset(i, down))).toEqual([0, 0, 54, -32, -32, 0]);
    expect([0, 1, 2, 3, 4, 5].map((i) => trackOffset(i, up))).toEqual([0, 32, -30, 0, 0, 0]);
    expect(trackOffset(2, null)).toBe(0);
  });

  it("clamps to the unlocked range of the same track kind", () => {
    const tracks = [video(1, true), video(2), video(3), DEFAULT_TRACKS[1]];
    const from = 2;
    const range = trackMoveRange(tracks, from);
    expect(range).toEqual({ first: 1, last: 2 });
    expect(trackMoveRange(tracks, 0)).toEqual({ first: 0, last: 0 });
    const constrained = { ...origin, ...range, from };
    expect(trackDragPlacement(constrained, -100, 0)).toMatchObject({ to: 1, offset: -32 });
    expect(trackDragPlacement(constrained, 400, 100)).toMatchObject({ to: 2, offset: 0 });
  });

  it("ramps auto-scroll near either edge using the area below the ruler", () => {
    expect(trackEdgeScroll(140, 40, 240)).toBe(0);
    expect(trackEdgeScroll(52, 40, 240)).toBe(-6);
    expect(trackEdgeScroll(228, 40, 240)).toBe(6);
    expect(trackEdgeScroll(0, 40, 240)).toBe(-12);
    expect(trackEdgeScroll(300, 40, 240)).toBe(12);
    expect(trackEdgeScroll(55, 40, 70)).toBe(0);
  });
});

function setup({ reducedMotion = true, tracks = [video(1), video(2), video(3)] } = {}) {
  const pending = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const id = ++nextFrame;
    pending.set(id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => pending.delete(id));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: reducedMotion })));

  const viewport = document.createElement("div");
  document.body.append(viewport);
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 120));
  let captured: number | null = null;
  viewport.setPointerCapture = vi.fn((id: number) => { captured = id; });
  viewport.hasPointerCapture = (id) => id === captured;
  viewport.releasePointerCapture = vi.fn(() => { captured = null; });

  const row = document.createElement("div");
  row.dataset.trackRow = "v1";
  row.scrollIntoView = vi.fn();
  Object.defineProperty(row, "offsetHeight", { value: 32 });
  const content = document.createElement("div");
  content.className = "track-row-content";
  const motion = { cancel: vi.fn(), onfinish: null };
  const animate = vi.fn(() => motion as unknown as Animation);
  content.animate = animate;
  const grip = document.createElement("button");
  viewport.append(row);
  row.append(content);
  content.append(grip);
  const pointer = (clientY: number, pointerId = 7) => ({ clientY, pointerId, isPrimary: true, button: 0, currentTarget: grip }) as unknown as PointerEvent;
  const moveTrack = vi.fn();
  const reorderTrack = vi.fn();
  const controller = createTrackReorderController({ getViewport: () => viewport, getTracks: () => tracks, getRulerBottom: () => 24, moveTrack, reorderTrack });
  return {
    controller, pointer, pending, viewport, grip, row, content, animate, motion, moveTrack, reorderTrack,
    scrollFrame() {
      for (const [id, callback] of [...pending]) {
        pending.delete(id);
        callback(0);
      }
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("track reorder controller", () => {
  it("captures the pointer, previews while scrolling, and commits only once on release", async () => {
    const { controller, pointer, viewport, scrollFrame, pending, moveTrack } = setup();
    controller.start(pointer(64), "v1");
    expect(viewport.setPointerCapture).toHaveBeenCalledWith(7);
    controller.move(pointer(66));
    controller.move(pointer(108, 8));
    expect(get(controller.placement)).toBeNull();
    controller.move(pointer(108));
    expect(get(controller.placement)).toMatchObject({ id: "v1", to: 1, offset: 44 });
    scrollFrame();
    expect(viewport.scrollTop).toBe(6);
    expect(get(controller.placement)).toMatchObject({ to: 2, offset: 50 });
    expect(moveTrack).not.toHaveBeenCalled();
    await controller.drop(pointer(108));
    await controller.drop(pointer(108));
    expect(moveTrack.mock.calls).toEqual([["v1", 2]]);
    expect(viewport.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(get(controller.placement)).toBeNull();
    expect(pending.size).toBe(0);
  });

  it("cancels without committing and releases capture and frames on teardown", async () => {
    const { controller, pointer, viewport, pending, moveTrack } = setup();
    controller.start(pointer(64), "v1");
    controller.move(pointer(108));
    await controller.cancel(pointer(108));
    expect(moveTrack).not.toHaveBeenCalled();
    expect(viewport.hasPointerCapture(7)).toBe(false);
    expect(get(controller.placement)).toBeNull();
    controller.start(pointer(64), "v1");
    controller.move(pointer(108));
    controller.destroy();
    await controller.drop(pointer(108));
    expect(viewport.hasPointerCapture(7)).toBe(false);
    expect(pending.size).toBe(0);
    expect(moveTrack).not.toHaveBeenCalled();
  });

  it("does not start a gesture when a locked lane blocks all destinations", () => {
    const { controller, pointer, viewport } = setup({ tracks: [video(1), video(2, true), video(3)] });
    controller.start(pointer(64), "v1");
    expect(viewport.setPointerCapture).not.toHaveBeenCalled();
  });

  it.each([false, true])("preserves keyboard focus and respects reduced motion (%s)", async (reducedMotion) => {
    const { controller, reorderTrack, grip, row, content, animate, motion } = setup({ reducedMotion });
    const bounds = vi.spyOn(content, "getBoundingClientRect").mockReturnValueOnce(new DOMRect(0, 32, 200, 32))
      .mockReturnValue(new DOMRect(0, 64, 200, 32));
    const event = new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true });
    Object.defineProperty(event, "currentTarget", { value: grip });
    await controller.keydown(event, "v1");
    expect(event.defaultPrevented).toBe(true);
    expect(reorderTrack.mock.calls).toEqual([["v1", 1]]);
    expect(document.activeElement).toBe(grip);
    expect(row.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(bounds).toHaveBeenCalledTimes(reducedMotion ? 0 : 2);
    expect(animate).toHaveBeenCalledTimes(reducedMotion ? 0 : 1);
    controller.destroy();
    expect(motion.cancel).toHaveBeenCalledTimes(reducedMotion ? 0 : 1);
  });
});

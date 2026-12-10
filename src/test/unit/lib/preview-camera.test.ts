import { clampPreviewPan, wheelPreview } from "#lib/preview-camera.ts";
import { describe, expect, it } from "vitest";

const camera = { x: 0, y: 0, zoom: 1 };
const viewport = { width: 900, height: 600 };
const frame = { width: 600, height: 400 };
const cursor = { x: 180, y: -100 };
const wheel = { deltaX: 0, deltaY: 40, deltaMode: 0, shiftKey: false, ctrlKey: false, metaKey: false };
const apply = (input: Partial<typeof wheel> = {}) => wheelPreview(camera, { ...wheel, ...input }, cursor, viewport, frame);

describe("preview wheel bindings", () => {
  it("pans vertically, accepts native horizontal deltas, and normalizes line scroll", () => {
    expect(apply()).toEqual({ x: 0, y: -40, zoom: 1 });
    expect(apply({ deltaX: 8, deltaY: 0 })).toEqual({ x: -8, y: 0, zoom: 1 });
    expect(apply({ deltaY: 2, deltaMode: 1 }).y).toBe(-32);
  });

  it("routes Shift scrolling horizontally without counting both wheel axes", () => {
    expect(apply({ shiftKey: true })).toEqual({ x: -40, y: 0, zoom: 1 });
    expect(apply({ deltaX: 12, shiftKey: true })).toEqual({ x: -12, y: 0, zoom: 1 });
  });

  it("zooms around the pointer with Ctrl or Command, including when Shift is held", () => {
    const next = apply({ deltaY: -100, ctrlKey: true });
    expect(next.zoom).toBeGreaterThan(1);
    expect(next.x + cursor.x * next.zoom).toBeCloseTo(cursor.x);
    expect(next.y + cursor.y * next.zoom).toBeCloseTo(cursor.y);
    expect(apply({ deltaY: -100, metaKey: true, shiftKey: true })).toEqual(next);
    expect(apply({ deltaY: 100, ctrlKey: true }).zoom).toBeLessThan(1);
  });

  it("limits zoom and keeps the frame reachable after panning", () => {
    expect(apply({ deltaY: -100_000, ctrlKey: true }).zoom).toBe(8);
    expect(apply({ deltaY: 100_000, ctrlKey: true }).zoom).toBe(0.25);
    expect(clampPreviewPan({ x: 2000, y: -2000, zoom: 1 }, viewport, frame)).toEqual({ x: 718, y: -468, zoom: 1 });
  });
});

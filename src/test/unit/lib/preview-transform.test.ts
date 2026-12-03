import { angleDelta, boxCenter, clipBounds, cornerPoint, moveBox, pointerAngle, resizeBox, rotatedBounds, rotatedCorner } from "$lib/preview-transform";
import { createAutomation, createClip, lerpAutomation } from "$lib/utils";
import { editTransform, sampleRotation, shouldRecordTransform } from "$lib/transform-automation";
import { describe, expect, it } from "vitest";

const box = { x: 100, y: 100, width: 200, height: 100 };

describe("preview transforms", () => {
  it("measures the transformed clip in output pixels, independent of preview size", () => {
    const clip = createClip<"image">({ type: "image", uuid: "source", title: "Still", duration: 5, videoSrc: "blob:still", dimensions: [320, 200] });
    clip.matrix[0].staticVal = 0.5;
    clip.matrix[4].staticVal = 40;
    clip.matrix[5].staticVal = -15;
    expect(clipBounds(clip, 0, 640, 480)).toEqual({ x: 280, y: 125, width: 160, height: 200 });
  });

  it("snaps two axes independently when translating toward an output corner", () => {
    const result = moveBox(box, { x: -96, y: -95 }, 640, 480, 1);
    expect(result.box).toEqual({ ...box, x: 0, y: 0 });
    expect(result.guides).toEqual([
      { axis: "x", at: 0, opacity: 1, snapped: true },
      { axis: "y", at: 0, opacity: 1, snapped: true },
    ]);
  });

  it("fades guides near the center and bases the snap threshold on screen pixels", () => {
    const input = { ...box, x: 208, y: 190 };
    const fullSize = moveBox(input, { x: 0, y: 0 }, 640, 480, 1);
    const zoomedOut = moveBox(input, { x: 0, y: 0 }, 640, 480, 0.5);
    expect(fullSize.guides[0]).toEqual({ axis: "x", at: 320, opacity: 0.52, snapped: false });
    expect(fullSize.box.x).toBe(208);
    expect(zoomedOut.box.x).toBe(220);
    expect(moveBox(input, { x: 0, y: 0 }, 640, 480, 0.5, false).box.x).toBe(208);
  });

  it("keeps the opposite corner fixed and preserves aspect ratio when resizing", () => {
    const result = resizeBox(box, "nw", { x: -96, y: -50 }, 600, 400, 1);
    expect(result.box).toEqual({ x: 0, y: 50, width: 300, height: 150 });
    expect(cornerPoint(result.box, "se")).toEqual(cornerPoint(box, "se"));
    expect(result.guides).toContainEqual({ axis: "x", at: 0, opacity: 1, snapped: true });
  });

  it("lets an unlocked corner change width without changing height", () => {
    const result = resizeBox(box, "se", { x: 50, y: 0 }, 640, 480, 1, false, { locked: false });
    expect(result.box).toEqual({ ...box, width: 250 });
  });

  it("resizes a rotated clip in local axes and keeps the opposite corner anchored", () => {
    const rotation = 90;
    const result = resizeBox(box, "se", { x: 0, y: 50 }, 640, 480, 1, false, { rotation, locked: false });
    expect(result.box.width).toBeCloseTo(250);
    expect(result.box.height).toBeCloseTo(100);
    const before = rotatedCorner(box, "nw", rotation);
    const after = rotatedCorner(result.box, "nw", rotation);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(rotatedBounds(box, rotation).width).toBeCloseTo(box.height);
  });

  it("snaps an unlocked resize to both output edges", () => {
    const result = resizeBox(box, "nw", { x: -96, y: -95 }, 640, 480, 1, true, { locked: false });
    expect(result.box).toEqual({ x: 0, y: 0, width: 300, height: 200 });
    expect(result.guides.every(({ snapped }) => snapped)).toBe(true);
  });

  it("resizes freely around the center without moving it", () => {
    const result = resizeBox(box, "se", { x: 25, y: 10 }, 640, 480, 1, false, { centered: true, locked: false });
    expect(result.box).toEqual({ x: 75, y: 90, width: 250, height: 120 });
    expect(boxCenter(result.box)).toEqual(boxCenter(box));
  });

  it("composes centered and aspect-locked resizing on a rotated clip", () => {
    const result = resizeBox(box, "se", { x: -25, y: 50 }, 640, 480, 1, false, { rotation: 90, centered: true, locked: true });
    expect(boxCenter(result.box)).toEqual(boxCenter(box));
    expect(result.box.width).toBeCloseTo(300);
    expect(result.box.height).toBeCloseTo(150);
  });

  it("still snaps a centered resize to the output edge", () => {
    const result = resizeBox(box, "nw", { x: -97, y: 0 }, 640, 480, 1, true, { centered: true, locked: false });
    expect(result.box).toEqual({ x: 0, y: 100, width: 400, height: 100 });
    expect(boxCenter(result.box)).toEqual(boxCenter(box));
  });

  it("tracks clockwise rotation around the pivot without jumping across 180 degrees", () => {
    const center = { x: 50, y: 50 };
    expect(pointerAngle(center, { x: 50, y: 60 })).toBe(90);
    expect(angleDelta(179, -179)).toBe(2);
    expect(angleDelta(-179, 179)).toBe(-2);
  });

  it("only records preview keys for the clip with an open graph when key drags are enabled", () => {
    expect(shouldRecordTransform("clip", null, true)).toBe(false);
    expect(shouldRecordTransform("clip", "other", true)).toBe(false);
    expect(shouldRecordTransform("clip", "clip", false)).toBe(false);
    expect(shouldRecordTransform("clip", "clip", true)).toBe(true);
  });

  it("records and samples animated rotation while retaining the original rotation at the endpoints", () => {
    const clip = createClip<"image">({ type: "image", uuid: "still", title: "Still", duration: 8, videoSrc: "blob:still", dimensions: [320, 200] }, { offset: 5 });
    clip.rotation = editTransform(createAutomation<"rotation">("rotation", 8, { initial: 0 }), 4, 90, true);
    expect(sampleRotation(clip, 5)).toBe(0);
    expect(sampleRotation(clip, 7)).toBe(45);
    expect(sampleRotation(clip, 9)).toBe(90);
    expect(sampleRotation(clip, 13)).toBe(0);
  });

  it("adjusts the entire animation without creating or moving keys when recording is off", () => {
    const scale = createAutomation<"scale">("scale", 8);
    scale.curves = [[0, 1], [1, 3]];
    const adjusted = editTransform(scale, 4, 4, false);
    expect(adjusted.curves).toEqual([[0, 2], [1, 6]]);
    expect(lerpAutomation(adjusted, 0, 4)).toBe(4);
  });

  it("extends the automation window to an outlying playhead without moving the original keys", () => {
    const pos = createAutomation<"position">("position", 4);
    pos.offset = 2;
    pos.curves = [[0, 10], [1, 30]];
    const extended = editTransform(pos, 10, 50, true);
    expect(lerpAutomation(extended, 0, 2)).toBe(10);
    expect(lerpAutomation(extended, 0, 6)).toBe(30);
    expect(lerpAutomation(extended, 0, 10)).toBe(50);
  });

  it("adds or replaces a playhead key without discarding other automation", () => {
    const position = createAutomation<"position">("position", 8);
    position.offset = 2;
    position.curves = [[0, 0], [1, 100]];
    const inserted = editTransform(position, 6, 75, true);
    expect(position.curves).toEqual([[0, 0], [1, 100]]);
    expect(inserted.curves).toEqual([[0, 0], [0.5, 75], [1, 100]]);
    expect(lerpAutomation(inserted, 10, 16)).toBe(75);
    expect(editTransform(inserted, 6, 60, true).curves).toEqual([[0, 0], [0.5, 60], [1, 100]]);
    const scale = createAutomation<"scale">("scale", 8);
    expect(editTransform(scale, 6, 2, false)).toMatchObject({ staticVal: 2, curves: [] });
  });
});

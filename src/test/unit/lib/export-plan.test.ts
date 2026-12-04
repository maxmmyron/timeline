import { describe, expect, it } from "vitest";
import { sampleClipFrame } from "$lib/clip-frame";
import { createEffect } from "$lib/effects";
import { outputFrameCount, planExport } from "$lib/export-plan";
import { createAutomation, createClip } from "$lib/utils";

function still() {
  return createClip<"image">({ type: "image", uuid: "image", title: "Still", videoSrc: "blob:still", dimensions: [640, 480], duration: 5 }, { offset: 2 });
}

function audio() {
  return createClip<"audio">({ type: "audio", uuid: "audio", title: "Tone", audioSrc: "blob:tone", duration: 10 }, { offset: 3, start: 2, end: 1 });
}

describe("export planning", () => {
  it("includes a final partial frame without adding a frame at exact boundaries", () => {
    expect(outputFrameCount(10)).toBe(300);
    expect(outputFrameCount(10, 60)).toBe(600);
    expect(outputFrameCount(1, 12.5)).toBe(13);
    expect(outputFrameCount(2)).toBe(60);
    expect(outputFrameCount(2 + Number.EPSILON * 4)).toBe(60);
    expect(outputFrameCount(2.01)).toBe(61);
    expect(outputFrameCount(0.001)).toBe(1);
  });
  it("rejects empty timelines, invalid output sizes and missing node sources", () => {
    expect(() => planExport([], 1920, 1080, 1)).toThrow("Add a clip");
    expect(() => planExport([still()], 1921, 1080, 1)).toThrow("resolution");
    const image = still();
    image.outputNode.outputs.set({ src: "" });
    expect(() => planExport([image], 1920, 1080, 1)).toThrow("no output source");
  });

  it("validates frame rate and snapshots explicit format and interpolation settings", () => {
    const settings = { format: "mp4", fps: 29.97, interpolate: false } as const;
    expect(planExport([still()], 1920, 1080, 1, settings)).toMatchObject(settings);
    for (const fps of [0, 121, Infinity, NaN]) {
      expect(() => planExport([still()], 1920, 1080, 1, { ...settings, fps })).toThrow("frame rate");
    }
  });

  it("snapshots the ordered timeline and uses the last trimmed end across both tracks", () => {
    const high = still();
    high.timelineZ = 5;
    const low = still();
    low.timelineZ = 1;
    const sound = audio();
    sound.timelineZ = 2;
    const plan = planExport([high, low, sound], 1280, 720, 0.5);
    expect(plan).toMatchObject({ width: 1280, height: 720, duration: 10, volume: 0.5 });
    expect(plan.clips.map(({ clip }) => clip.uuid)).toEqual([sound.uuid, low.uuid, high.uuid]);
    expect(plan.clips[1]).toMatchObject({ src: "blob:still", clip: { offset: 2 } });
    expect(plan.clips[1].clip).not.toHaveProperty("outputNode");
    low.matrix[0].staticVal = 99;
    expect(sampleClipFrame(plan.clips[1].clip, 4, 1)).toMatchObject({ scaleX: 1 });
  });
});

describe("shared preview and export frame sampling", () => {
  it("samples position, scale, rotation and ordered visual effects, omitting bypassed filters", () => {
    const clip = still();
    clip.matrix[4].curves = [[0, 0], [1, 100]];
    clip.matrix[0].staticVal = 0.5;
    clip.rotation = createAutomation<"rotation">("rotation", 5, { initial: 60 });
    const blur = createEffect("blur");
    const distort = createEffect("distort");
    clip.effects = [distort, { ...blur, enabled: false }, createEffect("fade-out")];
    expect(sampleClipFrame(clip, 1, 1)).toBeNull();
    expect(sampleClipFrame(clip, 7, 1)).toBeNull();
    const sample = sampleClipFrame(clip, 4.5, 1);
    expect(sample).toMatchObject({ kind: "visual", x: 50, scaleX: 0.5, rotation: 60 });
    expect(sample?.effects.map(({ kind }) => kind)).toEqual(["distort", "fade-out"]);
  });

  it("samples the correct trimmed audio time, pan, gain and bitcrush", () => {
    const clip = audio();
    clip.volume.staticVal = 0.5;
    clip.pan = -0.3;
    clip.effects = [createEffect("bitcrush")];
    expect(sampleClipFrame(clip, 5, 0.5)).toMatchObject({
      kind: "audio", sourceTime: 4, gain: 0.25, pan: -0.3, effects: [{ kind: "bitcrush" }],
    });
  });
});

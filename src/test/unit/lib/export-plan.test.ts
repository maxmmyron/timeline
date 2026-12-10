import { describe, expect, it } from "vitest";
import { isStaticStill, sampleClipFrame } from "#lib/clip-frame.ts";
import { getTimelineEnd } from "#lib/clip-timing.ts";
import { clipsInRenderOrder, DEFAULT_TRACKS } from "#lib/timeline-tracks.ts";
import { createEffect } from "#lib/effects.ts";
import { outputFrameCount, planExport } from "#lib/export-plan.ts";
import { createClip } from "#lib/utils.ts";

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
  it("rejects empty timelines, invalid output sizes and missing media sources", () => {
    expect(() => planExport([], 1920, 1080, 1)).toThrow("Add a clip");
    expect(() => planExport([still()], 1921, 1080, 1)).toThrow("resolution");
    const image = still();
    image.media.videoSrc = "";
    expect(() => planExport([image], 1920, 1080, 1)).toThrow("no output source");
  });

  it("uses the audio URL for companion audio and the video URL for picture", () => {
    const media: App.VideoMedia = {
      type: "video", uuid: "video", title: "Video", duration: 2, dimensions: [640, 480],
      videoSrc: "blob:picture", audioSrc: "blob:sound",
    };
    const picture = createClip<"video">(media, { offset: 0 });
    const sound = createClip<"audio">({ ...media, type: "audio" }, { offset: 0 });
    const plan = planExport([picture, sound], 640, 480, 1);
    expect(plan.clips.map(({ clip, src }) => [clip.type, src])).toEqual([
      ["audio", "blob:sound"], ["video", "blob:picture"],
    ]);
  });

  it("validates frame rate and snapshots explicit format and interpolation settings", () => {
    const settings = { format: "mp4", fps: 29.97, interpolate: false } as const;
    expect(planExport([still()], 1920, 1080, 1, settings)).toMatchObject(settings);
    for (const fps of [0, 121, Infinity, NaN]) {
      expect(() => planExport([still()], 1920, 1080, 1, { ...settings, fps })).toThrow("frame rate");
    }
  });

  it("shares output ordering with Preview but gets the end from all nonempty clips", () => {
    const tracks = [
      { ...DEFAULT_TRACKS[0], locked: true },
      { ...DEFAULT_TRACKS[0], id: "hidden-video", enabled: false },
      { ...DEFAULT_TRACKS[1], enabled: false },
    ];
    const image = still();
    const hidden = { ...still(), trackId: "hidden-video", offset: 20 };
    const muted = { ...audio(), offset: 25 };
    const empty = { ...still(), offset: 100, end: 5 };
    const clips = [hidden, muted, image, empty];
    const plan = planExport(clips, 1280, 720, 1, { format: "auto", fps: 29.97, interpolate: true }, tracks);
    expect(plan.duration).toBe(getTimelineEnd(clips));
    expect(plan.duration).toBe(32);
    expect(outputFrameCount(plan.duration, plan.fps)).toBe(960);
    expect(clipsInRenderOrder([hidden, muted, image], tracks)).toEqual([image]);
    expect(plan.clips.map(({ clip }) => clip.uuid)).toEqual([image.uuid]);
    expect(sampleClipFrame(plan.clips[0].clip, 10, 1)).toBeNull();
  });

  it("reports invalid clip timing even on disabled tracks", () => {
    const tracks = DEFAULT_TRACKS.map((track) => ({ ...track, enabled: false }));
    for (const invalid of [{ offset: -1 }, { start: NaN }, { end: Infinity }, { media: { ...still().media, duration: -1 } }]) {
      expect(() => planExport([{ ...still(), ...invalid }], 1280, 720, 1, undefined, tracks)).toThrow("Check the timing of “Still”");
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
    expect(structuredClone(plan)).toEqual(plan);
    low.transform.scaleX.staticVal = 99;
    low.transform.rotation.curves.push([0, 90]);
    expect(sampleClipFrame(plan.clips[1].clip, 4, 1)).toMatchObject({ scaleX: 1, rotation: 0 });
  });
});

describe("export still caching", () => {
  it("allows constant transforms and bypassed effects but rejects changing rotation or enabled effects", () => {
    const clip = still();
    clip.transform.rotation.curves = [[0, 45], [1, 45]];
    const fade = { ...createEffect("fade-in"), enabled: false };
    clip.effects = [createEffect("blur"), fade];
    expect(isStaticStill(clip)).toBe(true);
    clip.transform.rotation.curves[1][1] = 90;
    expect(isStaticStill(clip)).toBe(false);
    clip.transform.rotation.curves[1][1] = 45;
    fade.enabled = true;
    expect(isStaticStill(clip)).toBe(false);
  });
});

describe("shared preview and export frame sampling", () => {
  it("samples position, scale, rotation and ordered visual effects, omitting bypassed filters", () => {
    const clip = still();
    clip.transform.x.curves = [[0, 0], [1, 100]];
    clip.transform.y.staticVal = -20;
    clip.transform.scaleX.staticVal = 0.5;
    clip.transform.scaleY.curves = [[0, 1], [1, 2]];
    clip.transform.rotation.curves = [[0, 30], [1, 90]];
    const blur = createEffect("blur");
    const distort = createEffect("distort");
    clip.effects = [distort, { ...blur, enabled: false }, createEffect("fade-out")];
    expect(sampleClipFrame(clip, 1, 1)).toBeNull();
    expect(sampleClipFrame(clip, 7, 1)).toBeNull();
    const sample = sampleClipFrame(clip, 4.5, 1);
    expect(sample).toMatchObject({ kind: "visual", x: 50, y: -20, scaleX: 0.5, scaleY: 1.5, rotation: 60 });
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

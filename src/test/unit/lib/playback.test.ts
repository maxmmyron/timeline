import { advancePlaybackTime, createPlaybackSync } from "#lib/playback.ts";
import { clipProgress, getClipEndPos, getClipSourceBounds, getClipSourceTime } from "#lib/clip-timing.ts";
import { createClip } from "#lib/utils.ts";
import { describe, expect, it, vi } from "vitest";

function mockMedia(kind: "audio" | "video", initialTime = 0) {
  const element = document.createElement(kind);
  let paused = true;
  let readyState = 1;
  let seeking = false;
  Object.defineProperties(element, {
    paused: { get: () => paused },
    readyState: { get: () => readyState },
    seeking: { get: () => seeking },
  });
  element.currentTime = initialTime;
  vi.spyOn(element, "play").mockImplementation(async () => { paused = false; });
  vi.spyOn(element, "pause").mockImplementation(() => { paused = true; });
  return {
    element,
    setReadyState: (state: number) => { readyState = state; },
    setSeeking: (state: boolean) => { seeking = state; },
  };
}

const src = "blob:media";
const audioClip = () => createClip<"audio">({ type: "audio", duration: 10, uuid: "audio", title: "Audio", audioSrc: src }, { offset: 5, start: 2, end: 1 });
const videoClip = () => createClip<"video">({ type: "video", duration: 10, uuid: "video", title: "Video", audioSrc: src, videoSrc: src, dimensions: [640, 480] }, { offset: 5, start: 2, end: 1 });

it("treats a decimal trim's exact end as exclusive on a different frame grid", () => {
  const base = videoClip();
  const clip = { ...base, media: { ...base.media, duration: 0.3 }, offset: 0.1, start: 0.05, end: 0.05 };
  expect(getClipSourceTime(clip, 2 / 20)).toBe(0.05);
  expect(getClipSourceTime(clip, 5 / 20)).toBeCloseTo(0.2);
  expect(getClipSourceTime(clip, 6 / 20)).toBeNull();
});

it("shares trimmed clip bounds across source mapping, progress and timeline gaps", () => {
  const first = { media: { duration: 0.5 }, offset: 0.1 + 0.2, start: 0.1, end: 0.2 };
  const second = { media: { duration: 0.4 }, offset: 0.7, start: 0.1, end: 0.1 };
  expect(getClipSourceTime(first, 0.3)).toBe(0.1);
  expect(getClipEndPos(first)).toBeCloseTo(0.5);
  expect(getClipSourceTime(first, 0.5)).toBeNull();
  expect(getClipSourceTime(second, 0.6)).toBeNull();
  expect(getClipSourceTime(second, 0.7)).toBe(0.1);
  expect(clipProgress(first, 0.4)).toBeCloseTo(0.5);
  expect(clipProgress(first, 0.6)).toBe(1);
  const decoded = getClipSourceBounds(first, 1.25);
  expect(decoded.start).toBeCloseTo(1.35);
  expect(decoded.end).toBeCloseTo(1.55);
  const empty = { ...first, start: 0.4 };
  expect(getClipSourceTime(empty, empty.offset)).toBeNull();
  expect(clipProgress(empty, 0.6)).toBe(0);
});

describe("timeline looping", () => {
  it("runs past the project end when looping is off", () => {
    expect(advancePlaybackTime(9.75, 0.5, false, 10)).toBe(10.25);
  });

  it("wraps and preserves the extra frame time only for a nonempty project", () => {
    expect(advancePlaybackTime(9.75, 0.5, true, 10)).toBe(0.25);
    expect(advancePlaybackTime(9.75, 0.5, true, 0)).toBe(10.25);
  });
});

describe("timeline scrubbing", () => {
  it("lets an in-flight video seek finish, then takes only the latest position", () => {
    const clip = videoClip();
    const { element, setSeeking } = mockMedia("video");
    const sync = createPlaybackSync();
    const scrub = (at: number) => sync(element, src, clip, getClipSourceTime(clip, at), true, { scrubbing: true });

    scrub(7);
    expect(element.currentTime).toBe(4);
    setSeeking(true);
    scrub(8);
    scrub(6);
    expect(element.currentTime).toBe(4);

    setSeeking(false);
    scrub(6); // The seeked handler reads the latest position, including backward drags.
    expect(element.currentTime).toBe(3);
    expect(element.play).not.toHaveBeenCalled();
  });

  it("seeks to the exact release position even if the decoder is busy", () => {
    const clip = videoClip();
    const { element, setSeeking } = mockMedia("video", 3);
    const sync = createPlaybackSync();
    const sourceTime = getClipSourceTime(clip, 9.25);
    setSeeking(true);
    sync(element, src, clip, sourceTime, true, { scrubbing: true });
    expect(element.currentTime).toBe(3);
    sync(element, src, clip, sourceTime, true);
    expect(element.currentTime).toBe(6.25);
  });
});

for (const [kind, newClip] of [["audio", audioClip], ["video", videoClip]] as const) {
  describe(`${kind} preview playback`, () => {
    it("maps the playhead to the trimmed source interval", () => {
      const clip = newClip();
      expect(getClipSourceTime(clip, 4)).toBeNull();
      expect(getClipSourceTime(clip, 5)).toBe(2);
      expect(getClipSourceTime(clip, 8)).toBe(5);
      expect(getClipSourceTime(clip, 12)).toBeNull();
    });

    it("resyncs trim changes without seeking on every playback update", () => {
      const clip = newClip();
      const { element } = mockMedia(kind);
      const sync = createPlaybackSync();
      const update = (time: number) => sync(element, src, clip, getClipSourceTime(clip, time), false);
      update(7);
      expect(element.currentTime).toBe(4);
      expect(element.play).toHaveBeenCalledTimes(1);
      update(8);
      expect(element.currentTime).toBe(4);
      clip.start = 3;
      update(8);
      expect(element.currentTime).toBe(6);
      clip.end = 3;
      update(8.5);
      expect(element.currentTime).toBe(6.5);
      update(9);
      expect(element.pause).toHaveBeenCalledTimes(1);
    });

    it("seeks backward at a loop boundary even when the clip stays active", () => {
      const clip = newClip();
      const { element } = mockMedia(kind);
      const sync = createPlaybackSync();
      sync(element, src, clip, getClipSourceTime(clip, 11.75), false);
      expect(element.currentTime).toBe(8.75);
      sync(element, src, clip, getClipSourceTime(clip, 5.25), false);
      expect(element.currentTime).toBe(2.25);
    });

    it("seeks a remounted preview element when metadata becomes available", () => {
      const clip = newClip();
      const { element, setReadyState } = mockMedia(kind);
      const sync = createPlaybackSync();
      setReadyState(0);
      const sourceTime = getClipSourceTime(clip, 8);
      sync(element, src, clip, sourceTime, true);
      expect(element.currentTime).toBe(0);
      setReadyState(1);
      sync(element, src, clip, sourceTime, true, { metadataLoaded: true });
      expect(element.currentTime).toBe(5);
      expect(element.play).not.toHaveBeenCalled();
      sync(element, src, clip, sourceTime, false);
      expect(element.play).toHaveBeenCalledTimes(1);
    });
  });
}

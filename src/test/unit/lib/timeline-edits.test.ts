import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import { createEffect, sampleEffects } from "$lib/effects";
import { getClipSourceTime } from "$lib/playback";
import { audioClips, selected, videoClips } from "$lib/stores";
import { deleteSelectedClip, duplicateSelectedClip, getClipBoundary, splitClip, splitTimelineClip, toggleClipSelection } from "$lib/timeline-edits";
import { createClip, getClipDuration, lerpAutomation } from "$lib/utils";

const makeVideo = () => createClip<"video">({
  type: "video", title: "Sample", uuid: "sample", duration: 10, dimensions: [320, 240], audioSrc: "blob:sample", videoSrc: "blob:sample",
}, { offset: 4, start: 2, end: 1 });

const makeAudio = () => createClip<"audio">({ type: "audio", title: "Audio", uuid: "audio", duration: 10, audioSrc: "blob:audio" }, { offset: 0 });

afterEach(() => {
  videoClips.set([]);
  audioClips.set([]);
  selected.set(null);
});

describe("timeline slicing", () => {
  it("rejects cuts outside or at the clip boundaries", () => {
    const clip = makeVideo();
    for (const at of [3, 4, 11, 12, NaN]) expect(splitClip(clip, at)).toBeNull();
  });

  it("preserves source timing and transform/effect values on both sides of a cut", () => {
    const clip = makeVideo();
    clip.matrix[4].curves = [[0, 0], [1, 100]];
    clip.effects = [createEffect("fade-in")];
    const [left, right] = splitClip(clip, 5)!;
    expect(left.uuid).toBe(clip.uuid);
    expect(right.uuid).not.toBe(left.uuid);
    expect([getClipDuration(left), getClipDuration(right)]).toEqual([1, 6]);
    expect(getClipSourceTime(left, 4.5)).toBe(2.5);
    expect(getClipSourceTime(right, 5)).toBe(3);
    expect(lerpAutomation(right.matrix[4], right.offset, 7)).toBeCloseTo(lerpAutomation(clip.matrix[4], clip.offset, 7));
    expect(right.matrix[4].curves).not.toBe(left.matrix[4].curves);
    expect(sampleEffects(left.effects!, 0.75)[0].amount).toBeCloseTo(sampleEffects(clip.effects, 0.75 / 7)[0].amount);
    expect(sampleEffects(right.effects!, 0.1)[0].amount).toBeCloseTo(sampleEffects(clip.effects, 1.6 / 7)[0].amount);
    expect(right.effects![0].points).not.toBe(left.effects![0].points);
  });

  it("makes independently trimmable still-image pieces", () => {
    const clip = createClip<"image">({ type: "image", title: "Still", uuid: "still", duration: 10, dimensions: [320, 240], videoSrc: "blob:still" }, { offset: 0 });
    const [left, right] = splitClip(clip, 3)!;
    expect([left.media.duration, right.media.duration, right.start, right.end]).toEqual([3, 7, 0, 0]);
    expect(right.media).not.toBe(left.media);
  });

  it("splits the correct track in place and selects the right-hand audio clip", () => {
    const other = makeAudio();
    const clip = makeAudio();
    audioClips.set([clip, other]);
    expect(splitTimelineClip(clip, 4)).toBe(true);
    const [left, right, last] = get(audioClips);
    expect(last).toBe(other);
    expect(left.uuid).toBe(clip.uuid);
    expect(get(selected)).toEqual([right.uuid, "audio"]);
  });
});

describe("timeline selection shortcuts", () => {
  it("jumps to the closest start or end across tracks and skips the current boundary", () => {
    const clips = [makeVideo(), makeAudio()];
    expect(getClipBoundary(clips, 4, 1)).toBe(10);
    expect(getClipBoundary(clips, 10, -1)).toBe(4);
    expect(getClipBoundary(clips, 0, -1)).toBeUndefined();
  });

  it("duplicates in the same track after the original and selects the copy", () => {
    const clip = makeVideo();
    clip.effects = [createEffect("blur")];
    clip.matrix[4].curves = [[0, 4], [1, 20]];
    videoClips.set([clip]);
    selected.set([clip.uuid, clip.type]);
    duplicateSelectedClip();
    const [original, copy] = get(videoClips);
    expect(original).toBe(clip);
    expect(copy).toMatchObject({ offset: 11, start: 2, end: 1 });
    expect(copy.uuid).not.toBe(clip.uuid);
    expect(copy.effects?.[0].points).not.toBe(clip.effects[0].points);
    expect(copy.matrix[4].curves).toEqual(clip.matrix[4].curves);
    expect(copy.matrix[4].curves).not.toBe(clip.matrix[4].curves);
    expect(get(selected)).toEqual([copy.uuid, "video"]);
  });
  it("toggles off only when the selected clip is clicked again", () => {
    const clip = makeVideo();
    expect(toggleClipSelection(undefined, clip)).toEqual([clip.uuid, "video"]);
    expect(toggleClipSelection("other", clip)).toEqual([clip.uuid, "video"]);
    expect(toggleClipSelection(clip.uuid, clip)).toBeNull();
  });

  it.each(["Backspace", "Delete"])("removes a selected clip with %s but leaves inputs alone", (key) => {
    const clip = makeVideo();
    videoClips.set([clip]);
    selected.set([clip.uuid, clip.type]);
    const input = document.createElement("input");
    input.addEventListener("keydown", deleteSelectedClip);
    const typed = new KeyboardEvent("keydown", { key, cancelable: true });
    expect(input.dispatchEvent(typed)).toBe(true);
    expect(get(videoClips)).toEqual([clip]);
    const shortcut = new KeyboardEvent("keydown", { key, cancelable: true });
    deleteSelectedClip(shortcut);
    expect(shortcut.defaultPrevented).toBe(true);
    expect(get(videoClips)).toEqual([]);
    expect(get(selected)).toBeNull();
  });
});

import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import { createEffect, sampleEffects } from "#lib/effects.ts";
import { getClipDuration, getClipSourceTime } from "#lib/clip-timing.ts";
import { audioClips, selected, time, timelineTracks, trackTargets, videoClips } from "#lib/stores.ts";
import { addMediaToTimeline, deleteSelectedClip, duplicateSelectedClip, getClipBoundary, removeTimelineClipsUsingMedia, splitClip, splitTimelineClip, toggleClipSelection, updateTimelineClip } from "#lib/timeline-edits.ts";
import { DEFAULT_TRACKS, DEFAULT_TRACK_TARGETS } from "#lib/timeline-tracks.ts";
import { addTrack, moveClipToTrack, toggleTrack } from "#lib/track-edits.ts";
import { sampleTransform } from "#lib/transform-automation.ts";
import { createClip } from "#lib/utils.ts";

const makeVideo = () => createClip<"video">({
  type: "video", title: "Sample", uuid: "sample", duration: 10, dimensions: [320, 240], audioSrc: "blob:sample", videoSrc: "blob:sample",
}, { offset: 4, start: 2, end: 1 });

const makeAudio = () => createClip<"audio">({ type: "audio", title: "Audio", uuid: "audio", duration: 10, audioSrc: "blob:audio" }, { offset: 0 });

afterEach(() => {
  videoClips.set([]);
  audioClips.set([]);
  selected.set(null);
  time.set(0);
  timelineTracks.set([...DEFAULT_TRACKS]);
  trackTargets.set({ ...DEFAULT_TRACK_TARGETS });
});

describe("timeline slicing", () => {
  it("rejects cuts outside or at the clip boundaries", () => {
    const clip = makeVideo();
    for (const at of [3, 4, 11, 12, NaN]) expect(splitClip(clip, at)).toBeNull();
  });

  it("preserves source timing and transform/effect values on both sides of a cut", () => {
    const clip = makeVideo();
    clip.transform.x.curves = [[0, 0], [1, 100]];
    clip.transform.rotation.offset = 0.5;
    clip.transform.rotation.curves = [[0, 0], [1, 180]];
    clip.effects = [createEffect("fade-in")];
    const [left, right] = splitClip(clip, 5)!;
    expect(left.uuid).toBe(clip.uuid);
    expect(right.uuid).not.toBe(left.uuid);
    expect([getClipDuration(left), getClipDuration(right)]).toEqual([1, 6]);
    expect(getClipSourceTime(left, 4.5)).toBe(2.5);
    expect(getClipSourceTime(right, 5)).toBe(3);
    expect(sampleTransform(left, 4.75)).toEqual(sampleTransform(clip, 4.75));
    expect(sampleTransform(right, 7)).toEqual(sampleTransform(clip, 7));
    expect(right.transform.x.curves).not.toBe(left.transform.x.curves);
    expect(right.transform.rotation.curves).not.toBe(left.transform.rotation.curves);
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

describe("guarded timeline edits", () => {
  it("reads the latest clip and preserves other fields when applying a stale gesture", () => {
    const clip = makeVideo();
    const other = makeVideo();
    videoClips.set([clip, other]);
    expect(updateTimelineClip(clip, (current) => ({ ...current, start: 3 }))).toBe(true);
    expect(updateTimelineClip(clip, (current) => ({ ...current, offset: 5 }))).toBe(true);
    expect(clip).toMatchObject({ offset: 4, start: 2 });
    expect(get(videoClips)[0]).toMatchObject({ offset: 5, start: 3 });
    expect(get(videoClips)[1]).toBe(other);
    expect(splitTimelineClip(clip, 5.5)).toBe(true);
    expect(get(videoClips)[1]).toMatchObject({ offset: 5.5, start: 3.5 });
  });

  it("rejects updates, cuts and duplicates after a stale clip moves to a locked track", () => {
    const clip = makeVideo();
    videoClips.set([clip]);
    const track = addTrack("video");
    expect(moveClipToTrack(clip, track.id)).toBe(true);
    toggleTrack(track.id, "locked");
    const selection: [string, App.MediaType] = [clip.uuid, clip.type];
    selected.set(selection);
    const before = get(videoClips);
    expect(updateTimelineClip(clip, () => { throw new Error("Must not edit a locked clip"); })).toBe(false);
    expect(splitTimelineClip(clip, 6)).toBe(false);
    duplicateSelectedClip();
    deleteSelectedClip(new KeyboardEvent("keydown", { key: "Delete", cancelable: true }));
    expect(get(videoClips)).toBe(before);
    expect(get(selected)).toBe(selection);
  });

  it("does not write or change selection for a missing clip", () => {
    const clip = makeAudio();
    const before = get(audioClips);
    const selection: [string, App.MediaType] = [clip.uuid, clip.type];
    selected.set(selection);
    expect(splitTimelineClip(clip, 3)).toBe(false);
    expect(updateTimelineClip(clip, (current) => ({ ...current, pan: 1 }))).toBe(false);
    expect(get(audioClips)).toBe(before);
    expect(get(selected)).toBe(selection);
  });

  it("adds both parts of a video import only when both targets are editable", () => {
    const source = makeVideo().media;
    const video = addTrack("video");
    const audio = addTrack("audio");
    const other = makeAudio();
    audioClips.set([other]);
    selected.set([other.uuid, other.type]);
    time.set(3);
    toggleTrack(audio.id, "locked");
    expect(addMediaToTimeline(source)).toBe(false);
    expect(get(videoClips)).toEqual([]);
    expect(get(audioClips)).toEqual([other]);
    expect(get(selected)).toEqual([other.uuid, other.type]);
    toggleTrack(audio.id, "locked");
    expect(addMediaToTimeline(source)).toBe(true);
    const [clip] = get(videoClips);
    expect(clip).toMatchObject({ offset: 3, trackId: video.id });
    expect(get(audioClips)[1]).toMatchObject({ offset: 3, trackId: audio.id, media: { uuid: source.uuid } });
    expect(get(selected)).toEqual([clip.uuid, "video"]);
  });

  it("does not partially remove a source that is used on a locked track", () => {
    const source = makeVideo().media;
    addMediaToTimeline(source);
    const other = makeAudio();
    audioClips.update((clips) => [...clips, other]);
    const video = get(videoClips), audio = get(audioClips), selection = get(selected);
    toggleTrack(DEFAULT_TRACK_TARGETS.audio, "locked");
    expect(removeTimelineClipsUsingMedia(source.uuid)).toBe(false);
    expect(get(videoClips)).toBe(video);
    expect(get(audioClips)).toBe(audio);
    expect(get(selected)).toBe(selection);
    toggleTrack(DEFAULT_TRACK_TARGETS.audio, "locked");
    expect(removeTimelineClipsUsingMedia(source.uuid)).toBe(true);
    expect(get(videoClips)).toEqual([]);
    expect(get(audioClips)).toEqual([other]);
    expect(get(selected)).toBeNull();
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
    clip.lockAspectRatio = false;
    clip.transform.x.curves = [[0, 4], [1, 20]];
    clip.transform.rotation.curves = [[0, 45], [1, 90]];
    videoClips.set([clip]);
    selected.set([clip.uuid, clip.type]);
    duplicateSelectedClip();
    const [original, copy] = get(videoClips);
    expect(original).toBe(clip);
    expect(copy).toMatchObject({ offset: 11, start: 2, end: 1, lockAspectRatio: false });
    expect(copy.uuid).not.toBe(clip.uuid);
    expect(copy.effects?.[0].points).not.toBe(clip.effects[0].points);
    expect(copy.transform).not.toBe(clip.transform);
    for (const channel of ["x", "y", "scaleX", "scaleY", "rotation"] as const) {
      const source = clip.transform[channel];
      const clone = copy.transform[channel];
      expect(clone.uuid).not.toBe(source.uuid);
      expect(clone).toEqual({ ...source, uuid: clone.uuid });
      expect(clone.curves).not.toBe(source.curves);

    }
    expect(sampleTransform(copy, copy.offset + 2)).toEqual(sampleTransform(clip, clip.offset + 2));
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

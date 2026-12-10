import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import { planExport } from "#lib/export-plan.ts";
import { audioClips, selected, timelineTracks, trackTargets, videoClips } from "#lib/stores.ts";
import { deleteSelectedClip, duplicateClip, duplicateSelectedClip, splitClip, splitTimelineClip } from "#lib/timeline-edits.ts";
import { clipsInPaintOrder, clipsOnEnabledTracks, DEFAULT_TRACKS, DEFAULT_TRACK_TARGETS } from "#lib/timeline-tracks.ts";
import { addTrack, moveClipToTrack, moveTrack, removeTrack, reorderTrack, targetTrack, toggleTrack, trackOrderAt } from "#lib/track-edits.ts";
import { createClip } from "#lib/utils.ts";

const image = () => createClip<"image">({ type: "image", title: "Still", uuid: "image", duration: 5, dimensions: [32, 24], videoSrc: "blob:image" }, { offset: 1 });
const audio = () => createClip<"audio">({ type: "audio", title: "Tone", uuid: "audio", duration: 5, audioSrc: "blob:audio" }, { offset: 1 });

afterEach(() => {
  audioClips.set([]);
  videoClips.set([]);
  timelineTracks.set([...DEFAULT_TRACKS]);
  trackTargets.set({ ...DEFAULT_TRACK_TARGETS });
  selected.set(null);
});

describe("timeline tracks", () => {
  it("targets new tracks by kind and keeps video tracks (including stills) above audio tracks", () => {
    const a = addTrack("audio");
    const v = addTrack("video");
    expect(get(timelineTracks).map(({ id }) => id)).toEqual([v.id, DEFAULT_TRACK_TARGETS.video, DEFAULT_TRACK_TARGETS.audio, a.id]);
    expect(image().trackId).toBe(v.id);
    expect(audio().trackId).toBe(a.id);
    targetTrack(DEFAULT_TRACK_TARGETS.video);
    expect(image().trackId).toBe(DEFAULT_TRACK_TARGETS.video);
    expect(audio().trackId).toBe(a.id);
    reorderTrack(a.id, -1);
    reorderTrack(a.id, -1);
    expect(get(timelineTracks)[2]).toBe(a);
  });

  it("previews a multi-lane reorder without committing it or crossing track kinds", () => {
    const second = addTrack("video");
    const third = addTrack("video");
    const tracks = get(timelineTracks);
    const preview = trackOrderAt(tracks, third.id, 2);
    expect(preview.map(({ id }) => id)).toEqual([second.id, DEFAULT_TRACK_TARGETS.video, third.id, DEFAULT_TRACK_TARGETS.audio]);
    expect(get(timelineTracks)[0]).toBe(third);
    moveTrack(third.id, 3);
    expect(get(timelineTracks)).toBe(tracks);
    moveTrack(third.id, 2);
    expect(get(timelineTracks)).toEqual(preview);
    expect(get(trackTargets).video).toBe(third.id);
  });

  it("uses track order before per-track clip order in preview and the export snapshot", () => {
    const back = { ...image(), timelineZ: 99 };
    const top = addTrack("video");
    const front = image();
    const clips = [front, back];
    expect(clipsInPaintOrder(clips, get(timelineTracks))).toEqual([back, front]);
    const plan = planExport(clips, 32, 24, 1, undefined, get(timelineTracks));
    reorderTrack(top.id, 1);
    expect(clipsInPaintOrder(clips, get(timelineTracks))).toEqual([front, back]);
    expect(plan.clips.map(({ clip }) => clip.uuid)).toEqual([back.uuid, front.uuid]);
  });

  it("moves clips only to compatible tracks and preserves timing, selection, splits and duplicates", () => {
    const clip = image();
    videoClips.set([clip]);
    selected.set([clip.uuid, clip.type]);
    moveClipToTrack(clip, DEFAULT_TRACK_TARGETS.audio);
    expect(get(videoClips)[0]).toBe(clip);
    const v = addTrack("video");
    const sibling = { ...image(), timelineZ: 10 };
    videoClips.set([clip, sibling]);
    expect(moveClipToTrack(clip, v.id)).toBe(true);
    const moved = get(videoClips)[0];
    expect(moved).toMatchObject({ trackId: v.id, uuid: clip.uuid, offset: 1, start: 0, end: 0, timelineZ: 11 });
    expect(get(videoClips)[1]).toBe(sibling);
    expect(get(selected)).toEqual([clip.uuid, clip.type]);
    expect(duplicateClip(moved).trackId).toBe(v.id);
    expect(splitClip(moved, 2)?.map(({ trackId }) => trackId)).toEqual([v.id, v.id]);
  });

  it("omits disabled tracks while preserving project duration and locked output", () => {
    const visible = image();
    const top = addTrack("video");
    const hidden = { ...image(), offset: 5 };
    const sound = audio();
    hidden.media.videoSrc = "";
    toggleTrack(visible.trackId, "locked");
    toggleTrack(top.id, "enabled");
    toggleTrack(sound.trackId, "enabled");
    const clips = [visible, hidden, sound];
    const tracks = get(timelineTracks);
    expect(clipsOnEnabledTracks(clips, tracks)).toEqual([visible]);
    const plan = planExport(clips, 32, 24, 1, undefined, tracks);
    expect(plan.clips.map(({ clip }) => clip.uuid)).toEqual([visible.uuid]);
    expect(plan.duration).toBe(10);
    toggleTrack(visible.trackId, "enabled");
    expect(planExport(clips, 32, 24, 1, undefined, get(timelineTracks))).toMatchObject({ duration: 10, clips: [] });
    expect(plan.clips).toHaveLength(1);
  });

  it("prevents edits into and out of locked lanes, and doesn't reorder across them", () => {
    const clip = image();
    const mid = addTrack("video");
    const top = addTrack("video");
    videoClips.set([clip]);
    selected.set([clip.uuid, clip.type]);
    toggleTrack(mid.id, "locked");
    moveTrack(top.id, 2);
    moveTrack(mid.id, 0);
    moveClipToTrack(clip, mid.id);
    removeTrack(clip.trackId);
    removeTrack(mid.id);
    expect(get(timelineTracks).slice(0, 3).map(({ id }) => id)).toEqual([top.id, mid.id, clip.trackId]);
    expect(get(videoClips)).toEqual([clip]);

    toggleTrack(clip.trackId, "locked");
    moveClipToTrack(clip, top.id);
    deleteSelectedClip(new KeyboardEvent("keydown", { key: "Delete", cancelable: true }));
    duplicateSelectedClip();
    expect(splitTimelineClip(clip, 2)).toBe(false);
    expect(get(videoClips)).toEqual([clip]);
    expect(get(selected)).toEqual([clip.uuid, clip.type]);

    toggleTrack(clip.trackId, "locked");
    expect(splitTimelineClip(clip, 2)).toBe(true);
  });

  it("rejects transfers from stale clip references in locked lanes and into missing or locked destinations", () => {
    const clip = image();
    videoClips.set([clip]);
    selected.set([clip.uuid, clip.type]);
    const newTrack = addTrack("video");
    const target = addTrack("video");
    expect(moveClipToTrack(clip, newTrack.id)).toBe(true);
    const before = get(videoClips);
    toggleTrack(newTrack.id, "locked");
    expect(moveClipToTrack(clip, target.id)).toBe(false);
    toggleTrack(newTrack.id, "locked");
    toggleTrack(target.id, "locked");
    expect(moveClipToTrack(clip, target.id)).toBe(false);
    expect(moveClipToTrack(clip, "removed-track")).toBe(false);
    expect(get(videoClips)).toBe(before);
    expect(get(selected)).toEqual([clip.uuid, clip.type]);
  });

  it("rehomes clips from removed tracks in layer order and keeps one track of each kind", () => {
    const back = { ...image(), timelineZ: 100 };
    const top = addTrack("video");
    const front = image();
    videoClips.set([front, back]);
    targetTrack(back.trackId);
    removeTrack(back.trackId);
    expect(get(trackTargets).video).toBe(top.id);
    expect(get(videoClips).map(({ trackId }) => trackId)).toEqual([top.id, top.id]);
    expect(clipsInPaintOrder(get(videoClips), get(timelineTracks)).map(({ uuid }) => uuid)).toEqual([back.uuid, front.uuid]);
    removeTrack(top.id);
    removeTrack(DEFAULT_TRACK_TARGETS.audio);
    expect(get(timelineTracks).map(({ id }) => id)).toEqual([top.id, DEFAULT_TRACK_TARGETS.audio]);
  });
});

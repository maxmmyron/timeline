import { v4 as uuid } from "uuid";
import { effectProgress } from "$lib/effects";
import { audioClips, selected, timelineTracks, trackTargets, videoClips } from "$lib/stores";
import { createClip } from "$lib/utils";
import { getClipDuration, getClipEndPos } from "$lib/clip-timing";
import { get, type Writable } from "svelte/store";
import { canEditTrack, trackKind, type TimelineTrack, type TrackKind } from "$lib/timeline-tracks";

type ClipRef<K extends App.MediaType = App.MediaType> = { uuid: string; type: K };

function replaceTimelineClip<K extends App.MediaType>(
  ref: ClipRef<K>,
  replace: (clip: Readonly<App.Clip<K>>, kindClips: readonly App.Clip[]) => readonly App.Clip<K>[] | undefined,
) {
  const tracks = get(timelineTracks);
  const kind = trackKind(ref.type);

  function replaceIn<T extends App.Clip>(store: Writable<T[]>) {
    const clips = get(store);
    const matches = (clip: T): clip is T & App.Clip<K> => clip.uuid === ref.uuid && clip.type === ref.type;
    const current = clips.find(matches);
    if (!current || !canEditTrack(tracks, current.trackId, kind)) return;

    const replacements = replace(current, clips);
    if (!replacements || (replacements.length === 1 && replacements[0] === current)) return;
    // A replacement must stay in the same media store and on a compatible unlocked track.
    const next = replacements.filter((clip): clip is T & App.Clip<K> =>
      clip.type === current.type && canEditTrack(tracks, clip.trackId, kind));
    if (next.length !== replacements.length) return;
    store.set(clips.flatMap((clip) => clip === current ? next : [clip]));
    return next;
  }

  return kind === "audio" ? replaceIn(audioClips) : replaceIn(videoClips);
}

export function updateTimelineClip<K extends App.MediaType>(
  ref: ClipRef<K>,
  update: (clip: Readonly<App.Clip<K>>, kindClips: readonly App.Clip[]) => App.Clip<K> | undefined,
) {
  return replaceTimelineClip(ref, (clip, clips) => {
    const next = update(clip, clips);
    if (next?.uuid === ref.uuid) return [next];
  }) !== undefined;
}

export function toggleClipSelection(current: string | undefined, clip: Pick<App.Clip, "uuid" | "type">): [string, App.MediaType] | null {
  return current === clip.uuid ? null : [clip.uuid, clip.type];
}

function copyClipRange<T extends App.Clip>(clip: T, from: number, to: number, id: string): T {
  const duration = getClipDuration(clip);
  const rebase = <Kind>(track: App.Automation<Kind>): App.Automation<Kind> => ({
    ...track, uuid: uuid(), offset: track.offset - from,
    curves: track.curves.map(([x, y]) => [x, y]),
    valueBounds: track.valueBounds && [...track.valueBounds],
  });
  const base = {
    ...clip, uuid: id, offset: clip.offset + from,
    start: clip.start + from, end: clip.end + duration - to,
    effects: clip.effects?.map((effect) => ({
      ...effect,
      points: effect.points.map((point) => ({ ...point })),
      window: [effectProgress(effect, duration > 0 ? from / duration : 0), effectProgress(effect, duration > 0 ? to / duration : 1)] as [number, number],
    })),
  };
  if (clip.type === "audio") return { ...base, volume: rebase(clip.volume) };
  const [sx, b, c, sy, tx, ty] = clip.matrix;
  const matrix: App.Matrix = [rebase(sx), b, c, rebase(sy), rebase(tx), rebase(ty)];
  const rotation = typeof clip.rotation === "object" ? rebase(clip.rotation) : clip.rotation;
  const image = clip.type === "image" ? { media: { ...clip.media, duration: to - from }, start: 0, end: 0 } : {};
  return { ...base, ...image, matrix, rotation };
}

export function splitClip<T extends App.Clip>(clip: T, at: number): [T, T] | null {
  const duration = getClipDuration(clip);
  const offset = at - clip.offset;
  if (!Number.isFinite(offset) || offset <= 1e-6 || duration - offset <= 1e-6) return null;
  return [copyClipRange(clip, 0, offset, clip.uuid), copyClipRange(clip, offset, duration, uuid())];
}

export function duplicateClip<T extends App.Clip>(clip: T): T {
  return { ...copyClipRange(clip, 0, getClipDuration(clip), uuid()), offset: getClipEndPos(clip) };
}

export function duplicateSelectedClip() {
  const selection = get(selected);
  if (!selection) return;
  const [uuid, type] = selection;
  const parts = replaceTimelineClip({ uuid, type }, (clip) => [clip, duplicateClip(clip)]);
  if (parts) selected.set([parts[1].uuid, type]);
}

export function getClipBoundary(clips: readonly App.Clip[], at: number, direction: -1 | 1) {
  let best: number | undefined;
  for (const clip of clips) {
    for (const boundary of [clip.offset, getClipEndPos(clip)]) {
      const distance = direction * (boundary - at);
      if (distance > 1e-6 && (best === undefined || distance < direction * (best - at))) best = boundary;
    }
  }
  return best;
}

export function splitTimelineClip(ref: ClipRef, at: number) {
  const parts = replaceTimelineClip(ref, (clip) => splitClip(clip, at) ?? undefined);
  if (!parts) return false;
  selected.set([parts[1].uuid, ref.type]);
  return true;
}

export function deleteSelectedClip(event: KeyboardEvent) {
  if ((event.key !== "Delete" && event.key !== "Backspace") || event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), dialog[open]"))) return;
  const selection = get(selected);
  if (!selection) return;
  event.preventDefault();
  const [uuid, type] = selection;
  if (replaceTimelineClip({ uuid, type }, () => [])) selected.set(null);
}

export function canAddMediaToTimeline(type: App.MediaType, tracks: readonly TimelineTrack[], targets: Record<TrackKind, string>) {
  const kind = trackKind(type);
  return canEditTrack(tracks, targets[kind], kind) && (type !== "video" || canEditTrack(tracks, targets.audio, "audio"));
}

export function addMediaToTimeline(media: App.Media) {
  const tracks = get(timelineTracks);
  const targets = get(trackTargets);
  if (!canAddMediaToTimeline(media.type, tracks, targets)) return false;

  if (media.type === "audio") {
    const clip = createClip<"audio">(media, { trackId: targets.audio });
    audioClips.update((clips) => [...clips, clip]);
    selected.set([clip.uuid, clip.type]);
  } else if (media.type === "video") {
    const clip = createClip<"video">(media, { trackId: targets.video });
    const audio = createClip<"audio">({ ...media, type: "audio" }, { trackId: targets.audio, offset: clip.offset });
    videoClips.update((clips) => [...clips, clip]);
    audioClips.update((clips) => [...clips, audio]);
    selected.set([clip.uuid, clip.type]);
  } else {
    const clip = createClip<"image">({ ...media }, { trackId: targets.video });
    videoClips.update((clips) => [...clips, clip]);
    selected.set([clip.uuid, clip.type]);
  }
  return true;
}

export function removeTimelineClipsUsingMedia(mediaId: string) {
  const video = get(videoClips);
  const audio = get(audioClips);
  const usesMedia = (clip: App.Clip) => clip.media.uuid === mediaId;
  const affected = [...video, ...audio].filter(usesMedia);
  const tracks = get(timelineTracks);
  if (affected.some((clip) => !canEditTrack(tracks, clip.trackId, trackKind(clip.type)))) return false;

  const selection = get(selected);
  if (selection && affected.some((clip) => clip.uuid === selection[0])) selected.set(null);
  if (video.some(usesMedia)) videoClips.set(video.filter((clip) => !usesMedia(clip)));
  if (audio.some(usesMedia)) audioClips.set(audio.filter((clip) => !usesMedia(clip)));
  return true;
}

import { v4 as uuid } from "uuid";
import { effectProgress } from "$lib/effects";
import { audioClips, selected, timelineTracks, videoClips } from "$lib/stores";
import { getClipDuration, getClipEndPos } from "$lib/utils";
import { get } from "svelte/store";
import { isTrackLocked } from "$lib/timeline-tracks";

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
  const [id, type] = selection;
  if (type === "audio") {
    const clip = get(audioClips).find((item) => item.uuid === id);
    if (!clip || isTrackLocked(get(timelineTracks), clip.trackId)) return;
    const copy = duplicateClip(clip);
    audioClips.update((clips) => clips.flatMap((item) => item.uuid === id ? [item, copy] : [item]));
    selected.set([copy.uuid, type]);
  } else {
    const clip = get(videoClips).find((item) => item.uuid === id);
    if (!clip || isTrackLocked(get(timelineTracks), clip.trackId)) return;
    const copy = duplicateClip(clip);
    videoClips.update((clips) => clips.flatMap((item) => item.uuid === id ? [item, copy] : [item]));
    selected.set([copy.uuid, type]);
  }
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

export function splitTimelineClip(clip: App.Clip, at: number) {
  if (isTrackLocked(get(timelineTracks), clip.trackId)) return false;
  if (clip.type === "audio") {
    const parts = splitClip(clip, at);
    if (!parts) return false;
    audioClips.update((clips) => clips.flatMap((item) => item.uuid === clip.uuid ? parts : [item]));
    selected.set([parts[1].uuid, clip.type]);
  } else {
    const parts = splitClip(clip, at);
    if (!parts) return false;
    videoClips.update((clips) => clips.flatMap((item) => item.uuid === clip.uuid ? parts : [item]));
    selected.set([parts[1].uuid, clip.type]);
  }
  return true;
}

export function deleteSelectedClip(event: KeyboardEvent) {
  if ((event.key !== "Delete" && event.key !== "Backspace") || event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), dialog[open]"))) return;
  const selection = get(selected);
  if (!selection) return;
  event.preventDefault();
  const [id, type] = selection;
  const clip = (type === "audio" ? get(audioClips) : get(videoClips)).find((item) => item.uuid === id);
  if (clip && isTrackLocked(get(timelineTracks), clip.trackId)) return;
  selected.set(null);
  if (type === "audio") audioClips.update((clips) => clips.filter((clip) => clip.uuid !== id));
  else videoClips.update((clips) => clips.filter((clip) => clip.uuid !== id));
}

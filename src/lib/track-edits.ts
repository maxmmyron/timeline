import { get } from "svelte/store";
import { v4 as uuid } from "uuid";
import { audioClips, timelineTracks, trackTargets, videoClips } from "$lib/stores";
import { isTrackLocked, nextClipZ, trackKind, trackMoveRange, trackRemovalDestination, type TimelineTrack, type TrackKind } from "$lib/timeline-tracks";

export function targetTrack(id: string) {
  const track = get(timelineTracks).find((item) => item.id === id);
  if (track) trackTargets.update((targets) => ({ ...targets, [track.kind]: id }));
}

export function addTrack(kind: TrackKind) {
  const tracks = get(timelineTracks);
  const number = tracks.reduce((max, track) => track.kind === kind ? Math.max(max, track.number) : max, 0) + 1;
  const track: TimelineTrack = { id: uuid(), kind, number, enabled: true, locked: false };
  timelineTracks.set(kind === "video" ? [track, ...tracks] : [...tracks, track]);
  targetTrack(track.id);
  return track;
}

export function toggleTrack(id: string, property: "enabled" | "locked") {
  timelineTracks.update((tracks) => tracks.map((track) => track.id === id ? { ...track, [property]: !track[property] } : track));
}

export function trackOrderAt(tracks: TimelineTrack[], id: string, to: number) {
  const from = tracks.findIndex((track) => track.id === id);
  if (from < 0 || from === to || !Number.isInteger(to)) return tracks;
  const { first, last } = trackMoveRange(tracks, from);
  if (to < first || to > last) return tracks;
  const reordered = [...tracks];
  const [track] = reordered.splice(from, 1);
  reordered.splice(to, 0, track);
  return reordered;
}

export function moveTrack(id: string, to: number) {
  timelineTracks.update((tracks) => trackOrderAt(tracks, id, to));
}

export function reorderTrack(id: string, direction: -1 | 1) {
  timelineTracks.update((tracks) => trackOrderAt(tracks, id, tracks.findIndex((track) => track.id === id) + direction));
}

function transferClips<T extends App.Clip>(clips: T[], moving: T[], trackId: string, behind = false): T[] {
  if (!moving.length) return clips;
  const byZ = (a: T, b: T) => a.timelineZ - b.timelineZ;
  moving.sort(byZ);
  const ordered = behind ? [...moving, ...clips.filter((clip) => clip.trackId === trackId).sort(byZ)] : moving;
  const firstZ = behind ? 1 : nextClipZ(clips, trackId);
  const layers = new Map(ordered.map((clip, index) => [clip.uuid, firstZ + index]));
  return clips.map((clip) => {
    const timelineZ = layers.get(clip.uuid);
    return timelineZ === undefined ? clip : { ...clip, trackId, timelineZ };
  });
}

export function moveClipToTrack(clip: Pick<App.Clip, "uuid" | "type">, trackId: string) {
  const tracks = get(timelineTracks);
  if (!tracks.some((track) => track.id === trackId && track.kind === trackKind(clip.type) && !track.locked)) return;
  const move = <T extends App.Clip>(clips: T[]) => transferClips(clips, clips.filter((item) =>
    item.uuid === clip.uuid && item.trackId !== trackId && !isTrackLocked(tracks, item.trackId)), trackId);
  if (clip.type === "audio") audioClips.update(move);
  else videoClips.update(move);
}

export function removeTrack(id: string) {
  const tracks = get(timelineTracks);
  const index = tracks.findIndex((track) => track.id === id);
  if (index < 0 || tracks[index].locked) return;
  const { kind } = tracks[index];
  const neighbor = [tracks[index + 1], tracks[index - 1]].find((track) => track?.kind === kind);
  if (!neighbor) return;
  const destination = trackRemovalDestination(tracks, index);
  const clips = kind === "audio" ? get(audioClips) : get(videoClips);
  if (clips.some((clip) => clip.trackId === id)) {
    if (!destination) return;
    // Rehome clips instead of deleting edits along with their lane.
    const behind = destination === tracks[index - 1];
    const rehome = <T extends App.Clip>(items: T[]) => transferClips(items, items.filter((clip) => clip.trackId === id), destination.id, behind);
    if (kind === "audio") audioClips.update(rehome);
    else videoClips.update(rehome);
  }
  timelineTracks.set(tracks.filter((track) => track.id !== id));
  if (get(trackTargets)[kind] === id) targetTrack((destination ?? neighbor).id);
}

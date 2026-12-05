export type TrackKind = "video" | "audio";
export type TimelineTrack = { id: string; kind: TrackKind; number: number; enabled: boolean; locked: boolean };

export const DEFAULT_TRACK_TARGETS: Record<TrackKind, string> = { video: "video-1", audio: "audio-1" };
export const DEFAULT_TRACKS: readonly TimelineTrack[] = [
  { id: DEFAULT_TRACK_TARGETS.video, kind: "video", number: 1, enabled: true, locked: false },
  { id: DEFAULT_TRACK_TARGETS.audio, kind: "audio", number: 1, enabled: true, locked: false },
];

export const trackKind = (type: App.MediaType): TrackKind => type === "audio" ? "audio" : "video";
export const trackLabel = ({ kind, number }: TimelineTrack) => `${kind === "audio" ? "A" : "V"}${number}`;
export const nextClipZ = (clips: readonly App.Clip[], trackId: string) =>
  clips.reduce((max, clip) => clip.trackId === trackId ? Math.max(max, clip.timelineZ) : max, 0) + 1;

export function clipsOnEnabledTracks<T extends App.Clip>(clips: readonly T[], tracks: readonly TimelineTrack[]) {
  const disabled = new Set(tracks.filter((track) => !track.enabled).map((track) => track.id));
  return clips.filter((clip) => !disabled.has(clip.trackId));
}


export const isTrackLocked = (tracks: readonly TimelineTrack[], id: string) => tracks.some((track) => track.id === id && track.locked);

export const canEditTrack = (tracks: readonly TimelineTrack[], id: string, kind: TrackKind) =>
  tracks.some((track) => track.id === id && track.kind === kind && !track.locked);

export function trackMoveRange(tracks: readonly TimelineTrack[], index: number) {
  const track = tracks[index];
  if (!track || track.locked) return { first: index, last: index };
  const compatible = (other?: TimelineTrack) => other?.kind === track.kind && !other.locked;
  let first = index;
  let last = index;
  while (compatible(tracks[first - 1])) first--;
  while (compatible(tracks[last + 1])) last++;
  return { first, last };
}

export function trackRemovalDestination(tracks: readonly TimelineTrack[], index: number) {
  const track = tracks[index];
  if (!track || track.locked) return;
  return [tracks[index + 1], tracks[index - 1]].find((other) => other?.kind === track.kind && !other.locked);
}

export function clipsInPaintOrder(clips: readonly App.Clip[], tracks: readonly TimelineTrack[]) {
  // Rows are displayed front to back; painters draw the bottom rows first.
  const index = new Map(tracks.map(({ id }, position) => [id, position]));
  return [...clips].sort((a, b) => (index.get(b.trackId) ?? tracks.length) - (index.get(a.trackId) ?? tracks.length) || a.timelineZ - b.timelineZ);
}

export function clipsInRenderOrder(clips: readonly App.Clip[], tracks: readonly TimelineTrack[]) {
  return clipsInPaintOrder(clipsOnEnabledTracks(clips, tracks), tracks);
}

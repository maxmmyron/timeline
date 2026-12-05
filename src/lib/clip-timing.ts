type ClipTiming = {
  offset: number;
  start: number;
  end: number;
  media: { duration: number };
};

export function getClipDuration({ media, start, end }: Pick<ClipTiming, "media" | "start" | "end">) {
  return Math.max(0, media.duration - start - end);
}

export function getClipEndPos(clip: ClipTiming) {
  return clip.offset + getClipDuration(clip);
}

export function getClipSourceBounds(clip: ClipTiming, origin = 0) {
  const start = origin + clip.start;
  return { start, end: start + getClipDuration(clip) };
}

export function getClipSourceTime(clip: ClipTiming, at: number): number | null {
  const { offset } = clip;
  const end = getClipEndPos(clip);
  // Compare half-open bounds with a little room for decimal-trim rounding.
  const tolerance = Number.EPSILON * 4 * Math.max(1, Math.abs(end), Math.abs(offset));
  if (end <= offset || !(at >= offset - tolerance && at < end - tolerance)) return null;
  return clip.start + Math.max(0, at - offset);
}

export function clipProgress(clip: ClipTiming, at: number) {
  const duration = getClipDuration(clip);
  return duration > 0 ? Math.max(0, Math.min(1, (at - clip.offset) / duration)) : 0;
}

// Pass the full timeline, including hidden and muted tracks. Empty clips occupy no time.
export function getTimelineEnd(clips: readonly ClipTiming[]) {
  return clips.reduce((latest, clip) => {
    const end = getClipEndPos(clip);
    return end === clip.offset ? latest : Math.max(latest, end);
  }, 0);
}

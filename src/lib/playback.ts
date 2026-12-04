export function getClipSourceTime(clip: Pick<App.Clip, "offset" | "start" | "end" | "media">, timelineTime: number): number | null {
  const end = clip.offset + (clip.media.duration - clip.start - clip.end);
  // Decimal trims can leave an exact frame boundary a few floating-point bits off.
  const tolerance = Number.EPSILON * 4 * Math.max(1, Math.abs(end), Math.abs(clip.offset));
  if (timelineTime < clip.offset - tolerance || timelineTime >= end - tolerance) return null;
  return clip.start + Math.max(0, timelineTime - clip.offset);
}

export function advancePlaybackTime(time: number, delta: number, loop: boolean, projectEnd: number) {
  const next = time + delta;
  return loop && projectEnd > 0 && next >= projectEnd ? next % projectEnd : next;
}

export function createPlaybackSync() {
  let previousElement: HTMLMediaElement | undefined;
  let previousSource: string | undefined;
  let previousOffset: number;
  let previousStart: number;
  let previousEnd: number;
  let previousTime: number | null = null;
  let wasActive = false;
  let wasPaused = true;

  return function sync(
    element: HTMLMediaElement | undefined,
    src: string | undefined,
    clip: App.Clip,
    sourceTime: number | null,
    paused: boolean,
    metadataLoaded = false
  ) {
    if (!element) return;
    const active = !!src && sourceTime !== null;
    if ((!active || paused) && !element.paused) element.pause();
    if (element.readyState < 1) return;

    const { offset, start, end } = clip;
    const rewound = sourceTime !== null && previousTime !== null && sourceTime < previousTime;
    const resync = rewound || metadataLoaded || element !== previousElement || src !== previousSource ||
      !wasActive || wasPaused !== paused || previousOffset !== offset ||
      previousStart !== start || previousEnd !== end;

    previousElement = element;
    previousSource = src;
    previousOffset = offset;
    previousStart = start;
    previousEnd = end;
    previousTime = sourceTime;
    wasActive = active;
    wasPaused = paused;

    if (!active) return;
    // Let the media clock run during normal playback; only seek on discontinuities or scrubs.
    if ((resync || paused) && Math.abs(element.currentTime - sourceTime) > 0.001) {
      element.currentTime = sourceTime;
    }
    if (!paused && resync && element.paused) void element.play().catch(() => {});
  };
}

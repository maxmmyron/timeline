export function getClipSourceTime(clip: App.Clip, timelineTime: number): number | null {
  const end = clip.offset + (clip.media.duration - clip.start - clip.end);
  if (timelineTime < clip.offset || timelineTime >= end) return null;
  return clip.start + (timelineTime - clip.offset);
}

export function createPlaybackSync() {
  let previousElement: HTMLMediaElement | undefined;
  let previousSource: string | undefined;
  let previousOffset: number;
  let previousStart: number;
  let previousEnd: number;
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
    const resync = metadataLoaded || element !== previousElement || src !== previousSource ||
      !wasActive || wasPaused !== paused || previousOffset !== offset ||
      previousStart !== start || previousEnd !== end;

    previousElement = element;
    previousSource = src;
    previousOffset = offset;
    previousStart = start;
    previousEnd = end;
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

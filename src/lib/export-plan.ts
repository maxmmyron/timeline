import type { RenderClip } from "$lib/clip-frame";
import type { EffectKind } from "$lib/effects";
import { DEFAULT_EXPORT_SETTINGS, EXPORT_FORMATS, MAX_EXPORT_FPS, MIN_EXPORT_FPS, validExportDimension, validExportFps, type ExportSettings } from "$lib/export-settings";
import { clipsInPaintOrder, DEFAULT_TRACKS, disabledTrackIds, type TimelineTrack } from "$lib/timeline-tracks";
import { getClipDuration } from "$lib/utils";
import { get, type Readable } from "svelte/store";

export const EXPORT_FPS = DEFAULT_EXPORT_SETTINGS.fps;
export type ExportClip = { clip: RenderClip; src: string };
export type ExportPlan = ExportSettings & {
  clips: ExportClip[];
  width: number;
  height: number;
  duration: number;
  volume: number;
};

export function planExport(clips: readonly App.Clip[], width: number | undefined, height: number | undefined, volume: number, settings: ExportSettings = DEFAULT_EXPORT_SETTINGS, tracks: readonly TimelineTrack[] = DEFAULT_TRACKS): ExportPlan {
  if (!validExportDimension(width) || !validExportDimension(height)) {
    throw new Error("Set a valid output resolution (even dimensions) before exporting.");
  }
  if (!validExportFps(settings.fps)) throw new Error(`Set a frame rate between ${MIN_EXPORT_FPS} and ${MAX_EXPORT_FPS} fps.`);
  if (!Object.hasOwn(EXPORT_FORMATS, settings.format)) throw new Error("Choose a supported export format.");
  const items: ExportClip[] = [];
  const disabled = disabledTrackIds(tracks);
  let duration = 0;
  for (const clip of clipsInPaintOrder(clips, tracks)) {
    const length = getClipDuration(clip);
    if (length === 0) continue;
    if (![length, clip.offset, clip.start, clip.end].every((value) => Number.isFinite(value) && value >= 0)) {
      throw new Error(`Check the timing of “${clip.media.title}” before exporting.`);
    }
    duration = Math.max(duration, clip.offset + length);
    if (disabled.has(clip.trackId)) continue;
    const output = clip.outputNode?.outputs as Readable<{ src?: unknown }> | undefined;
    const src = output && get(output).src;
    if (typeof src !== "string" || !src) throw new Error(`“${clip.media.title}” has no output source. Reimport or reconnect the clip.`);
    // Store subscriptions and node functions cannot be cloned; preview only needs their source string.
    const { filterGraph: _graph, outputNode: _output, ...data } = clip;
    items.push({ clip: structuredClone(data), src });
  }
  if (duration === 0) throw new Error("Add a clip to the timeline before exporting.");
  return { ...settings, clips: items, width, height, duration, volume };
}

export function usesVisualEffect(plan: ExportPlan, kind: EffectKind) {
  return plan.clips.some(({ clip }) => clip.type !== "audio" && clip.effects?.some((effect) =>
    effect.kind === kind && effect.enabled && effect.points.some(({ y }) => y > 0)));
}

export function outputFrameCount(duration: number, fps = EXPORT_FPS) {
  // Ignore floating-point noise at exact frame boundaries.
  return Math.max(1, Math.ceil(duration * fps - 1e-9));
}


import { sampleEffects } from "#lib/effects.ts";
import { clipProgress, getClipSourceTime } from "#lib/clip-timing.ts";
import { sampleTransform } from "#lib/transform-automation.ts";
import { lerpAutomation } from "#lib/utils.ts";

export function sampleClipFrame(clip: App.Clip, at: number, volume: number) {
  const sourceTime = getClipSourceTime(clip, at);
  if (sourceTime === null) return null;
  const effects = sampleEffects(clip.effects ?? [], clipProgress(clip, at));
  if (clip.type === "audio") {
    return { kind: "audio" as const, sourceTime, effects, gain: lerpAutomation(clip.volume, clip.offset, at) * volume, pan: clip.pan };
  }
  return {
    kind: "visual" as const, sourceTime, effects,
    width: clip.media.dimensions[0], height: clip.media.dimensions[1],
    ...sampleTransform(clip, at),
  };
}

export function isStaticStill(clip: App.ImageClip) {
  return Object.values(clip.transform).every(({ curves }) => curves.every(([, value]) => value === curves[0][1])) &&
    (clip.effects ?? []).every((effect) => !effect.enabled || effect.points.every(({ y }) => y === effect.points[0].y));
}

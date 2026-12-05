import { sampleEffects } from "$lib/effects";
import { clipProgress, getClipSourceTime } from "$lib/clip-timing";
import { sampleRotation } from "$lib/transform-automation";
import { lerpAutomation } from "$lib/utils";

export type RenderClip<T extends App.Clip = App.Clip> = T extends App.Clip ? Omit<T, "filterGraph" | "outputNode"> : never;

export function sampleClipFrame(clip: RenderClip, at: number, volume: number) {
  const sourceTime = getClipSourceTime(clip, at);
  if (sourceTime === null) return null;
  const effects = sampleEffects(clip.effects ?? [], clipProgress(clip, at));
  if (clip.type === "audio") {
    return { kind: "audio" as const, sourceTime, effects, gain: lerpAutomation(clip.volume, clip.offset, at) * volume, pan: clip.pan };
  }
  return {
    kind: "visual" as const, sourceTime, effects,
    width: clip.media.dimensions[0], height: clip.media.dimensions[1],
    x: lerpAutomation(clip.matrix[4], clip.offset, at), y: lerpAutomation(clip.matrix[5], clip.offset, at),
    scaleX: lerpAutomation(clip.matrix[0], clip.offset, at), scaleY: lerpAutomation(clip.matrix[3], clip.offset, at),
    rotation: sampleRotation(clip, at),
  };
}

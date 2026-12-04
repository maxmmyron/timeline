import { createAutomation, lerpAutomation } from "$lib/utils";

export type VisualClip = App.VideoClip | App.ImageClip;
export type TransformChannel = "x" | "y" | "width" | "height" | "rotation";
type TransformKind = "position" | "scale" | "rotation";

export function rotationTrack(clip: VisualClip): App.Automation<"rotation"> {
  if (typeof clip.rotation === "object") return clip.rotation;
  return { ...createAutomation<"rotation">("rotation", clip.media.duration, { initial: clip.rotation ?? 0 }), uuid: `${clip.uuid}-rotation` };
}

export function sampleRotation(clip: Pick<VisualClip, "rotation" | "offset">, at: number) {
  return typeof clip.rotation === "object" ? lerpAutomation(clip.rotation, clip.offset, at) : clip.rotation ?? 0;
}

export function transformTrack(clip: VisualClip, channel: TransformChannel): App.Automation<TransformKind> {
  if (channel === "rotation") return rotationTrack(clip);
  return clip.matrix[{ x: 4, y: 5, width: 0, height: 3 }[channel] as 0 | 3 | 4 | 5];
}

export function replaceTransformTrack(clip: VisualClip, channel: TransformChannel, track: App.Automation<TransformKind>): VisualClip {
  if (channel === "rotation") return { ...clip, rotation: { ...track, type: "rotation" } };
  const matrix: App.Matrix = [...clip.matrix];
  if (channel === "x" || channel === "y") matrix[channel === "x" ? 4 : 5] = { ...track, type: "position" };
  else matrix[channel === "width" ? 0 : 3] = { ...track, type: "scale" };
  return { ...clip, matrix };
}

export function shouldRecordTransform(clipId: string, openClipId: string | null, enabled: boolean) {
  return enabled && openClipId === clipId;
}

export function editTransform<T extends TransformKind>(track: App.Automation<T>, elapsed: number, value: number, recording: boolean): App.Automation<T> {
  if (!recording) {
    if (!track.curves.length) return { ...track, staticVal: value };
    const current = lerpAutomation(track, 0, elapsed);
    const change = track.type === "scale" && Math.abs(current) > 1e-6
      ? (n: number) => n * (value / current)
      : (n: number) => n + (value - current);
    return { ...track, staticVal: change(track.staticVal), curves: track.curves.map(([x, y]) => [x, change(y)]) };
  }

  return keyAutomationAt(track, elapsed, value);
}

export function keyAutomationAt<T>(track: App.Automation<T>, elapsed: number, value: number): App.Automation<T> {
  const length = Math.max(0.001, track.duration);
  const offset = Math.min(track.offset, elapsed);
  const duration = Math.max(track.offset + length, elapsed) - offset;
  // Seed a new channel with its original value at the boundaries. If a gesture
  // lands outside an existing curve, expand its window without moving old keys.
  const keys = track.curves.length ? track.curves : [[0, track.staticVal], [1, track.staticVal]];
  const curve: [number, number][] = keys
    .map(([x, y]): [number, number] => [track.offset + x * length, y])
    .filter(([at]) => Math.abs(at - elapsed) > 1e-6);
  curve.push([elapsed, value]);
  curve.sort(([a], [b]) => a - b);
  return { ...track, offset, duration, curves: curve.map(([at, amount]) => [(at - offset) / duration, amount]) };
}

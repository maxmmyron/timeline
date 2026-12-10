import { lerpAutomation } from "#lib/utils.ts";

export type VisualClip = App.VideoClip | App.ImageClip;
export type TransformChannel = keyof App.Transform;
type TransformKind = App.Transform[TransformChannel]["type"];

export function sampleTransform({ transform, offset }: Pick<VisualClip, "transform" | "offset">, at: number) {
  return {
    x: lerpAutomation(transform.x, offset, at),
    y: lerpAutomation(transform.y, offset, at),
    scaleX: lerpAutomation(transform.scaleX, offset, at),
    scaleY: lerpAutomation(transform.scaleY, offset, at),
    rotation: lerpAutomation(transform.rotation, offset, at),
  };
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

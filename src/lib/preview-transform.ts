import { lerpAutomation } from "$lib/utils";

export type Point = { x: number; y: number };
export type Box = Point & { width: number; height: number };
export type Corner = "nw" | "ne" | "sw" | "se";
export type Guide = { axis: "x" | "y"; at: number; opacity: number; snapped: boolean };

export function clipBounds(clip: App.VideoClip | App.ImageClip, time: number, width: number, height: number): Box {
  const [sx, , , sy, tx, ty] = clip.matrix;
  const values = [sx, sy, tx, ty].map((property) => lerpAutomation(property, clip.offset, time));
  const w = clip.media.dimensions[0] * Math.abs(values[0]);
  const h = clip.media.dimensions[1] * Math.abs(values[1]);
  return { x: width / 2 + values[2] - w / 2, y: height / 2 + values[3] - h / 2, width: w, height: h };
}

export function cornerPoint(box: Box, corner: Corner): Point {
  return { x: box.x + (corner[1] === "e" ? box.width : 0), y: box.y + (corner[0] === "s" ? box.height : 0) };
}

export function rotateVector(point: Point, degrees: number): Point {
  const radians = degrees * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

export function boxCenter(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export function rotatedCorner(box: Box, corner: Corner, rotation: number): Point {
  const center = boxCenter(box);
  const point = cornerPoint(box, corner);
  const offset = rotateVector({ x: point.x - center.x, y: point.y - center.y }, rotation);
  return { x: center.x + offset.x, y: center.y + offset.y };
}

export function rotatedBounds(box: Box, rotation: number): Box {
  const center = boxCenter(box);
  const u = rotateVector({ x: box.width, y: 0 }, rotation);
  const v = rotateVector({ x: 0, y: box.height }, rotation);
  const width = Math.abs(u.x) + Math.abs(v.x);
  const height = Math.abs(u.y) + Math.abs(v.y);
  return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}

export function pointerAngle(center: Point, pointer: Point) {
  return Math.atan2(pointer.y - center.y, pointer.x - center.x) * 180 / Math.PI;
}

export function angleDelta(previous: number, current: number) {
  return ((current - previous + 540) % 360) - 180;
}

const opposite: Record<Corner, Corner> = { nw: "se", ne: "sw", sw: "ne", se: "nw" };

function nearest(edges: number[], extent: number, scale: number) {
  let best = { at: 0, delta: Infinity, distance: Infinity };
  for (const at of [0, extent / 2, extent]) {
    for (const edge of edges) {
      const delta = at - edge;
      const distance = Math.abs(delta) * scale;
      if (distance < best.distance) best = { at, delta, distance };
    }
  }
  return best;
}

const SNAP_DISTANCE = 7;
const GUIDE_DISTANCE = 25;

function guide(axis: Guide["axis"], match: ReturnType<typeof nearest>, snapped: boolean): Guide[] {
  if (match.distance >= GUIDE_DISTANCE) return [];
  return [{ axis, at: match.at, opacity: snapped ? 1 : 1 - match.distance / GUIDE_DISTANCE, snapped }];
}

export function moveBox(box: Box, delta: Point, width: number, height: number, scale: number, snap = true) {
  const x = box.x + delta.x;
  const y = box.y + delta.y;
  const mx = nearest([x, x + box.width / 2, x + box.width], width, scale);
  const my = nearest([y, y + box.height / 2, y + box.height], height, scale);
  const snapX = snap && mx.distance <= SNAP_DISTANCE;
  const snapY = snap && my.distance <= SNAP_DISTANCE;
  return {
    box: { ...box, x: x + (snapX ? mx.delta : 0), y: y + (snapY ? my.delta : 0) },
    guides: [...guide("x", mx, snapX), ...guide("y", my, snapY)],
  };
}

export function resizeBox(box: Box, corner: Corner, delta: Point, width: number, height: number, scale: number, snap = true, { rotation = 0, locked = true, centered = false } = {}) {
  if (box.width <= 0 || box.height <= 0) return { box, guides: [] };
  const anchor = centered ? boxCenter(box) : rotatedCorner(box, opposite[corner], rotation);
  const reach = centered ? 0.5 : 1;
  const signX = corner[1] === "e" ? 1 : -1;
  const signY = corner[0] === "s" ? 1 : -1;
  const dx = signX * box.width * reach;
  const dy = signY * box.height * reach;
  const minWidth = Math.min(1, box.width);
  const minHeight = Math.min(1, box.height);
  const minFactor = Math.max(minWidth / box.width, minHeight / box.height);
  const localDelta = rotateVector(delta, -rotation);
  const diagonal = rotateVector({ x: dx, y: dy }, rotation);
  // Work in clip-local axes so a rotated rectangle never shears when resized.
  let factor = Math.max(minFactor, 1 + (localDelta.x * dx + localDelta.y * dy) / (dx * dx + dy * dy));
  let w = locked ? box.width * factor : Math.max(minWidth, box.width + signX * localDelta.x / reach);
  let h = locked ? box.height * factor : Math.max(minHeight, box.height + signY * localDelta.y / reach);
  const cornerOffset = rotateVector({ x: signX * w * reach, y: signY * h * reach }, rotation);
  const mx = nearest([anchor.x + cornerOffset.x], width, scale);
  const my = nearest([anchor.y + cornerOffset.y], height, scale);
  if (snap && locked) {
    const targets = [{ match: mx, axis: diagonal.x }, { match: my, axis: diagonal.y }];
    targets.sort((a, b) => a.match.distance - b.match.distance);
    const target = targets.find(({ match, axis }) => match.distance <= SNAP_DISTANCE && Math.abs(axis) > 1e-6 && factor + match.delta / axis >= minFactor);
    if (target) factor += target.match.delta / target.axis;
    w = box.width * factor;
    h = box.height * factor;
  } else if (snap) {
    const x = mx.distance <= SNAP_DISTANCE ? mx.delta : 0;
    const y = my.distance <= SNAP_DISTANCE ? my.delta : 0;
    const candidates = [{ x, y }, ...(mx.distance <= my.distance ? [{ x, y: 0 }, { x: 0, y }] : [{ x: 0, y }, { x, y: 0 }])];
    for (const shift of candidates) {
      const local = rotateVector(shift, -rotation);
      const nextWidth = w + signX * local.x / reach;
      const nextHeight = h + signY * local.y / reach;
      if (nextWidth < minWidth || nextHeight < minHeight) continue;
      w = nextWidth;
      h = nextHeight;
      break;
    }
  }
  const end = rotateVector({ x: signX * w * reach, y: signY * h * reach }, rotation);
  const center = centered ? anchor : { x: anchor.x + end.x / 2, y: anchor.y + end.y / 2 };
  return {
    box: { x: center.x - w / 2, y: center.y - h / 2, width: w, height: h },
    guides: [...guide("x", mx, snap && Math.abs(anchor.x + end.x - mx.at) * scale < 0.01), ...guide("y", my, snap && Math.abs(anchor.y + end.y - my.at) * scale < 0.01)],
  };
}


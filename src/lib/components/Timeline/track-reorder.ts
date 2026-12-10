import { tick } from "svelte";
import { readonly, writable } from "svelte/store";
import { trackMoveRange, type TimelineTrack } from "#lib/timeline-tracks.ts";

export type TrackDragOrigin = ReturnType<typeof trackMoveRange> & {
  from: number;
  height: number;
  startY: number;
  startScrollTop: number;
  startOffset: number;
};

export function trackDragPlacement(origin: TrackDragOrigin, clientY: number, scrollTop: number) {
  const { from, first, last, height, startY, startScrollTop, startOffset } = origin;
  const shift = startOffset + clientY - startY + scrollTop - startScrollTop;
  const offset = Math.min((last - from) * height, Math.max((first - from) * height, shift));
  return { from, height, offset, to: from + Math.round(offset / height) };
}

type Placement = ReturnType<typeof trackDragPlacement>;

export function trackOffset(index: number, placement: Placement | null) {
  if (!placement) return 0;
  const { from, to, height, offset } = placement;
  if (index === from) return offset;
  if (from < index && index <= to) return -height;
  if (to <= index && index < from) return height;
  return 0;
}

export function trackEdgeScroll(clientY: number, top: number, bottom: number) {
  const edge = Math.max(1, Math.min(24, (bottom - top) / 3));
  const penetration = clientY < top + edge ? (clientY - top - edge) / edge
    : clientY > bottom - edge ? (clientY - bottom + edge) / edge : 0;
  return 12 * Math.max(-1, Math.min(1, penetration));
}

type Drag = {
  id: string;
  pointer: number;
  viewport: HTMLElement;
  origin: TrackDragOrigin;
  clientY: number;
  placement: Placement | null;
};

type TrackReorderOptions = {
  getViewport: () => HTMLElement;
  getRulerBottom: () => number;
  getTracks: () => readonly TimelineTrack[];
  moveTrack: (id: string, to: number) => void;
  reorderTrack: (id: string, direction: -1 | 1) => void;
};

const rowSelector = "[data-track-row]";
const contentSelector = ".track-row-content";

function measureRows(viewport: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return [];
  const scrollTop = viewport.scrollTop;
  return Array.from(viewport.querySelectorAll<HTMLElement>(contentSelector),
    (row) => [row, row.getBoundingClientRect().top + scrollTop] as const);
}

export function createTrackReorderController({ getViewport, getRulerBottom, getTracks, moveTrack, reorderTrack }: TrackReorderOptions) {
  const placement = writable<(Placement & { id: string }) | null>(null);
  const settling = new Set<Animation>();
  let drag: Drag | null = null;
  let frame: number | null = null;
  let destroyed = false;

  function stopSettling() {
    for (const animation of settling) animation.cancel();
    settling.clear();
  }

  function settleRows(viewport: HTMLElement, before: ReturnType<typeof measureRows>) {
    if (destroyed || drag || !before.length) return;
    const scrollTop = viewport.scrollTop;
    const shifts = before.map(([row, top]) => [row, top - row.getBoundingClientRect().top - scrollTop] as const);
    for (const [row, offset] of shifts) {
      if (Math.abs(offset) < 0.5) continue;
      const animation = row.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], {
        duration: 140, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)",
      });
      settling.add(animation);
      animation.onfinish = () => settling.delete(animation);
    }
  }

  function start(event: PointerEvent, id: string) {
    if (destroyed || drag || !event.isPrimary || event.button !== 0) return;
    const tracks = getTracks();
    const from = tracks.findIndex((track) => track.id === id);
    const range = trackMoveRange(tracks, from);
    const row = (event.currentTarget as HTMLElement).closest<HTMLElement>(rowSelector);
    const content = row?.querySelector<HTMLElement>(contentSelector);
    if (!row?.offsetHeight || !content || range.first === range.last) return;
    const viewport = getViewport();
    const origin = {
      ...range, from, height: row.offsetHeight,
      startY: event.clientY, startScrollTop: viewport.scrollTop,
      startOffset: content.getBoundingClientRect().top - row.getBoundingClientRect().top,
    };
    viewport.setPointerCapture(event.pointerId);
    drag = { id, pointer: event.pointerId, viewport, origin, clientY: event.clientY, placement: null };
  }

  function slide(current: Drag) {
    const next = trackDragPlacement(current.origin, current.clientY, current.viewport.scrollTop);
    if (current.placement?.to === next.to && current.placement.offset === next.offset) return;
    current.placement = next;
    placement.set({ ...next, id: current.id });
  }

  function scrollDuringDrag() {
    if (!drag) return;
    const { viewport, clientY } = drag;
    const delta = trackEdgeScroll(clientY, getRulerBottom(), viewport.getBoundingClientRect().bottom);
    if (delta) viewport.scrollTop += delta;
    slide(drag);
    frame = requestAnimationFrame(scrollDuringDrag);
  }

  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    drag.clientY = event.clientY;
    if (!drag.placement) {
      if (Math.abs(event.clientY - drag.origin.startY) < 3) return;
      stopSettling();
    }
    slide(drag);
    if (frame === null) frame = requestAnimationFrame(scrollDuringDrag);
  }

  function clearDrag() {
    const current = drag;
    drag = null;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    placement.set(null);
    if (current?.viewport.hasPointerCapture(current.pointer)) current.viewport.releasePointerCapture(current.pointer);
  }

  async function finish(event: PointerEvent, commit: boolean) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { viewport, origin, id, placement: preview } = drag;
    const before = preview ? measureRows(viewport) : [];
    const target = commit && preview ? trackDragPlacement(origin, event.clientY, viewport.scrollTop) : null;
    clearDrag();
    // Keep the store and keyed DOM order unchanged until release.
    if (target && target.to !== origin.from) moveTrack(id, target.to);
    await tick();
    settleRows(viewport, before);
  }

  async function keydown(event: KeyboardEvent, id: string) {
    if (destroyed || drag || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const grip = event.currentTarget as HTMLButtonElement;
    const viewport = getViewport();
    const before = measureRows(viewport);
    stopSettling();
    reorderTrack(id, event.key === "ArrowUp" ? -1 : 1);
    await tick();
    if (destroyed) return;
    settleRows(viewport, before);
    grip.focus({ preventScroll: true });
    grip.closest(rowSelector)?.scrollIntoView({ block: "nearest" });
  }

  return {
    placement: readonly(placement), start, move, keydown,
    drop: (event: PointerEvent) => finish(event, true),
    cancel: (event: PointerEvent) => finish(event, false),
    destroy() {
      destroyed = true;
      clearDrag();
      stopSettling();
    },
  };
}

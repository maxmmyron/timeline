type Point = { x: number; y: number };
type Size = { width: number; height: number };
export type PreviewCamera = Point & { zoom: number };

type WheelInput = Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "ctrlKey" | "metaKey" | "shiftKey">;

export function clampPreviewPan(camera: PreviewCamera, viewport: Size, frame: Size): PreviewCamera {
  const clampAxis = (offset: number, view: number, image: number) => {
    const visible = Math.min(32, view, image);
    const limit = Math.max(0, (view + image) / 2 - visible);
    return Math.max(-limit, Math.min(limit, offset));
  };
  return {
    zoom: camera.zoom,
    x: clampAxis(camera.x, viewport.width, frame.width * camera.zoom),
    y: clampAxis(camera.y, viewport.height, frame.height * camera.zoom),
  };
}

export function wheelPreview(camera: PreviewCamera, wheel: WheelInput, cursor: Point, viewport: Size, frame: Size): PreviewCamera {
  const unit = wheel.deltaMode === 1 ? 16 : wheel.deltaMode === 2 ? viewport.height : 1;
  const dx = wheel.deltaX * unit;
  const dy = wheel.deltaY * unit;
  let next: PreviewCamera;
  if (wheel.ctrlKey || wheel.metaKey) {
    const zoom = Math.min(8, Math.max(0.25, camera.zoom * Math.exp(-(dy || dx) * 0.002)));
    const ratio = zoom / camera.zoom;
    // The cursor is relative to the viewport center, the origin of the fit view.
    next = { zoom, x: cursor.x + (camera.x - cursor.x) * ratio, y: cursor.y + (camera.y - cursor.y) * ratio };
  } else if (wheel.shiftKey) {
    next = { ...camera, x: camera.x - (dx || dy) };
  } else {
    next = { ...camera, x: camera.x - dx, y: camera.y - dy };
  }
  return clampPreviewPan(next, viewport, frame);
}

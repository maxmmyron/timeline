export const EXPORT_FORMATS = {
  auto: { label: "Auto", detail: "Choose a supported container and codec" },
  mp4: { label: "MP4", detail: "H.264 video · AAC audio" },
  webm: { label: "WebM", detail: "VP8 or VP9 video · Opus audio" },
  mkv: { label: "Matroska (MKV)", detail: "VP8/VP9 with Opus, or H.264 with AAC" },
} as const;

export type ExportFormat = keyof typeof EXPORT_FORMATS;
export type ExportSettings = { format: ExportFormat; fps: number; interpolate: boolean };
export const DEFAULT_EXPORT_SETTINGS: ExportSettings = { format: "auto", fps: 30, interpolate: true };
export const MIN_EXPORT_FPS = 1;
export const MAX_EXPORT_FPS = 120;

export function validExportFps(fps: unknown): fps is number {
  return typeof fps === "number" && Number.isFinite(fps) && fps >= MIN_EXPORT_FPS && fps <= MAX_EXPORT_FPS;
}

export function validExportDimension(size: unknown): size is number {
  return typeof size === "number" && Number.isInteger(size) && size >= 2 && size % 2 === 0;
}

import type { ExportPlan } from "#lib/export-plan.ts";

export type ExportProgress = { text: string; progress: number | null };
export type ExportResult = { blob: Blob; filename: string };
export type ExportReporter = (progress: ExportProgress) => void;

export type WorkerRequest = { plan: ExportPlan; assets: Map<string, Blob>; blur: boolean };
export type WorkerResponse =
  | { type: "unsupported" }
  | { type: "ready" }
  | { type: "progress"; status: ExportProgress }
  | { type: "preview"; bitmap: ImageBitmap }
  | { type: "done"; result: ExportResult }
  | { type: "error"; message: string };

export function exportMonitorSize(width: number, height: number) {
  const scale = Math.min(1, 480 / width, 270 / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

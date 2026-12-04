import type { ExportPlan } from "$lib/export-plan";
import { paintContext } from "$lib/export-painter";
import { renderOffline, type ExportProgress, type ExportResult } from "$lib/export-renderer";

export type WorkerRequest = { plan: ExportPlan; assets: Map<string, Blob>; blur: boolean };
export type WorkerResponse =
  | { type: "unsupported" | "ready" }
  | { type: "progress"; status: ExportProgress }
  | { type: "preview"; bitmap: ImageBitmap }
  | { type: "done"; result: ExportResult }
  | { type: "error"; message: string };

const makeCanvas = (width: number, height: number) => new OffscreenCanvas(width, height);

function supported({ plan, blur }: WorkerRequest) {
  if (typeof OffscreenCanvas === "undefined" || typeof VideoEncoder !== "function" || typeof VideoFrame !== "function" ||
      typeof createImageBitmap !== "function" || (plan.clips.some(({ clip }) => clip.type === "audio") && typeof AudioEncoder !== "function")) return false;
  try {
    const ctx = paintContext(makeCanvas(7, 7), { willReadFrequently: true });
    if (!blur) return true;
    // Some browsers expose OffscreenCanvas but not working 2D filters in a worker.
    ctx.filter = "blur(1px)";
    ctx.fillRect(3, 3, 1, 1);
    return ctx.getImageData(3, 2, 1, 1).data[3] > 0;
  } catch { return false; }
}

self.addEventListener("message", async ({ data }: MessageEvent<WorkerRequest>) => {
  const send = (message: WorkerResponse, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
  if (!supported(data)) {
    send({ type: "unsupported" });
    return;
  }
  send({ type: "ready" });
  try {
    const { plan, assets } = data;
    const ratio = Math.min(1, 480 / plan.width, 270 / plan.height);
    const preview = makeCanvas(Math.max(1, Math.round(plan.width * ratio)), Math.max(1, Math.round(plan.height * ratio)));
    const ctx = paintContext(preview, { alpha: false });
    const result = await renderOffline(plan, assets, {
      makeCanvas,
      signal: new AbortController().signal,
      report: (status) => send({ type: "progress", status }),
      monitor: (canvas) => {
        ctx.drawImage(canvas, 0, 0, preview.width, preview.height);
        const bitmap = preview.transferToImageBitmap();
        send({ type: "preview", bitmap }, [bitmap]);
      },
    });
    send({ type: "done", result });
  } catch (error) {
    send({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
}, { once: true });

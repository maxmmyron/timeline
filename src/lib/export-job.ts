import { usesVisualEffect, type ExportPlan } from "$lib/export-plan";
import type { ExportProgress, ExportResult } from "$lib/export-renderer";
import type { WorkerRequest, WorkerResponse } from "$lib/export-worker";

type Reporter = (progress: ExportProgress) => void;

async function readAssets(plan: ExportPlan, signal: AbortSignal) {
  const sources = new Map(plan.clips.map(({ src, clip }) => [src, clip.media.title]));
  const entries = await Promise.all(Array.from(sources, async ([src, title]) => {
    try {
      const response = await fetch(src, { signal });
      if (!response.ok) throw new Error(`Source returned HTTP ${response.status}`);
      return [src, await response.blob()] as const;
    } catch (cause) {
      signal.throwIfAborted();
      throw new Error(`Could not read “${title}”. Reimport the source file.`, { cause });
    }
  }));
  return new Map(entries);
}

async function renderInWorker(request: WorkerRequest, signal: AbortSignal, report: Reporter, preview: HTMLCanvasElement) {
  let worker: Worker;
  try { worker = new Worker(new URL("./export-worker.ts", import.meta.url), { type: "module" }); }
  catch { return null; }
  let abort: () => void = () => {};
  try {
    return await new Promise<ExportResult | null>((resolve, reject) => {
      let started = false;
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        switch (data.type) {
          case "unsupported": resolve(null); break;
          case "ready": started = true; break;
          case "progress": report(data.status); break;
          case "preview":
            try {
              if (preview.width !== data.bitmap.width) preview.width = data.bitmap.width;
              if (preview.height !== data.bitmap.height) preview.height = data.bitmap.height;
              preview.getContext("2d", { alpha: false })?.drawImage(data.bitmap, 0, 0);
            } finally { data.bitmap.close(); }
            break;
          case "done": resolve(data.result); break;
          case "error": reject(new Error(data.message)); break;
        }
      };
      worker.onerror = () => {
        if (started) reject(new Error("The export worker stopped unexpectedly. Try a smaller resolution."));
        else resolve(null);
      };
      worker.onmessageerror = () => reject(new Error("Could not read the export worker response."));
      worker.postMessage(request);
    });
  } finally {
    signal.removeEventListener("abort", abort);
    worker.terminate();
  }
}

export async function renderExport(plan: ExportPlan, preview: HTMLCanvasElement, signal: AbortSignal, report: Reporter) {
  signal.throwIfAborted();
  report({ text: "Preparing media…", progress: null });
  // Resolve the snapshot's object URLs before loading the heavyweight renderer or starting a worker.
  const assets = await readAssets(plan, signal);
  signal.throwIfAborted();
  // SVG filter references need a document. Use the same offline pipeline on the main thread for them.
  if (typeof Worker === "function" && typeof OffscreenCanvas === "function" && !usesVisualEffect(plan, "distort")) {
    const result = await renderInWorker({ plan, assets, blur: usesVisualEffect(plan, "blur") }, signal, report, preview);
    if (result) return result;
  }
  const [{ renderOffline }, { makeDocumentCanvas }] = await Promise.all([import("$lib/export-renderer"), import("$lib/export-painter")]);
  signal.throwIfAborted();
  const ratio = Math.min(1, 480 / plan.width, 270 / plan.height);
  preview.width = Math.max(1, Math.round(plan.width * ratio));
  preview.height = Math.max(1, Math.round(plan.height * ratio));
  const context = preview.getContext("2d", { alpha: false });
  return renderOffline(plan, assets, {
    makeCanvas: makeDocumentCanvas, signal, report, yieldToUI: true,
    monitor: (canvas) => context?.drawImage(canvas, 0, 0, preview.width, preview.height),
  });
}

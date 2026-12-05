import {
  ALL_FORMATS, AudioSampleSource, BlobSource, BufferTarget, CanvasSource,
  Input, MkvOutputFormat, Mp4OutputFormat, Output, WebMOutputFormat,
  canEncodeAudio, canEncodeVideo, type AudioCodec, type VideoCodec,
} from "mediabunny";
import { sampleClipFrame } from "$lib/clip-frame";
import { getClipSourceBounds } from "$lib/clip-timing";
import { EXPORT_SAMPLE_RATE, makeAudioMixer, makeAudioRender } from "$lib/export-audio";
import { outputFrameCount, type ExportClip, type ExportPlan } from "$lib/export-plan";
import { EXPORT_FORMATS } from "$lib/export-settings";
import { makeVideoSampler, type ExportVideoFrame } from "$lib/export-video";
import { makeVideoPainter, paintContext, type CanvasFactory, type PaintContext, type VisualSample } from "$lib/export-painter";


export type ExportProgress = { text: string; progress: number | null };
export type ExportResult = { blob: Blob; filename: string };
type RendererOptions = {
  makeCanvas: CanvasFactory;
  signal: AbortSignal;
  report: (status: ExportProgress) => void;
  monitor?: (canvas: ReturnType<CanvasFactory>) => void;
  yieldToUI?: boolean;
};
type Decoder = { origin: number; sampler?: ReturnType<typeof makeVideoSampler> };
type VideoSource = { item: ExportClip; image?: ImageBitmap; staticLayer?: boolean; decoder?: Decoder };
type ActiveLayer = { source: VideoSource; sample: VisualSample };

function isStaticStill(clip: ExportClip["clip"]) {
  if (clip.type !== "image") return false;
  const channels = [clip.matrix[0], clip.matrix[3], clip.matrix[4], clip.matrix[5]];
  const still = (channel: App.Automation) => channel.curves.every((point) => point[1] === channel.curves[0][1]);
  return channels.every(still) && (typeof clip.rotation !== "object" || still(clip.rotation)) &&
    (clip.effects ?? []).every((effect) => !effect.enabled || effect.points.every(({ y }) => y === effect.points[0].y));
}

const sameLayers = (cached: VideoSource[] | undefined, active: ActiveLayer[], count: number) =>
  cached?.length === count && cached.every((source, index) => source === active[index].source);

const formats = [
  { container: "webm", video: "vp8", audio: "opus", format: () => new WebMOutputFormat() },
  { container: "mp4", video: "avc", audio: "aac", format: () => new Mp4OutputFormat() },
  { container: "webm", video: "vp9", audio: "opus", format: () => new WebMOutputFormat() },
  { container: "mkv", video: "vp8", audio: "opus", format: () => new MkvOutputFormat() },
  { container: "mkv", video: "avc", audio: "aac", format: () => new MkvOutputFormat() },
  { container: "mkv", video: "vp9", audio: "opus", format: () => new MkvOutputFormat() },
] satisfies { container: Exclude<ExportPlan["format"], "auto">; video: VideoCodec; audio: AudioCodec; format: () => Mp4OutputFormat | WebMOutputFormat | MkvOutputFormat }[];
const audioBitrate = 128_000;

async function selectEncoder(plan: ExportPlan, hasAudio: boolean) {
  const videoBitrate = Math.min(32_000_000, Math.max(1_000_000, plan.width * plan.height * plan.fps * 0.13));
  for (const { container, video, audio, format } of formats) {
    if (plan.format === "auto" ? container === "mkv" : plan.format !== container) continue;
    if (!await canEncodeVideo(video, { width: plan.width, height: plan.height, bitrate: videoBitrate, frameRate: plan.fps, latencyMode: "quality" })) continue;
    if (hasAudio && !await canEncodeAudio(audio, { numberOfChannels: 2, sampleRate: EXPORT_SAMPLE_RATE, bitrate: audioBitrate })) continue;
    return { video, audio, format: format(), videoBitrate };
  }
  const label = plan.format === "auto" ? "" : ` for ${EXPORT_FORMATS[plan.format].label}`;
  throw new Error(`No compatible WebCodecs encoder is available${label} at ${plan.width} × ${plan.height}, ${plan.fps} fps${hasAudio ? " with audio" : ""}. Try a different format, a lower resolution or frame rate, or another browser.`);
}

export async function renderOffline(plan: ExportPlan, assets: ReadonlyMap<string, Blob>, { makeCanvas, signal, report, monitor, yieldToUI }: RendererOptions): Promise<ExportResult> {
  if (typeof VideoEncoder !== "function" || typeof VideoFrame !== "function") {
    throw new Error("Export requires WebCodecs video encoding. Open this editor over HTTPS or localhost in a supported browser.");
  }
  signal.throwIfAborted();
  const job = new AbortController();
  const work = job.signal;
  const inputs: Input[] = [];
  const visuals: VideoSource[] = [];
  const decoders = new Map<string, Decoder>();
  const mixers: ReturnType<typeof makeAudioMixer>[] = [];
  let output: Output | undefined;
  let painter: ReturnType<typeof makeVideoPainter> | undefined;
  const abort = () => {
    job.abort(signal.reason);
    for (const input of inputs) input.dispose();
    if (output && (output.state === "started" || output.state === "finalizing")) void output.cancel().catch(() => {});
  };
  signal.addEventListener("abort", abort, { once: true });

  const media = new Map<string, { input: Input<BlobSource>; origin: number }>();
  try {
    report({ text: "Preparing encoder…", progress: null });
    for (const item of plan.clips) {
      const clip = item.clip;
      try {
        work.throwIfAborted();
        const blob = assets.get(item.src)!;
        if (clip.type === "image") {
          const image = await createImageBitmap(blob);
          visuals.push({ item, image, staticLayer: isStaticStill(clip) });
          continue;
        }
        let asset = media.get(item.src);
        if (!asset) {
          const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
          inputs.push(input);
          const origin = Math.max(0, await input.getFirstTimestamp());
          asset = { input, origin };
          media.set(item.src, asset);
        }
        if (clip.type === "video") {
          // Layers with the same source and trimmed clock can use a single decoded frame.
          const key = JSON.stringify([item.src, clip.offset, clip.start, clip.end, clip.media.duration]);
          let decoder = decoders.get(key);
          if (!decoder) {
            const track = await asset.input.getPrimaryVideoTrack();
            if (!track || !await track.canDecode()) throw new Error("Unsupported video codec");
            const { origin } = asset;
            const { start, end } = getClipSourceBounds(clip, origin);
            const sampler = makeVideoSampler(track, start, end, plan.interpolate);
            decoder = { origin, sampler };
            decoders.set(key, decoder);
          }
          visuals.push({ item, decoder });
        } else {
          const track = await asset.input.getPrimaryAudioTrack();
          // Import can create a companion audio clip for a silent video.
          if (!track && "videoSrc" in clip.media) continue;
          if (!track || !await track.canDecode()) throw new Error("Unsupported audio codec");
          mixers.push(makeAudioMixer(clip, track, asset.origin, plan.volume));
        }
      } catch (cause) {
        work.throwIfAborted();
        throw new Error(`Could not decode “${clip.media.title}” for export. Try reimporting it in a WebCodecs-compatible format.`, { cause });
      }
    }
    work.throwIfAborted();
    if (mixers.length && typeof AudioEncoder !== "function") throw new Error("This browser does not support WebCodecs audio encoding.");
    const encoder = await selectEncoder(plan, mixers.length > 0);
    work.throwIfAborted();
    const canvas = makeCanvas(plan.width, plan.height);
    const ctx = paintContext(canvas, { alpha: false });
    const composite = painter = makeVideoPainter(makeCanvas);

    const { fps } = plan;
    const frameCount = outputFrameCount(plan.duration, fps);
    const encodedFrames = new Uint8Array(frameCount);
    let frameCountMismatch = false;
    const target = new BufferTarget();
    output = new Output({ format: encoder.format, target });
    const video = new CanvasSource(canvas, {
      codec: encoder.video, bitrate: encoder.videoBitrate, latencyMode: "quality",
      onEncodedPacket(packet) {
        const index = Math.round(packet.timestamp * fps);
        if (index < 0 || index >= frameCount || encodedFrames[index] || Math.abs(packet.timestamp - index / fps) > 0.000002) frameCountMismatch = true;
        else encodedFrames[index] = 1;
      },
    });
    output.addVideoTrack(video, { frameRate: fps });
    const audio = mixers.length ? new AudioSampleSource({ codec: encoder.audio, bitrate: audioBitrate }) : null;
    if (audio) output.addAudioTrack(audio);
    await output.start();

    const renderAudioUntil = audio && makeAudioRender(mixers, plan.duration, audio);
    report({ text: `Rendering ${frameCount} frames…`, progress: 0 });
    let lastUpdate = performance.now();
    let lastYield = lastUpdate;
    let background: PaintContext | undefined;
    let backgroundLayers: VideoSource[] | undefined;
    let previousStatic: VideoSource[] | undefined;
    const active: ActiveLayer[] = [];
    const frames = new Map<Decoder, ExportVideoFrame | null>();
    for (let index = 0; index < frameCount; index++) {
      work.throwIfAborted();
      const at = index / fps;
      active.length = 0;
      for (const source of visuals) {
        const sample = sampleClipFrame(source.item.clip, at, plan.volume);
        if (sample?.kind === "visual") active.push({ source, sample });
        else if (at >= source.item.clip.offset) {
          if (source.image) {
            composite.forget(source.item);
            source.image.close();
            source.image = undefined;
          }
          if (source.decoder?.sampler) {
            await source.decoder.sampler.close();
            source.decoder.sampler = undefined;
          }
        }
      }
      const firstMoving = active.findIndex(({ source }) => !source.staticLayer);
      if (firstMoving === -1) {
        // The canvas already contains the right pixels, but still submit a new frame.
        if (!sameLayers(previousStatic, active, active.length)) {
          composite.clear(ctx);
          for (const { source, sample } of active) composite.paint(ctx, source.item, sample, source.image);
          previousStatic = active.map(({ source }) => source);
        }
      } else {
        previousStatic = undefined;
        // Only cache the backmost static layers; moving clips must keep their z-order.
        if (firstMoving > 0) {
          background ??= paintContext(makeCanvas(plan.width, plan.height), { alpha: false });
          if (!sameLayers(backgroundLayers, active, firstMoving)) {
            composite.clear(background);
            const layers = active.slice(0, firstMoving);
            for (const { source, sample } of layers) composite.paint(background, source.item, sample, source.image);
            backgroundLayers = layers.map(({ source }) => source);
          }
          ctx.drawImage(background.canvas, 0, 0);
        } else composite.clear(ctx);
        frames.clear();
        for (let i = firstMoving; i < active.length; i++) {
          const { source, sample } = active[i];
          const decoder = source.decoder;
          if (decoder && !frames.has(decoder)) {
            try {
              frames.set(decoder, await decoder.sampler!.at(sample.sourceTime + decoder.origin));
            } catch (cause) {
              work.throwIfAborted();
              throw new Error(`Could not decode a video frame for “${source.item.clip.media.title}” at ${at.toFixed(2)} s. Try re-encoding the source file.`, { cause });
            }
          }
          work.throwIfAborted();
          composite.paint(ctx, source.item, sample, source.image, decoder && frames.get(decoder));
        }
      }
      await video.add(at, 1 / fps);
      // Feed both muxer tracks in time order without tying DSP blocks to video frames.
      if (renderAudioUntil) await renderAudioUntil((index + 1) / fps, work);
      const now = performance.now();
      if (now - lastUpdate >= 100 || index === frameCount - 1) {
        monitor?.(canvas);
        report({ text: `Rendered ${index + 1} / ${frameCount} frames`, progress: (index + 1) / frameCount });
        lastUpdate = now;
      }
      if (yieldToUI && now - lastYield >= 16) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
    work.throwIfAborted();
    report({ text: "Finalizing video…", progress: null });
    await output.finalize();
    work.throwIfAborted();
    if (frameCountMismatch || encodedFrames.includes(0)) throw new Error("The encoder did not produce exactly one packet per output frame. Try a smaller resolution or a different browser.");
    if (!target.buffer?.byteLength) throw new Error("The encoder produced an empty file. Try a smaller resolution.");
    return { blob: new Blob([target.buffer], { type: encoder.format.mimeType }), filename: `timeline${encoder.format.fileExtension}` };
  } catch (cause) {
    work.throwIfAborted();
    throw cause;
  } finally {
    signal.removeEventListener("abort", abort);
    job.abort();
    for (const input of inputs) input.dispose();
    for (const source of visuals) source.image?.close();
    await Promise.allSettled(Array.from(decoders.values(), (decoder) => decoder.sampler?.close()));
    await Promise.allSettled(mixers.map((mixer) => mixer.close()));
    if (output && output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
    painter?.dispose();

  }
}

import { VideoSampleSink, type InputVideoTrack, type VideoSample } from "mediabunny";

export type ExportVideoFrame = { frame: VideoSample; blend?: { next: VideoSample; weight: number } };

// WebM can round presentation timestamps to milliseconds. Treat sub-ms rounding
// as an exact hit rather than blending nearly identical timeline timestamps.
const timestampTolerance = 0.0005 + 1e-9;

export function makeVideoSampler(track: InputVideoTrack, start: number, end: number, interpolate: boolean) {
  const sink = new VideoSampleSink(track);
  let iterator: ReturnType<VideoSampleSink["samples"]> | undefined;
  let current: VideoSample | undefined;
  let next: VideoSample | undefined;
  let ended = false;

  async function advance() {
    if (ended) return;
    iterator ??= sink.samples(start, end);
    const result = await iterator.next();
    if (result.done) ended = true;
    else next = result.value;
  }

  return {
    // Requests are in presentation order. Hold only the two decoded frames that
    // bracket the requested source time, and never blend past the trim end.
    async at(timestamp: number): Promise<ExportVideoFrame | null> {
      if (!next) await advance();
      while (next && next.timestamp <= timestamp + timestampTolerance) {
        current?.close();
        current = next;
        next = undefined;
        await advance();
      }
      if (!current) return null;
      const span = next ? next.timestamp - current.timestamp : 0;
      const elapsed = timestamp - current.timestamp;
      if (interpolate && next && span > 0 && elapsed > timestampTolerance) {
        return { frame: current, blend: { next, weight: Math.min(1, elapsed / span) } };
      }
      return { frame: current };
    },
    async close() {
      ended = true;
      current?.close();
      next?.close();
      current = next = undefined;
      const closing = iterator;
      iterator = undefined;
      await closing?.return();
    },
  };
}

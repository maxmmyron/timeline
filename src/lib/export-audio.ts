import { AudioSample, AudioSampleSink, type AudioSampleSource, type InputAudioTrack } from "mediabunny";
import { bitDepth, clipProgress, quantizer, sampleEffects } from "$lib/effects";
import { lerpAutomation } from "$lib/utils";
import type { RenderClip } from "$lib/clip-frame";

export const EXPORT_SAMPLE_RATE = 48_000;
const AUTOMATION_BLOCK = 128;
const OUTPUT_BLOCK = 2048;
const sampleBoundary = (seconds: number) => Math.ceil(seconds * EXPORT_SAMPLE_RATE - 1e-9);

export function makeAudioRender(mixers: ReturnType<typeof makeAudioMixer>[], duration: number, output: Pick<AudioSampleSource, "add">) {
  const total = sampleBoundary(duration);
  const buffer = new Float32Array(OUTPUT_BLOCK * 2);
  let cursor = 0;
  return async (until: number, signal: AbortSignal) => {
    const limit = Math.min(total, sampleBoundary(until));
    while (cursor < limit) {
      signal.throwIfAborted();
      const size = Math.min(OUTPUT_BLOCK, total - cursor);
      const pcm = buffer.subarray(0, size * 2);
      pcm.fill(0);
      const left = pcm.subarray(0, size);
      const right = pcm.subarray(size);
      for (const mixer of mixers) await mixer.add(left, right, cursor, signal);
      const sample = new AudioSample({ data: pcm, format: "f32-planar", numberOfChannels: 2, sampleRate: EXPORT_SAMPLE_RATE, timestamp: cursor / EXPORT_SAMPLE_RATE });
      try { await output.add(sample); } finally { sample.close(); }
      cursor += size;
    }
  };
}

type DecodedAudio = { timestamp: number; end: number; rate: number; channels: Float32Array[] };

export function stereoGains(pan: number, mono: boolean): [number, number] {
  const clamped = Math.max(-1, Math.min(1, pan));
  const angle = mono ? (clamped + 1) * Math.PI / 4 : (clamped <= 0 ? clamped + 1 : clamped) * Math.PI / 2;
  return [Math.cos(angle), Math.sin(angle)];
}

function valueAt(samples: Float32Array, position: number) {
  const index = Math.max(0, Math.min(samples.length - 1, Math.floor(position)));
  const from = samples[index];
  return from + ((samples[index + 1] ?? from) - from) * (position - index);
}

function shaper(sample: number, curve: Float32Array) {
  const position = (Math.max(-1, Math.min(1, sample)) + 1) * (curve.length - 1) / 2;
  return valueAt(curve, position);
}

export function makeAudioMixer(clip: RenderClip<App.AudioClip>, track: InputAudioTrack, origin: number, volume: number) {
  const sourceStart = origin + clip.start;
  const duration = clip.media.duration - clip.start - clip.end;
  const sourceEnd = sourceStart + duration;
  const first = sampleBoundary(clip.offset);
  const last = sampleBoundary(clip.offset + duration);
  let iterator: ReturnType<AudioSampleSink["samples"]> | undefined;
  let decoded: DecodedAudio | undefined;
  let exhausted = false;
  const [monoLeft, monoRight] = stereoGains(clip.pan, true);
  const [stereoLeft, stereoRight] = stereoGains(clip.pan, false);

  async function loadNext(signal: AbortSignal) {
    iterator ??= new AudioSampleSink(track).samples(sourceStart, sourceEnd);
    const next = await iterator.next();
    if (next.done) {
      decoded = undefined;
      exhausted = true;
      return;
    }
    const sample = next.value;
    try {
      signal.throwIfAborted();
      const channels = Array.from({ length: sample.numberOfChannels }, (_, planeIndex) => {
        const channel = new Float32Array(sample.numberOfFrames);
        sample.copyTo(channel, { planeIndex, format: "f32-planar" });
        return channel;
      });
      decoded = { timestamp: sample.timestamp, end: sample.timestamp + sample.duration, rate: sample.sampleRate, channels };
    } finally { sample.close(); }
  }

  async function close() {
    decoded = undefined;
    exhausted = true;
    const closing = iterator;
    iterator = undefined;
    await closing?.return();
  }

  return {
    async add(left: Float32Array, right: Float32Array, blockStart: number, signal: AbortSignal) {
      const start = Math.max(first, blockStart);
      const end = Math.min(last, blockStart + left.length);
      for (let step = start; step < end && !exhausted;) {
        const at = step / EXPORT_SAMPLE_RATE;
        const sourceTime = sourceStart + at - clip.offset;
        while (!exhausted && (!decoded || sourceTime >= decoded.end - 1e-9)) await loadNext(signal);
        if (!decoded) break;
        if (sourceTime < decoded.timestamp - 1e-9) {
          step = Math.max(step + 1, Math.ceil((decoded.timestamp - sourceStart + clip.offset) * EXPORT_SAMPLE_RATE - 1e-9));
          continue;
        }
        const stop = Math.max(step + 1, Math.min(end, step + AUTOMATION_BLOCK, Math.ceil((decoded.end - sourceStart + clip.offset) * EXPORT_SAMPLE_RATE - 1e-9)));
        const channel = decoded.channels;
        const mono = channel.length === 1;
        const stages = sampleEffects(clip.effects ?? [], clipProgress(clip, at)).flatMap<number | Float32Array>(({ kind, amount }) => {
          if (kind === "fade-in" || kind === "fade-out") return [amount];
          if (kind === "bitcrush") {
            const curve = quantizer(bitDepth(amount));
            return curve ? [curve] : [];
          }
          return [];
        });
        const fromGain = lerpAutomation(clip.volume, clip.offset, at) * volume;
        const gainStep = (lerpAutomation(clip.volume, clip.offset, stop / EXPORT_SAMPLE_RATE) * volume - fromGain) / (stop - step);
        for (let i = step; i < stop; i++) {
          const position = (sourceStart + i / EXPORT_SAMPLE_RATE - clip.offset - decoded.timestamp) * decoded.rate;
          let l = valueAt(channel[0], position);
          let r = mono ? l : valueAt(channel[1], position);
          // Downmix the common center and surround layouts into the stereo export.
          if (channel.length === 3 || channel.length === 5 || channel.length >= 6) {
            const center = valueAt(channel[2], position) * Math.SQRT1_2;
            l += center;
            r += center;
          }
          if (channel.length >= 4) {
            const surround = channel.length >= 6 ? 4 : channel.length - 2;
            l += valueAt(channel[surround], position) * Math.SQRT1_2;
            r += valueAt(channel[surround + 1], position) * Math.SQRT1_2;
          }
          for (const stage of stages) {
            if (typeof stage === "number") { l *= stage; r *= stage; }
            else { l = shaper(l, stage); r = shaper(r, stage); }
          }
          const gain = fromGain + (i - step) * gainStep;
          const index = i - blockStart;
          if (mono) {
            left[index] += l * monoLeft * gain;
            right[index] += r * monoRight * gain;
          } else if (clip.pan <= 0) {
            left[index] += (l + r * stereoLeft) * gain;
            right[index] += r * stereoRight * gain;
          } else {
            left[index] += l * stereoLeft * gain;
            right[index] += (r + l * stereoRight) * gain;
          }
        }
        step = stop;
      }
      if (blockStart + left.length >= last && iterator) await close();
    },
    close,
  };
}

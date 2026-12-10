import { expect, it, vi } from "vitest";
import { EXPORT_SAMPLE_RATE, makeAudioMixer, makeAudioRender } from "#lib/export-audio.ts";
import { AudioSample, AudioSampleSink, InputAudioTrack } from "mediabunny";
import { createClip } from "#lib/utils.ts";

it.each([30, 29.97])("writes contiguous sample-clock blocks and trims the tail at %s fps", async (fps) => {
  const blocks: { start: number; size: number; left: number; right: number }[] = [];
  const mixer = {
    async add(left: Float32Array, right: Float32Array) {
      left[0] = 0.5;
      right[0] = -0.25;
    },
    async close() {},
  };
  const renderUntil = makeAudioRender([mixer], 0.07, {
    async add(sample: AudioSample) {
      const first = new Float32Array(1);
      sample.copyTo(first, { planeIndex: 0, frameCount: 1 });
      const left = first[0];
      sample.copyTo(first, { planeIndex: 1, frameCount: 1 });
      blocks.push({ start: sample.timestamp * EXPORT_SAMPLE_RATE, size: sample.numberOfFrames, left, right: first[0] });
    },
  });
  const { signal } = new AbortController();
  await renderUntil(1 / fps, signal);
  expect(blocks).toHaveLength(1);
  await renderUntil(2 / fps, signal);
  await renderUntil(3 / fps, signal);
  await renderUntil(4 / fps, signal);
  expect(blocks).toEqual([
    { start: 0, size: 2048, left: 0.5, right: -0.25 },
    { start: 2048, size: 1312, left: 0.5, right: -0.25 },
  ]);
});

it("mixes only samples inside a fractional trim and respects the source timestamp origin", async () => {
  const rate = EXPORT_SAMPLE_RATE;
  const origin = 2;
  const clip = createClip<"audio">({ type: "audio", duration: 9 / rate, title: "Ramp", uuid: "ramp", audioSrc: "blob:ramp" }, {
    offset: 2.25 / rate, start: 1.5 / rate, end: 2.25 / rate,
  });
  clip.pan = -1;
  const samples = vi.spyOn(AudioSampleSink.prototype, "samples").mockImplementation(async function* () {
    yield new AudioSample({
      data: Float32Array.from({ length: 9 }, (_, i) => i / 10), format: "f32-planar",
      numberOfChannels: 1, sampleRate: rate, timestamp: origin,
    });
  });
  const mixer = makeAudioMixer(clip, Object.create(InputAudioTrack.prototype), origin, 1);
  const left = new Float32Array(10), right = new Float32Array(10);
  const { signal } = new AbortController();
  try {
    await mixer.add(left.subarray(0, 5), right.subarray(0, 5), 0, signal);
    await mixer.add(left.subarray(5), right.subarray(5), 5, signal);
    expect(samples).toHaveBeenCalledTimes(1);
    const [from, to] = samples.mock.calls[0];
    expect(from).toBeCloseTo(origin + 1.5 / rate, 12);
    expect(to).toBeCloseTo(origin + 6.75 / rate, 12);
    expect([...left].map((value) => Math.round(value * 1000))).toEqual([0, 0, 0, 225, 325, 425, 525, 625, 0, 0]);
    expect(right.every((value) => value === 0)).toBe(true);
  } finally {
    await mixer.close();
    samples.mockRestore();
  }
});

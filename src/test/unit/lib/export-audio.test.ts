import { expect, it } from "vitest";
import { EXPORT_SAMPLE_RATE, makeAudioRender } from "$lib/export-audio";
import type { AudioSample } from "mediabunny";

it("writes contiguous sample-clock blocks and trims the tail independently of the frame grid", async () => {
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
  await renderUntil(1 / 30, signal);
  expect(blocks).toHaveLength(1);
  await renderUntil(2 / 30, signal);
  await renderUntil(3 / 30, signal);
  expect(blocks).toEqual([
    { start: 0, size: 2048, left: 0.5, right: -0.25 },
    { start: 2048, size: 1312, left: 0.5, right: -0.25 },
  ]);
});

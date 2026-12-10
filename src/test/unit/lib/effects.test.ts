import { bitDepth, createAudioEffects, createEffect, effectKinds, quantizer, sampleCurve, sampleEffects, videoFilter } from "#lib/effects.ts";
import { clipProgress } from "#lib/clip-timing.ts";
import { createClip } from "#lib/utils.ts";
import { describe, expect, it, vi } from "vitest";

describe("clip effect automation", () => {
  it("samples a smooth bounded cubic through the authored keys", () => {
    const points = [{ x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 0.5 }];
    expect(sampleCurve(points, -1)).toBe(0);
    expect(sampleCurve(points, 0.125)).toBeCloseTo(0.15625);
    expect(sampleCurve(points, 0.125, false)).toBeCloseTo(0.25);
    expect(sampleCurve(points, 0.5)).toBe(1);
    expect(sampleCurve(points, 0.75)).toBe(0.75);
    expect(sampleCurve(points, 2)).toBe(0.5);
  });

  it("uses the trimmed duration and places default fades at opposite ends", () => {
    const clip = createClip<"audio">({ type: "audio", duration: 10, uuid: "audio", title: "Audio", audioSrc: "blob:audio" }, { offset: 5, start: 2, end: 4 });
    const fadeIn = createEffect("fade-in");
    const fadeOut = createEffect("fade-out");
    expect(clipProgress(clip, 5)).toBe(0);
    expect(clipProgress(clip, 7)).toBe(0.5);
    expect(clipProgress(clip, 10)).toBe(1);
    expect(sampleCurve(fadeIn.points, 0)).toBe(0);
    expect(sampleCurve(fadeIn.points, 0.25)).toBe(1);
    expect(sampleCurve(fadeOut.points, 0.75)).toBe(1);
    expect(sampleCurve(fadeOut.points, 1)).toBe(0);
  });

  it("keeps enabled visual filters ordered and skips bypassed filters", () => {
    const blur = createEffect("blur");
    const distort = createEffect("distort");
    const fade = createEffect("fade-out");
    const samples = sampleEffects([distort, { ...blur, enabled: false }, fade], 0.75);
    expect(videoFilter(samples, "clip")).toBe(`url(#distort-clip-${distort.id}) opacity(1)`);
    expect(videoFilter(sampleEffects([blur], 0), "clip")).toMatch(/^blur\(4\.2/);
    expect(effectKinds("video")).not.toContain("bitcrush");
    expect(effectKinds("audio")).not.toContain("blur");
  });
});

describe("audio effects", () => {
  it("bypasses quantization at zero and reduces the number of amplitude levels at full amount", () => {
    expect(quantizer(bitDepth(0))).toBeNull();
    expect(new Set(quantizer(bitDepth(1))).size).toBe(7);
    expect(quantizer(3)?.[4096]).toBeCloseTo(0);
  });

  it("updates the audio nodes without reconnecting until the filter chain changes", () => {
    const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    const source = node();
    const output = node();
    const gain = { ...node(), gain: { value: 1, setTargetAtTime: vi.fn() } };
    const crusher = { ...node(), curve: null };
    const ctx = { currentTime: 2, createGain: vi.fn(() => gain), createWaveShaper: vi.fn(() => crusher) };
    const chain = createAudioEffects(ctx as unknown as AudioContext, source as unknown as AudioNode, output as unknown as AudioNode);
    const fade = { id: "fade", kind: "fade-in", amount: 0 } as const;
    const crush = { id: "crush", kind: "bitcrush", amount: 1 } as const;

    chain.update([fade, crush]);
    expect(source.connect).toHaveBeenLastCalledWith(gain);
    expect(gain.connect).toHaveBeenLastCalledWith(crusher);
    expect(crusher.connect).toHaveBeenLastCalledWith(output);
    expect(gain.gain.value).toBe(0);
    chain.update([{ ...fade, amount: 0.5 }, { ...crush, amount: 0 }]);
    expect(source.disconnect).not.toHaveBeenCalled();
    expect(gain.gain.setTargetAtTime).toHaveBeenCalledWith(0.5, 2, 0.01);
    expect(crusher.curve).toBeNull();

    chain.update([crush]);
    expect(source.disconnect).toHaveBeenCalledTimes(1);
    expect(source.connect).toHaveBeenLastCalledWith(crusher);
    chain.update([]);
    expect(source.connect).toHaveBeenLastCalledWith(output);
    chain.disconnect();
  });
});

import { v4 as uuid } from "uuid";

export type EffectKind = "fade-in" | "fade-out" | "blur" | "distort" | "bitcrush";
export type EffectPoint = { x: number; y: number };
export type ClipEffect = { id: string; kind: EffectKind; enabled: boolean; points: EffectPoint[]; window?: [number, number] };
export type EffectSample = { id: string; kind: EffectKind; amount: number };

export const effectLabels: Record<EffectKind, string> = {
  "fade-in": "Fade in", "fade-out": "Fade out", blur: "Blur", distort: "Distort", bitcrush: "Bitcrush",
};

export const effectKinds = (type: App.MediaType): readonly EffectKind[] =>
  type === "audio" ? ["fade-in", "fade-out", "bitcrush"] : ["fade-in", "fade-out", "blur", "distort"];

export function createEffect(kind: EffectKind): ClipEffect {
  const amount = kind === "bitcrush" ? 0.65 : 0.35;
  const points = kind === "fade-in" ? [{ x: 0, y: 0 }, { x: 0.25, y: 1 }, { x: 1, y: 1 }]
    : kind === "fade-out" ? [{ x: 0, y: 1 }, { x: 0.75, y: 1 }, { x: 1, y: 0 }]
    : [{ x: 0, y: amount }, { x: 1, y: amount }];
  return { id: uuid(), kind, enabled: true, points };
}

export const unit = (value: number) => Math.max(0, Math.min(1, value));

// Cubic smoothstep segments form a C1 spline with no overshoot between keys.
export function sampleCurve(points: readonly EffectPoint[], position: number): number {
  if (!points.length) return 0;
  if (position <= points[0].x) return points[0].y;
  for (let i = 1; i < points.length; i++) {
    const right = points[i];
    if (position <= right.x) {
      const left = points[i - 1];
      const t = (position - left.x) / (right.x - left.x);
      return left.y + (right.y - left.y) * t * t * (3 - 2 * t);
    }
  }
  return points[points.length - 1].y;
}

export function clipProgress(clip: Pick<App.Clip, "offset" | "start" | "end" | "media">, time: number) {
  const duration = clip.media.duration - clip.start - clip.end;
  return duration > 0 ? unit((time - clip.offset) / duration) : 0;
}

export function effectProgress(effect: ClipEffect, progress: number) {
  const [start, end] = effect.window ?? [0, 1];
  return start + (end - start) * progress;
}

// Preview and future export backends can consume the same ordered parameters.
export function sampleEffects(effects: readonly ClipEffect[], progress: number): EffectSample[] {
  return effects.filter((effect) => effect.enabled).map((effect) => ({ id: effect.id, kind: effect.kind, amount: sampleCurve(effect.points, effectProgress(effect, progress)) }));
}

export function videoFilter(samples: readonly EffectSample[], clipId: string) {
  return samples.map(({ id, kind, amount }) => {
    switch (kind) {
      case "fade-in":
      case "fade-out": return `opacity(${amount})`;
      case "blur": return `blur(${(12 * amount).toFixed(3)}px)`;
      case "distort": return amount > 0 ? `url(#distort-${clipId}-${id})` : "";
      default: return "";
    }
  }).filter(Boolean).join(" ") || undefined;
}

export const bitDepth = (amount: number) => 16 - Math.round(unit(amount) * 13);

type Quantizer = NonNullable<WaveShaperNode["curve"]>;
const quantizers = new Map<number, Quantizer>();
export function quantizer(bits: number): Quantizer | null {
  if (bits >= 16) return null;
  const cached = quantizers.get(bits);
  if (cached) return cached;
  const levels = 2 ** (bits - 1) - 1;
  const curve = Float32Array.from({ length: 8193 }, (_, i) => Math.round((i / 4096 - 1) * levels) / levels);
  quantizers.set(bits, curve);
  return curve;
}

export function createAudioEffects(context: AudioContext, source: AudioNode, output: AudioNode) {
  let chain: { id: string; node: GainNode | WaveShaperNode; value: number }[] = [];
  let connected = false;

  function disconnect() {
    source.disconnect();
    for (const { node } of chain) node.disconnect();
  }

  return {
    update(samples: readonly EffectSample[]) {
      const audio = samples.filter(({ kind }) => kind === "fade-in" || kind === "fade-out" || kind === "bitcrush");
      if (!connected || audio.length !== chain.length || audio.some(({ id }, i) => id !== chain[i].id)) {
        if (connected) disconnect();
        chain = audio.map(({ id, kind, amount }) => {
          if (kind === "bitcrush") {
            const node = context.createWaveShaper();
            const value = bitDepth(amount);
            node.curve = quantizer(value);
            return { id, node, value };
          }
          const node = context.createGain();
          node.gain.value = amount;
          return { id, node, value: amount };
        });
        let upstream = source;
        for (const { node } of chain) {
          upstream.connect(node);
          upstream = node;
        }
        upstream.connect(output);
        connected = true;
      }
      for (const [i, { kind, amount }] of audio.entries()) {
        const stage = chain[i];
        const value = kind === "bitcrush" ? bitDepth(amount) : amount;
        if (stage.value === value) continue;
        stage.value = value;
        if ("gain" in stage.node) stage.node.gain.setTargetAtTime(value, context.currentTime, 0.01);
        else stage.node.curve = quantizer(value);
      }
    },
    disconnect,
  };
}

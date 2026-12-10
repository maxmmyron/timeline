import type { ExportVideoFrame } from "#lib/export-video.ts";
import { videoFilter } from "#lib/effects.ts";
import type { sampleClipFrame } from "#lib/clip-frame.ts";
import type { ExportClip } from "#lib/export-plan.ts";

type Surface = HTMLCanvasElement | OffscreenCanvas;
export type PaintContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type CanvasFactory = (width: number, height: number) => Surface;
export type VisualSample = Extract<ReturnType<typeof sampleClipFrame>, { kind: "visual" }>;

const SVG = "http://www.w3.org/2000/svg";
const stillCachePixels = 12_000_000;

export function makeDocumentCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function paintContext(canvas: Surface, options?: CanvasRenderingContext2DSettings): PaintContext {
  const context = canvas.getContext("2d", options);
  if (!context) throw new Error("Cannot create an export canvas. Try a smaller resolution.");
  return context;
}

export function makeVideoPainter(makeCanvas: CanvasFactory) {
  const scratch = makeCanvas(1, 1);
  const layer = paintContext(scratch);
  let blendLayer: PaintContext | undefined;
  const stills = new Map<ExportClip, Surface>();
  let cachedPixels = 0;
  let svg: SVGSVGElement | undefined;
  let defs: SVGDefsElement;
  const prefix = `export-${crypto.randomUUID()}`;
  const maps = new Map<string, { offset: SVGFEOffsetElement; map: SVGFEDisplacementMapElement }>();

  function setDistortion(id: string, amount: number, pad: number) {
    if (!svg) {
      svg = document.createElementNS(SVG, "svg");
      svg.setAttribute("aria-hidden", "true");
      svg.style.cssText = "position:absolute;width:0;height:0;pointer-events:none";
      defs = document.createElementNS(SVG, "defs");
      svg.append(defs);
      document.body.append(svg);
    }
    let stages = maps.get(id);
    if (!stages) {
      const filter = document.createElementNS(SVG, "filter");
      filter.id = `distort-${id}`;
      for (const [key, value] of Object.entries({ x: "-20%", y: "-20%", width: "140%", height: "140%", "color-interpolation-filters": "sRGB" })) filter.setAttribute(key, value);
      const turbulence = document.createElementNS(SVG, "feTurbulence");
      for (const [key, value] of Object.entries({ type: "fractalNoise", baseFrequency: "0.022", numOctaves: "2", seed: "5", result: "noise" })) turbulence.setAttribute(key, value);
      const offset = document.createElementNS(SVG, "feOffset");
      offset.setAttribute("in", "noise");
      offset.setAttribute("result", "aligned-noise");
      const map = document.createElementNS(SVG, "feDisplacementMap");
      for (const [key, value] of Object.entries({ in: "SourceGraphic", in2: "aligned-noise", xChannelSelector: "R", yChannelSelector: "G" })) map.setAttribute(key, value);
      filter.append(turbulence, offset, map);
      defs.append(filter);
      stages = { offset, map };
      maps.set(id, stages);
    }
    // Preview's turbulence starts at the clip origin, not the padded surface origin.
    stages.offset.setAttribute("dx", String(pad));
    stages.offset.setAttribute("dy", String(pad));
    stages.map.setAttribute("scale", String(48 * amount));
  }

  function forget(source: ExportClip) {
    const previous = stills.get(source);
    if (previous) cachedPixels -= previous.width * previous.height;
    stills.delete(source);
  }

  return {
    clear(ctx: PaintContext) {
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    },
    paint(ctx: PaintContext, source: ExportClip, sample: VisualSample, image?: ImageBitmap, video?: ExportVideoFrame | null) {
      if (!image && !video) return;
      const draw = (target: PaintContext, x: number, y: number, w: number, h: number) => {
        if (video?.blend) {
          const blend = blendLayer ??= paintContext(makeCanvas(w, h));
          if (blend.canvas.width !== w) blend.canvas.width = w;
          if (blend.canvas.height !== h) blend.canvas.height = h;
          blend.clearRect(0, 0, w, h);
          blend.save();
          try {
            // Weight both premultiplied frames before applying the clip's effects.
            blend.globalCompositeOperation = "lighter";
            blend.globalAlpha = 1 - video.blend.weight;
            video.frame.draw(blend, 0, 0, w, h);
            blend.globalAlpha = video.blend.weight;
            video.blend.next.draw(blend, 0, 0, w, h);
          } finally { blend.restore(); }
          target.drawImage(blend.canvas, x, y, w, h);
        } else if (video) video.frame.draw(target, x, y, w, h);
        else target.drawImage(image!, x, y, w, h);
      };
      const { width: w, height: h, effects } = sample;
      const id = `${prefix}-${source.clip.uuid}`;
      // Current spatial filters are linear in alpha, so fades can be composited last.
      const spatial = effects.filter(({ kind, amount }) => (kind === "blur" || kind === "distort") && amount > 0);
      const filter = videoFilter(spatial, id);
      const opacity = effects.reduce((value, effect) => effect.kind === "fade-in" || effect.kind === "fade-out" ? value * effect.amount : value, 1);
      if (opacity <= 0) return;
      ctx.save();
      try {
        ctx.translate(ctx.canvas.width / 2 + sample.x, ctx.canvas.height / 2 + sample.y);
        ctx.rotate(sample.rotation * Math.PI / 180);
        ctx.scale(sample.scaleX, sample.scaleY);
        ctx.globalAlpha = opacity;
        if (!filter) {
          draw(ctx, -w / 2, -h / 2, w, h);
          return;
        }
        // Filter in source pixels before transforming, just like CSS in Preview.
        const pad = spatial.reduce((value, effect) => value + (effect.kind === "blur" ? 36 : 24), 0);
        const cached = stills.get(source);
        if (cached) {
          stills.delete(source);
          stills.set(source, cached);
          ctx.drawImage(cached, -w / 2 - pad, -h / 2 - pad);
          return;
        }
        const sw = w + 2 * pad, sh = h + 2 * pad;
        const staticSpatial = image && sw * sh <= stillCachePixels && source.clip.effects?.every((effect) =>
          !effect.enabled || (effect.kind !== "blur" && effect.kind !== "distort") ||
          effect.points.every((point) => point.y === effect.points[0]?.y));
        const target = staticSpatial ? makeCanvas(sw, sh) : scratch;
        const targetLayer = staticSpatial ? paintContext(target) : layer;
        if (target.width !== sw) target.width = sw;
        if (target.height !== sh) target.height = sh;
        for (const effect of spatial) if (effect.kind === "distort") setDistortion(`${id}-${effect.id}`, effect.amount, pad);
        targetLayer.clearRect(0, 0, target.width, target.height);
        targetLayer.filter = filter;
        if (!targetLayer.filter || targetLayer.filter === "none") throw new Error("This browser cannot export these video filters. Try a current version of Chrome or Firefox.");
        try { draw(targetLayer, pad, pad, w, h); } finally { targetLayer.filter = "none"; }
        if (staticSpatial) {
          while (cachedPixels + sw * sh > stillCachePixels) forget(stills.keys().next().value!);
          stills.set(source, target);
          cachedPixels += sw * sh;
        }
        ctx.drawImage(target, -w / 2 - pad, -h / 2 - pad);
      } finally { ctx.restore(); }
    },
    forget,
    dispose() { svg?.remove(); },
  };
}

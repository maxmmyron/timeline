import "../../app.pcss";
import { flushSync, mount, tick, unmount, type Component, type MountOptions } from "svelte";
import TimelineLayers from "#lib/components/TimelineLayers.svelte";
import Timeline from "#lib/components/Timeline/Timeline.svelte";
import TimelineRibbon from "#lib/components/TimelineRibbon/TimelineRibbon.svelte";
import Preview from "#lib/components/Preview.svelte";
import ExportPanel from "#lib/components/Panel/ExportPanel.svelte";
import InspectorFixture from "./InspectorFixture.svelte";
import { get } from "svelte/store";
import { audioClips, exportSettings, loopPlayback, paused, pointerMode, recordTransformDrags, res, scale, scaleFactor, scroll, selected, time, timelineTracks, trackTargets, videoClips, volumeMultiplier } from "#lib/stores.ts";
import { deleteSelectedClip } from "#lib/timeline-edits.ts";
import { DEFAULT_TRACKS, DEFAULT_TRACK_TARGETS } from "#lib/timeline-tracks.ts";
import { moveClipToTrack, toggleTrack } from "#lib/track-edits.ts";
import { createAutomation, createClip, lerpAutomation } from "#lib/utils.ts";
import { createEffect, type EffectKind } from "#lib/effects.ts";
import { planExport } from "#lib/export-plan.ts";
import { DEFAULT_EXPORT_SETTINGS, type ExportSettings } from "#lib/export-settings.ts";
import { makeDocumentCanvas, makeVideoPainter } from "#lib/export-painter.ts";
import { sampleClipFrame } from "#lib/clip-frame.ts";
import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSource, EncodedPacketSink, Input, Output, VideoSampleSink, WebMOutputFormat, canEncodeAudio, canEncodeVideo, type InputVideoTrack } from "mediabunny";

const width = 128;
const height = 96;
const surface = document.querySelector<HTMLElement>("#surface")!;
const controls = document.querySelector<HTMLElement>("#controls")!;
const red = "#d04030";
const blue = "#3060d0";
const green = "#20d060";
const sceneTeardowns: (() => void | Promise<void>)[] = [];
const urls: string[] = [];
let effectScene = false;
let previousExport: Blob | undefined;

function canvas(w = width, h = height) {
  const node = document.createElement("canvas");
  node.width = w;
  node.height = h;
  return node.getContext("2d", { willReadFrequently: true })!;
}

function png(pixels: CanvasRenderingContext2D) {
  return pixels.canvas.toDataURL("image/png").split(",")[1];
}

function pixels(color: string, w = width, h = height) {
  const ctx = canvas(w, h);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  return ctx;
}

function url(blob: Blob) {
  const src = URL.createObjectURL(blob);
  urls.push(src);
  return src;
}

async function still(color: string, w: number, h: number, offset: number, duration: number, paint?: (ctx: CanvasRenderingContext2D) => void) {
  const ctx = pixels(color, w, h);
  paint?.(ctx);
  const blob = await new Promise<Blob>((resolve, reject) => ctx.canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not build fixture PNG"))));
  return createClip<"image">({ type: "image", title: color, uuid: color, dimensions: [w, h], duration, videoSrc: url(blob) }, { offset });
}

function constantEffect(kind: EffectKind, amount: number, enabled = true) {
  return { ...createEffect(kind), enabled, points: [{ x: 0, y: amount }, { x: 1, y: amount }] };
}

function mountFixture<Props extends Record<string, unknown>>(component: Component<Props>, options: MountOptions<Props>) {
  // Match the old constructor's synchronous initialization without playing initial transitions.
  const instance = flushSync(() => mount(component, { intro: false, ...options }));
  return () => unmount(instance);
}

async function resetScene() {
  for (const teardown of sceneTeardowns.splice(0).reverse()) await teardown();
  for (const src of urls.splice(0)) URL.revokeObjectURL(src);
  effectScene = false;
  previousExport = undefined;
  paused.set(true);
  loopPlayback.set(false);
  time.set(0.9);
  res.set([width, height]);
  exportSettings.set({ ...DEFAULT_EXPORT_SETTINGS });
  volumeMultiplier.set(1);
  pointerMode.set("select");
  recordTransformDrags.set(true);
  scale.set(1);
  scroll.set(0);
  audioClips.set([]);
  videoClips.set([]);
  selected.set(null);
  timelineTracks.set([...DEFAULT_TRACKS]);
  trackTargets.set({ ...DEFAULT_TRACK_TARGETS });
}

async function scene(effects: boolean | "distort" | "blur-distort") {
  await resetScene();
  effectScene = effects === true;
  const back = await still(red, width, height, 0.2, 1.2);
  const patterned = typeof effects === "string";
  const front = patterned ? await still(green, 64, 48, 0.4, 1.2, (ctx) => {
    ctx.fillStyle = blue;
    ctx.fillRect(0, 4, 26, 20);
    ctx.clearRect(32, 20, 16, 18);
    ctx.fillStyle = "white";
    ctx.fillRect(47, 2, 14, 40);
  }) : effects ? await still(green, 48, 32, 0.4, 1.2) : await still(blue, 64, 48, 0.4, 1.5);
  back.timelineZ = 1;
  front.timelineZ = 2;
  if (patterned) {
    const distortion = createEffect("distort");
    distortion.points = [{ x: 0, y: 0 }, { x: 1, y: 0.9 }];
    front.effects = effects === "blur-distort" ? [constantEffect("blur", 0.3), distortion] : [distortion];
    front.transform.x.staticVal = 4;
    front.transform.rotation.staticVal = 90;
  } else if (effects) {
    front.effects = [constantEffect("blur", 0.5), constantEffect("fade-in", 0.5), constantEffect("fade-out", 0, false)];
  } else {
    front.start = 0.15;
    front.end = 0.15;
    front.transform.scaleX.staticVal = 0.5;
    front.transform.x = createAutomation<"position">("position", 1, { initial: 0 });
    front.transform.x.curves = [[0, 0], [1, 32]];
    front.transform.y.staticVal = -8;
    front.transform.rotation.staticVal = 90;
  }
  // Intentionally pass the higher layer first: z-order, not array order, should win.
  videoClips.set([front, back]);
  sceneTeardowns.push(mountFixture(TimelineLayers, { target: surface }));
  await tick();
  await Promise.all(Array.from(surface.querySelectorAll("img"), (image) => image.decode()));
}

async function trackScene() {
  await scene(false);
  const area = document.createElement("div");
  area.style.cssText = "display:flex;height:260px";
  controls.before(area);
  sceneTeardowns.push(() => area.remove());
  sceneTeardowns.push(mountFixture(Timeline, { target: area }));
  clickTrackControl("Add video track");
  clickTrackControl("Add audio track");
  await tick();
  await Promise.allSettled(area.getAnimations({ subtree: true }).map((animation) => animation.finished));
  if (get(timelineTracks).map(({ kind }) => kind).join() !== "video,video,audio,audio") throw new Error("Add-track controls did not create typed lanes");
  return trackDragPoints("video");
}

function clickTrackControl(label: string) {
  const control = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!control || control.disabled) throw new Error(`Track control unavailable: ${label}`);
  control.click();
}

function trackDragPoints(to: "video" | "audio") {
  const clip = document.querySelector<HTMLElement>(`[data-timeline-clip][title="${red}"]`)!;
  const track = get(trackTargets)[to];
  const lane = document.querySelector<HTMLElement>(`[data-track-lane="${track}"]`)!;
  const clipRect = clip.getBoundingClientRect();
  const laneRect = lane.getBoundingClientRect();
  const x = Math.round(clipRect.left + 12);
  return { from: { x, y: Math.round(clipRect.top + clipRect.height / 2) }, to: { x, y: Math.round(laneRect.top + laneRect.height / 2) } };
}

function assertTrackMove() {
  const back = get(videoClips).find((clip) => clip.media.title === red)!;
  if (back.trackId !== get(trackTargets).video || back.offset !== 0.2 || get(selected)?.[0] !== back.uuid) {
    throw new Error(`Clip drag ended on ${back.trackId} at ${back.offset}s; selected: ${get(selected)?.[0] === back.uuid}`);
  }
  return png(pixels(red));
}

function controlCenter(label: string) {
  const rect = document.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!.getBoundingClientRect();
  return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
}

function assertTrackOrder(expected: string) {
  if (get(timelineTracks).map(({ number }) => number).join() !== expected) throw new Error(`Unexpected track order: expected ${expected}`);
}

async function reorderAudioWithKeys() {
  const grip = document.querySelector<HTMLButtonElement>('button[aria-label="Reorder A2"]')!;
  grip.focus();
  grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
  await tick();
  if (document.activeElement !== grip) throw new Error("Grip lost focus after keyboard reorder");
}

async function removeVisibility() {
  const remove = document.querySelector<HTMLElement>('button[aria-label="Remove V2"]')!;
  await Promise.allSettled(remove.getAnimations().map((animation) => animation.finished));
  return Number(getComputedStyle(remove).opacity);
}

async function removeFixtureTrack() {
  clickTrackControl("Remove V2");
  await tick();
  const clips = get(videoClips);
  if (clips.length !== 2 || clips.some((clip) => clip.trackId !== DEFAULT_TRACK_TARGETS.video) || get(trackTargets).video !== DEFAULT_TRACK_TARGETS.video) {
    throw new Error("Track removal did not rehome clips and reset the target");
  }
}

async function trackOutputScene() {
  await trackScene();
  const [front] = get(videoClips);
  moveClipToTrack(front, get(trackTargets).video);
  installStereoTones();
  await tick();
  const rect = document.querySelector<HTMLElement>(`[data-timeline-clip][title="${blue}"]`)!.getBoundingClientRect();
  const x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2);
  return { lockedDrag: { from: { x, y }, to: { x: x + 40, y } }, red: png(pixels(red)), black: png(pixels("black")) };
}

function assertLockedClip() {
  const clip = get(videoClips).find(({ media }) => media.title === blue)!;
  if (clip.offset !== 0.4 || clip.trackId !== get(trackTargets).video) throw new Error("Dragging edited a locked clip");
}

function previewAudioTracks() {
  const present = new Set(Array.from(surface.querySelectorAll("audio"), (audio) => audio.title));
  return get(audioClips).filter((clip) => present.has(clip.uuid)).map((clip) => clip.media.title);
}

async function renderTrackStates(expectAudio: boolean) {
  const { blob } = await exportVideo(false, "worker");
  await inspectVideo(blob, async (input, video) => {
    const audio = await input.getPrimaryAudioTrack();
    if (!!audio !== expectAudio) throw new Error("Unexpected audio track presence in export");
    const frames = (await packetTimestamps(video)).length;
    if (frames !== 48) throw new Error(`Track toggles changed timeline duration: ${frames} frames instead of 48`);
  });
  if (expectAudio) {
    const decoded = await decodeStereo(blob);
    if (audioPeak(decoded, 0, 0.5, 1) < 0.07 || audioPeak(decoded, 1, 0.5, 1) > 0.02) {
      throw new Error("The muted audio track leaked or the unmuted track was lost");
    }
  }
  return (await decodeFrames(blob, [0.9]))[0];
}

async function prepareTrackSweep() {
  for (let i = 0; i < 3; i++) clickTrackControl("Add video track");
  await tick();
  return { from: controlCenter("Reorder V4"), to: controlCenter("Reorder V1") };
}

async function checkTrackScrolling() {
  const region = document.querySelector<HTMLElement>('[aria-label="Timeline tracks"]')!;
  for (let i = 0; i < 5; i++) clickTrackControl("Add audio track");
  await tick();
  const last = region.querySelector<HTMLElement>(`[data-track-row="${get(trackTargets).audio}"]`)!;
  const header = region.querySelector<HTMLElement>('[aria-label="Add audio track"]')!;
  const bounds = region.getBoundingClientRect();
  const lastBottom = last.getBoundingClientRect().bottom;
  const rulerTop = header.getBoundingClientRect().top;
  if (region.scrollTop <= 0 || lastBottom > bounds.bottom + 1 || rulerTop < bounds.top) {
    throw new Error(`New tracks did not scroll into view with the ruler controls pinned: scroll=${region.scrollTop}/${region.scrollHeight - region.clientHeight}, row bottom=${lastBottom}, ruler top=${rulerTop}, viewport=${bounds.top}–${bounds.bottom}`);
  }
}

async function volumeGraphScene() {
  await resetScene();
  const clip = createClip<"audio">({ type: "audio", title: "Tone", uuid: "graph", duration: 4, audioSrc: "blob:tone" }, { offset: 2 });
  audioClips.set([clip]);
  selected.set([clip.uuid, clip.type]);
  time.set(3);
  sceneTeardowns.push(mountFixture(InspectorFixture, { target: controls }));
  window.addEventListener("keydown", deleteSelectedClip);
  sceneTeardowns.push(() => window.removeEventListener("keydown", deleteSelectedClip));
  const pan = controls.querySelector<HTMLInputElement>('input[type="range"][aria-label="Pan"]')!;
  pan.value = "-0.25";
  pan.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  if (get(audioClips)[0].pan !== -0.25 || pan.closest("label")?.querySelector("output")?.textContent !== "-0.25") {
    throw new Error("The Pan slider did not update the clip and its readout");
  }
  pan.dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true }));
  await tick();
  if (get(audioClips)[0].pan !== 0 || pan.valueAsNumber !== 0) throw new Error("Middle-click did not reset Pan");

  controls.querySelector<HTMLButtonElement>('[aria-label="Edit automation"]')!.click();
  await tick();
  const graph = controls.querySelector<HTMLButtonElement>('[aria-label="Add or update automation key at playhead"]')!;
  graph.focus();
  const rect = graph.getBoundingClientRect();
  return {
    insertion: { x: Math.round(rect.left + rect.width * 0.65), y: Math.round(rect.top + rect.height * 0.4) },
    dragTo: { x: Math.round(rect.left + rect.width * 0.8), y: Math.round(rect.top + rect.height * 0.6) },
  };
}

function volumeGraphKeys() {
  return get(audioClips)[0]?.volume.curves ?? null;
}

function focusVolumeKey(index: number) {
  const key = controls.querySelector<HTMLButtonElement>(`button[aria-label="Automation key ${index}"]`)!;
  key.focus();
  if (document.activeElement !== key) throw new Error(`Could not focus automation key ${index}`);
}

const loopLabel = "Loop the timeline (L)";
async function loopControlScene() {
  await resetScene();
  sceneTeardowns.push(mountFixture(TimelineRibbon, { target: controls }));
  await tick();
  return controlCenter(loopLabel);
}

function loopControlState() {
  const button = controls.querySelector<HTMLButtonElement>(`button[aria-label="${loopLabel}"]`);
  if (!button?.querySelector("svg") || button.textContent?.trim()) throw new Error("Loop must be an icon-only button with an accessible label");
  return [get(loopPlayback), button.getAttribute("aria-pressed")];
}

async function lockPendingVolumeKey() {
  const graph = controls.querySelector<HTMLButtonElement>('[aria-label="Add or update automation key at playhead"]')!;
  const track = get(audioClips)[0].trackId;
  const rect = graph.getBoundingClientRect();
  graph.dispatchEvent(new MouseEvent("click", { detail: 1, ctrlKey: true, clientX: rect.left + rect.width / 2, clientY: rect.top + 20 }));
  toggleTrack(track, "locked");
  await tick();
  if (controls.contains(graph)) throw new Error("Volume graph stayed editable after locking");
  toggleTrack(track, "locked");
  await tick();
  return volumeGraphKeys();
}

async function trimScene() {
  await trackScene();
  const clip = await still(red, width, height, 1, 2);
  // Simulate a shared source so a trim must not change the other clip's media.
  const sibling = createClip<"image">(clip.media, { offset: 4 });
  videoClips.set([clip, sibling]);
  time.set(0);
  await tick();
  return trimDrag("left", 25);
}

function trimDrag(edge: "left" | "right", delta: number) {
  const rect = document.querySelector<HTMLElement>("[data-timeline-clip]")!.getBoundingClientRect();
  const x = Math.round(edge === "left" ? rect.left + 3 : rect.right - 3);
  const y = Math.round(rect.top + rect.height / 2);
  return { from: { x, y }, to: { x: x + delta, y } };
}

function trimTimings() {
  return get(videoClips).map((clip) => [clip.offset, clip.media.duration, clip.start, clip.end]);
}

async function transformDragScene() {
  await resetScene();
  const clip = await still(blue, 32, 24, 0, 3);
  videoClips.set([clip]);
  selected.set([clip.uuid, "image"]);
  const previewArea = document.createElement("div");
  previewArea.style.cssText = "width:400px;height:216px";
  controls.append(previewArea);
  sceneTeardowns.push(() => previewArea.remove());
  sceneTeardowns.push(mountFixture(Preview, { target: previewArea }));
  sceneTeardowns.push(mountFixture(InspectorFixture, { target: controls }));
  clickTrackControl("Edit Position X automation");
  await tick();
  const input = controls.querySelector<HTMLInputElement>('label[title="Position X px"] input')!;
  input.value = "12";
  input.dispatchEvent(new Event("change", { bubbles: true }));
  if (transformDragPosition() !== 12) throw new Error("Inspector did not write the initial transform key");
  await previewAt(get(time));
  const image = previewArea.querySelector<HTMLImageElement>("[data-preview-clip]")!;
  await image.decode();
  const rect = image.getBoundingClientRect();
  const x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2);
  return { from: { x, y }, to: { x: x + 30, y } };
}

function transformDragPosition() {
  const [clip] = get(videoClips);
  return lerpAutomation(clip.transform.x, clip.offset, get(time));
}


async function previewAt(at: number) {
  time.set(at);
  await tick();
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function expected(at: number) {
  const ctx = pixels(at >= 0.2 && at < 1.4 ? red : "black");
  if (at >= 0.4 && at < 1.6) {
    if (effectScene) {
      ctx.filter = "blur(6px)";
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = green;
      ctx.fillRect(40, 32, 48, 32);
    } else {
      const x = 64 + Math.round(Math.min(1, (at - 0.4)) * 32) - 24;
      ctx.fillStyle = blue;
      ctx.fillRect(x, 24, 48, 32);
    }
  }
  return png(ctx);
}

function tone(id: string, hz: number, pan: number) {
  const sampleRate = 8000;
  const wav = new ArrayBuffer(44 + sampleRate * 2);
  const data = new DataView(wav);
  const tag = (at: number, value: string) => Array.from(value).forEach((letter, index) => data.setUint8(at + index, letter.charCodeAt(0)));
  tag(0, "RIFF"); data.setUint32(4, wav.byteLength - 8, true);
  tag(8, "WAVEfmt "); data.setUint32(16, 16, true);
  data.setUint16(20, 1, true); data.setUint16(22, 1, true);
  data.setUint32(24, sampleRate, true); data.setUint32(28, sampleRate * 2, true);
  data.setUint16(32, 2, true); data.setUint16(34, 16, true);
  tag(36, "data"); data.setUint32(40, wav.byteLength - 44, true);
  for (let i = 0; i < sampleRate; i++) data.setInt16(44 + i * 2, Math.sin(i / sampleRate * hz * 2 * Math.PI) * 12_000, true);
  const clip = createClip<"audio">({ type: "audio", title: id, uuid: id, duration: 1, audioSrc: url(new Blob([wav], { type: "audio/wav" })) }, { offset: 0.3, start: 0.1, end: 0.1 });
  clip.pan = pan;
  clip.volume.staticVal = pan < 0 ? 0.5 : 1;
  clip.effects = [constantEffect("bitcrush", 0.6), createEffect("fade-in")];
  return clip;
}

function installStereoTones() {
  const low = tone("low", 440, -1);
  const high = tone("high", 660, 1);
  low.trackId = get(timelineTracks).find((track) => track.kind === "audio" && track.id !== high.trackId)?.id ?? high.trackId;
  audioClips.set([low, high]);
}

async function withExportPanel<T>(run: () => Promise<T>) {
  const teardown = mountFixture(ExportPanel, { target: controls });
  try { return await run(); }
  finally { await teardown(); }
}

function find<T extends Element>(query: () => T | null, description: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const inspect = () => {
      const result = query();
      if (result) { finish(); resolve(result); }
      else if (controls.querySelector('[role="alert"]')) {
        const error = controls.querySelector('[role="alert"]')?.textContent;
        finish(); reject(new Error(error ?? "Export failed"));
      }
    };
    const observer = new MutationObserver(inspect);
    const timeout = setTimeout(() => { finish(); reject(new Error(`Timed out waiting for ${description}: ${controls.textContent?.trim()}`)); }, 20_000);
    const finish = () => { clearTimeout(timeout); observer.disconnect(); };
    observer.observe(controls, { childList: true, attributes: true, characterData: true, subtree: true });
    inspect();
  });
}

function button(title: string) {
  return Array.from(controls.querySelectorAll("button")).find((item) => item.textContent?.trim() === title)!;
}

type Backend = "worker" | "document";

async function exportVideo(mixAudio: boolean, backend?: Backend, settings?: Partial<ExportSettings>) {
  const NativeWorker = window.Worker;
  let started = 0, previews = 0;
  window.Worker = class extends NativeWorker {
    constructor(script: string | URL, options?: WorkerOptions) {
      super(script, options);
      this.addEventListener("message", ({ data }) => {
        if (data.type === "ready") started++;
        if (data.type === "preview") previews++;
      });
    }
  };
  try {
    if (mixAudio) installStereoTones();
    const download = await withExportPanel(() => downloadVideo(settings));
    if (backend === "worker" && (started !== 1 || previews === 0)) throw new Error(`Expected worker rendering with previews, got ${started} worker starts and ${previews} previews`);
    if (backend === "document" && started !== 0) throw new Error("Expected rendering on the document thread");
    return download;
  } finally {
    window.Worker = NativeWorker;
  }
}

function setNumber(name: "fps" | "width", value: number) {
  const input = controls.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  input.value = String(value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

async function checkOutputControls() {
  await scene(false);
  const root = document.documentElement;
  const theme = root.dataset.theme;
  controls.style.width = "320px";
  try {
    await withExportPanel(async () => {
      for (const mode of ["dark", "light"]) {
        root.dataset.theme = mode;
        await tick();
        const section = controls.querySelector<HTMLElement>('section[aria-label="Export project"]')!;
        if (section.scrollWidth > section.clientWidth) throw new Error(`Export panel overflows at 320 px in ${mode} mode`);
      }
      setNumber("width", width + 1);
      await tick();
      if (!button("Export video").disabled || get(res)[0] !== width) throw new Error("Invalid width was accepted");
      setNumber("width", width + 16);
      setNumber("fps", 0);
      await tick();
      if (!button("Export video").disabled || get(res)[0] !== width + 16) throw new Error("Output controls did not validate and commit independently");
      setNumber("fps", 48);
      await tick();
      if (button("Export video").disabled) throw new Error("Valid output settings disabled export");
    });
    await withExportPanel(async () => {
      if (controls.querySelector<HTMLInputElement>('input[name="fps"]')!.valueAsNumber !== 48) throw new Error("Frame rate did not survive switching panes");
    });
  } finally {
    controls.style.removeProperty("width");
    if (theme === undefined) delete root.dataset.theme;
    else root.dataset.theme = theme;
  }
}

async function downloadVideo(settings: Partial<ExportSettings> = {}) {
  if (settings.format !== undefined) {
    const format = controls.querySelector<HTMLSelectElement>('select[name="format"]')!;
    format.value = settings.format;
    format.dispatchEvent(new Event("change", { bubbles: true }));
  }
  if (settings.fps !== undefined) setNumber("fps", settings.fps);
  if (settings.interpolate !== undefined) {
    const blend = controls.querySelector<HTMLInputElement>('input[name="interpolate"]')!;
    if (blend.checked !== settings.interpolate) blend.click();
  }
  await tick();
  const start = button("Export video");
  if (start.disabled) throw new Error(`Export unexpectedly disabled: ${controls.textContent?.trim()}`);
  start.click();
  const download = await find(() => controls.querySelector<HTMLAnchorElement>("a[download]"), "the download link");
  const speed = controls.querySelector('[aria-label="Export speed"]')?.textContent?.trim();
  if (!speed || !/^\d+\.\d{2}×$/.test(speed) || Number.parseFloat(speed) <= 0) throw new Error(`No export speed readout: ${speed}`);
  return { blob: await (await fetch(download.href)).blob(), filename: download.download };
}

function mediaEvent(media: HTMLMediaElement, name: string) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => { cleanup(); reject(new Error(`Timed out waiting for ${name}`)); }, 5000);
    const cleanup = () => { clearTimeout(timeout); media.removeEventListener(name, success); media.removeEventListener("error", fail); };
    const success = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error(media.error?.message ?? `Could not ${name}`)); };
    media.addEventListener(name, success);
    media.addEventListener("error", fail);
  });
}

async function renderFrames(times: number[], mixAudio: boolean, backend?: Backend) {
  const { blob } = await exportVideo(mixAudio, backend);
  previousExport = blob;
  if (mixAudio) await checkMixedAudio(blob);
  return decodeFrames(blob, times);
}

async function compositedStill(at: number) {
  const ctx = canvas();
  const painter = makeVideoPainter(makeDocumentCanvas);
  painter.clear(ctx);
  try {
    for (const item of planExport(get(videoClips), width, height, 1, undefined, get(timelineTracks)).clips) {
      const sample = sampleClipFrame(item.clip, at, 1);
      if (sample?.kind !== "visual") continue;
      const image = await createImageBitmap(await (await fetch(item.src)).blob());
      try { painter.paint(ctx, item, sample, image); } finally { image.close(); }
    }
    return png(ctx);
  } finally { painter.dispose(); }
}

async function renderTrimmedVideo() {
  const source = previousExport;
  if (!source) throw new Error("Render the source fixture before trimming it");
  await resetScene();
  const src = url(source);
  const clip = createClip<"video">({ type: "video", title: "Encoded trim fixture", uuid: "encoded", videoSrc: src, audioSrc: src, dimensions: [width, height], duration: 1.6 }, { offset: 0.2, start: 0.65, end: 0.1 });
  videoClips.set([clip]);
  const { blob } = await exportVideo(false);
  return decodeFrames(blob, [0.1, 0.45]);
}

async function colorWebM(w: number, h: number, colors: string[], frameRate: number) {
  const source = canvas(w, h);
  const target = new BufferTarget();
  const output = new Output({ target, format: new WebMOutputFormat() });
  const track = new CanvasSource(source.canvas, { codec: "vp8", bitrate: 1_000_000, latencyMode: "quality" });
  output.addVideoTrack(track, { frameRate });
  await output.start();
  for (const [index, color] of colors.entries()) {
    source.fillStyle = color;
    source.fillRect(0, 0, w, h);
    await track.add(index / frameRate, 1 / frameRate);
  }
  await output.finalize();
  return url(new Blob([target.buffer!], { type: "video/webm" }));
}

const scrubColors = ["red", "blue", "lime", "yellow", "magenta", "cyan", "orange", "white"];
let scrubVideo: { video: HTMLVideoElement; sample: () => string | undefined; frames: Set<string> } | undefined;

async function waitForScrubFrame(sourceTime: number, color: string) {
  const { video, sample } = scrubVideo!;
  const deadline = performance.now() + 5000;
  do {
    if (video.error) throw new Error(video.error.message);
    if (video.paused && !video.seeking && Math.abs(video.currentTime - sourceTime) <= 0.01 && sample() === color) return;
    await new Promise<number>((resolve) => requestAnimationFrame(resolve));
  } while (performance.now() < deadline);
  throw new Error(`Expected paused ${color} frame at ${sourceTime}s; got ${sample() ?? "no matching color"} at ${video.currentTime}s (paused=${video.paused}, seeking=${video.seeking})`);
}

async function scrubVideoScene() {
  await resetScene();
  const frameRate = 30;
  const colors = scrubColors.flatMap((color) => Array<string>(frameRate / 2).fill(color));
  const w = 320, h = 240;
  const src = await colorWebM(w, h, colors, frameRate);
  const offset = 0.4, start = 0.9;
  const clip = createClip<"video">({ type: "video", title: "Scrub fixture", uuid: "scrub", videoSrc: src, audioSrc: src, dimensions: [w, h], duration: colors.length / frameRate }, { offset, start, end: 0.1 });
  time.set(0.6);
  videoClips.set([clip]);
  sceneTeardowns.push(mountFixture(TimelineLayers, { target: surface }));
  const area = document.createElement("div");
  area.style.cssText = "display:flex;height:260px";
  controls.before(area);
  sceneTeardowns.push(() => area.remove());
  sceneTeardowns.push(mountFixture(Timeline, { target: area }));
  await tick();

  const video = surface.querySelector("video")!;
  const ctx = canvas(1, 1);
  const palette = scrubColors.map((color) => [color, pixels(color, 1, 1).getImageData(0, 0, 1, 1).data] as const);
  const sample = () => {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    ctx.clearRect(0, 0, 1, 1);
    ctx.drawImage(video, w / 2, h / 2, 1, 1, 0, 0, 1, 1);
    const rgb = ctx.getImageData(0, 0, 1, 1).data;
    // Allow for VP8 compression and conversion from video to canvas color space.
    return palette.find(([, expected]) => expected.every((channel, i) => Math.abs(channel - rgb[i]) <= 32))?.[0];
  };
  const frames = new Set<string>();
  scrubVideo = { video, sample, frames };
  let observer = 0;
  sceneTeardowns.push(() => { cancelAnimationFrame(observer); scrubVideo = undefined; });
  const initialColor = "lime"; // Starts at 1.1s in the source, within the third half-second band.
  await waitForScrubFrame(1.1, initialColor);
  const observe = () => {
    const color = sample();
    if (color) frames.add(color);
    observer = requestAnimationFrame(observe);
  };
  observer = requestAnimationFrame(observe);

  const { left, top, height } = area.querySelector(".ruler[data-scrub]")!.getBoundingClientRect();
  const pxPerSecond = get(scaleFactor);
  const point = (at: number) => ({ x: Math.round(left + at * pxPerSecond), y: Math.round(top + height / 2) });
  // The held sweep ends in orange. Reserve white for the final, non-frame-aligned seek.
  const release = point(3.15); // 3.65s is halfway between two 30 fps source timestamps.
  return { from: point(0.61), sweepTo: point(2.84), release, initialColor, finalSourceTime: start + (release.x - left) / pxPerSecond - offset };
}

function heldScrubFrames() {
  return [...scrubVideo!.frames];
}

async function renderSharedVideo(mode: "hold" | "up" | "down" = "hold") {
  await resetScene();
  const src = await colorWebM(24, 24, [green, blue, "white"], 10);
  const back = await still(red, width, height, 0, 0.35);
  const base = await still("#7030a0", width, height, 0.2, 0.3);
  back.timelineZ = 0;
  base.timelineZ = 1;
  const videos = [-30, 30].map((x, i) => {
    const clip = createClip<"video">({ type: "video", title: "10 fps source", uuid: `video-${i}`, videoSrc: src, audioSrc: src, duration: 0.3, dimensions: [24, 24] }, { offset: 0.1, start: 0.05, end: 0.05 });
    clip.timelineZ = i + 2;
    clip.transform.x.staticVal = x;
    return clip;
  });
  videoClips.set([back, base, ...videos]);
  const { fps, indices, expectedColors } = {
    hold: { fps: 30, indices: [2, 4, 5, 7, 8, 10], expectedColors: [null, green, blue, blue, "white", null] },
    up: { fps: 20, indices: [1, 2, 3, 4, 5, 6], expectedColors: [null, "#289898", blue, "#98b0e8", "white", null] },
    down: { fps: 8, indices: [0, 1, 2, 3], expectedColors: [null, "#2c7cb4", "white", null] },
  }[mode];
  const times = indices.map((index) => index / fps);
  const { blob } = await exportVideo(false, "worker", { format: "webm", fps, interpolate: mode !== "hold" });
  const frames = await decodeFrames(blob, times.map((at) => at + 0.005));
  const references = expectedColors.map((color, index) => {
    const ctx = pixels(times[index] < 0.2 ? red : "#7030a0");
    if (color) {
      ctx.fillStyle = color;
      for (const x of [22, 82]) ctx.fillRect(x, 36, 24, 24);
    }
    return png(ctx);
  });
  return { frames, references };
}

async function renderFormat(format: "mp4" | "webm" | "mkv", fps: number) {
  await resetScene();
  const duration = 1.25;
  videoClips.set([await still(green, width, height, 0, duration)]);
  const mp4Video = format !== "mp4" || await canEncodeVideo("avc", { width, height, frameRate: fps, bitrate: 1_000_000, latencyMode: "quality" });
  const mp4Audio = format === "mp4" && await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: 48_000, bitrate: 128_000 });
  // Check that unsupported MP4 reports an error instead of changing the container.
  if (!mp4Video) {
    try { await exportVideo(false, undefined, { format, fps }); }
    catch (error) {
      if (error instanceof Error && error.message.includes("for MP4")) return { unsupported: true };
      throw error;
    }
    throw new Error("Export unexpectedly succeeded without an MP4 encoder");
  }
  const withAudio = format === "mkv" || mp4Audio;
  const { blob, filename } = await exportVideo(withAudio, "worker", { format, fps });
  return inspectVideo(blob, async (input, track) => {
    const audio = !!await input.getPrimaryAudioTrack();
    if (withAudio !== audio) throw new Error(`Unexpected audio track presence in ${format} export`);
    return { mime: blob.type, filename, duration, timestamps: await packetTimestamps(track), audio };
  });
}

async function inspectVideo<T>(blob: Blob, inspect: (input: Input, track: InputVideoTrack) => Promise<T>) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("No video track in export");
    return await inspect(input, track);
  } finally { input.dispose(); }
}

async function packetTimestamps(track: InputVideoTrack) {
  const timestamps: number[] = [];
  for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) timestamps.push(packet.timestamp);
  return timestamps.sort((a, b) => a - b);
}

async function decodeFrames(blob: Blob, times: number[]) {
  const video = document.createElement("video");
  const src = URL.createObjectURL(blob);
  try {
    const loaded = mediaEvent(video, "loadeddata");
    video.src = src;
    await loaded;
    if (video.videoWidth !== width || video.videoHeight !== height) throw new Error(`Wrong encoded size: ${video.videoWidth} × ${video.videoHeight}`);
    const ctx = canvas();
    const frames = [];
    for (const at of times) {
      const seeked = mediaEvent(video, "seeked");
      video.currentTime = at;
      await seeked;
      ctx.drawImage(video, 0, 0);
      frames.push(png(ctx));
    }
    return frames;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(src);
  }
}

async function decodeStereo(blob: Blob) {
  const audio = await new OfflineAudioContext(2, 48_000, 48_000).decodeAudioData(await blob.arrayBuffer());
  if (audio.numberOfChannels !== 2) throw new Error("Expected stereo audio in exported file");
  return audio;
}

function audioPeak(audio: AudioBuffer, channel: number, from: number, to = audio.duration) {
  return audio.getChannelData(channel).subarray(from * audio.sampleRate, to * audio.sampleRate)
    .reduce((max, value) => Math.max(max, Math.abs(value)), 0);
}

async function checkMixedAudio(blob: Blob) {
  const audio = await decodeStereo(blob);
  for (let channel = 0; channel < 2; channel++) {
    const active = audio.getChannelData(channel).subarray(0.45 * audio.sampleRate, 0.95 * audio.sampleRate);
    if (!active.some((value) => Math.abs(value) > 0.07)) throw new Error(`No mixed audio in channel ${channel + 1}`);
    if (audioPeak(audio, channel, 0, 0.2) > 0.02 || audioPeak(audio, channel, 1.2) > 0.02) throw new Error("Audio leaked outside the trimmed timeline interval");
    const amplitude = (hz: number) => {
      let real = 0, imaginary = 0;
      active.forEach((value, i) => {
        const phase = 2 * Math.PI * hz * i / audio.sampleRate;
        real += value * Math.cos(phase);
        imaginary += value * Math.sin(phase);
      });
      return 2 * Math.hypot(real, imaginary) / active.length;
    };
    const level = amplitude(channel === 0 ? 440 : 660);
    const expected = channel === 0 ? 0.18 : 0.36;
    if (Math.abs(level - expected) > 0.04 || amplitude(channel === 0 ? 660 : 440) > 0.035) throw new Error(`Unexpected gain or pan in channel ${channel + 1}: ${level}`);
    if (audioPeak(audio, channel, 0.31, 0.34) >= audioPeak(audio, channel, 0.55, 0.6) * 0.5) throw new Error(`Missing audio fade in channel ${channel + 1}`);
  }
}

async function measureExportCadence() {
  await resetScene();
  const duration = 10;
  const fps = 30;
  const clip = await still(green, 12, 12, 0, duration);
  clip.transform.x.curves = [[0, -54], [1, 54]];
  videoClips.set([clip]);
  const start = performance.now();
  const { blob } = await exportVideo(false, "worker");
  const renderMs = performance.now() - start;
  return inspectVideo(blob, async (_input, track) => {
    const timestamps = await packetTimestamps(track);
    const ctx = canvas();
    let decoded = 0;
    let maxMarkerError = 0;
    for await (const frame of new VideoSampleSink(track).samples()) {
      try {
        frame.draw(ctx, 0, 0);
        const row = ctx.getImageData(0, height / 2, width, 1).data;
        const x = row.findIndex((value, index) => index % 4 === 1 && value > 96) / 4 - 0.25;
        if (x < 0) throw new Error("Moving marker was missing from an encoded frame");
        maxMarkerError = Math.max(maxMarkerError, Math.abs(x - (4 + 108 * (decoded / fps) / duration)));
        decoded++;
      } finally { frame.close(); }
    }
    return { timestamps, duration, fps, renderMs, decoded, maxMarkerError };
  });
}

function cancelExport() {
  return withExportPanel(async () => {
    button("Export video").click();
    await find(() => controls.querySelector("progress[value]"), "render progress");
    button("Cancel").click();
    await find(() => {
      const status = controls.querySelector('[role="status"]');
      return status?.textContent?.includes("canceled") ? status : null;
    }, "cancellation");
    if (controls.querySelector("a[download]")) throw new Error("Canceled export still published a download");
  });
}

async function compare(actual: string, reference: string, tolerance: number) {
  const images = await Promise.all([actual, reference].map(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    return image;
  }));
  if (!images.every((image) => image.width === width && image.height === height)) throw new Error(`Image size mismatch: ${images.map(({ width, height }) => `${width}×${height}`).join(" vs ")}`);
  const [a, b] = images.map((image) => {
    const ctx = canvas();
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  });
  const diff = canvas();
  const heatmap = diff.createImageData(width, height);
  let changed = 0;
  let total = 0;
  for (let i = 0; i < a.length; i += 4) {
    const delta = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    total += delta;
    if (delta > tolerance) changed++;
    heatmap.data[i] = delta > tolerance ? 255 : 0;
    heatmap.data[i + 3] = 255;
  }
  diff.putImageData(heatmap, 0, 0);
  return { changed: changed / (width * height), mean: total / (width * height), diff: png(diff) };
}

Object.assign(window, { fixtures: { scene, trackScene, clickTrackControl, trackOutputScene, assertLockedClip, previewAudioTracks, renderTrackStates, trackDragPoints, assertTrackMove, controlCenter, assertTrackOrder, reorderAudioWithKeys, removeVisibility, removeFixtureTrack, prepareTrackSweep, checkTrackScrolling, volumeGraphScene, volumeGraphKeys, focusVolumeKey, lockPendingVolumeKey, loopControlScene, loopControlState, trimScene, trimDrag, trimTimings, scrubVideoScene, heldScrubFrames, waitForScrubFrame, transformDragScene, transformDragPosition, previewAt, expected, renderFrames, compositedStill, renderTrimmedVideo, renderSharedVideo, renderFormat, checkOutputControls, measureExportCadence, cancelExport, compare } });

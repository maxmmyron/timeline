/**
 * Common utility functions.
 */

import { get, writable } from "svelte/store";
import { v4 as uuidv4 } from "uuid";
import { audioClips, loopPlayback, paused, scale, scaleFactor, scroll, time, timelineTracks, timelineWidth, trackTargets, videoClips } from "./stores";
import { nextClipZ, trackKind } from "./timeline-tracks";
import { advancePlaybackTime } from "./playback";

/**
 * Gets the current clips at the given time. This returns a comma-
 * separated list of UUIDs, because svelte's reactivity system doesn't work
 * the same way with arrays as it does with primitive strings.
 *
 *
 * @param clips The clips to search through. This is parametrized so that we can
 * use reactivity whenever the passed store changes.
 * @param time The current scrubber time. This is parametrized so that we can
 * use reactivity whenever the $time store changes.
 * @returns The UUIDs of the current clips, or null if there are no current
 * clips.
 */
export const getCurrentClips = (clips: App.Clip[], time:number): string | null => {
  let valid: App.Clip[] = [];
  for (const clip of clips) {
    const clipDuration = clip.media.duration - clip.start - clip.end;
    if (clip.offset <= time && clip.offset + clipDuration > time)
      valid.push(clip);
  }
  if (valid.length === 0) return null;
  return valid.map(clip => clip.uuid).join(",");
};

/**
 * Gets the last clip in the timeline.
 * @param clips
 * @returns
 */
export const getLastTimelineClip = (): App.Clip | null => {
  const clips = get(videoClips);
  if (clips.length === 0) return null;
  return clips.reduce((prev, curr) => {
    if (getClipEndPos(curr) > getClipEndPos(prev)) return curr;
    return prev;
  });
};

export const getClipDuration = (clip: App.Clip): number => {
  return Math.max(clip.media.duration - clip.end - clip.start, 0);
}

export const getClipEndPos = (clip: App.Clip): number => {
  return clip.offset + getClipDuration(clip);
}

let lastTimestamp = 0;

/**
 * Updates the current time of the timeline when playback is unpaused.
 */
export const frame = (timestamp: DOMHighResTimeStamp) => {
  if (get(paused)) {
    lastTimestamp = timestamp;
    requestAnimationFrame(frame);
    return;
  }

  const delta = timestamp - lastTimestamp;
  lastTimestamp = timestamp;

  const current = get(time);
  const looping = get(loopPlayback);
  const projectEnd = looping ? getTimelineEnd([...get(videoClips), ...get(audioClips)]) : 0;
  const next = advancePlaybackTime(current, delta / 1000, looping, projectEnd);
  const left = get(scroll);
  const right = left + get(timelineWidth);
  const pixelsPerSecond = get(scaleFactor);
  if (next < current || (current * pixelsPerSecond >= left && current * pixelsPerSecond < right && next * pixelsPerSecond >= right)) {
    updateScrubberAndScroll(next);
  } else {
    time.set(next);
  }

  requestAnimationFrame(frame);
};


/**
 * Creates a new clip object from a resolved media object.
 *
 * @param resolved A resolved media object
 * @param opts Optional defaults for the new clip.
 * @returns A new clip object
 */
export const createClip = <T = App.MediaType>(resolved: App.Media<T>, opts?: Partial<App.Clip<T>>): App.Clip<T> => {
  const kind = trackKind(resolved.type);
  const requestedTrack = get(timelineTracks).find((track) => track.kind === kind && track.id === opts?.trackId);
  const trackId = requestedTrack?.id ?? get(trackTargets)[kind];
  let base = {
    type: resolved.type,
    media: resolved,
    offset: opts?.offset ?? get(time),
    start: opts?.start ?? 0,
    end: opts?.end ?? 0,
    uuid: uuidv4(),
    trackId,
    timelineZ: nextClipZ(kind === "audio" ? get(audioClips) : get(videoClips), trackId),
    filterGraph: {
      edges: new Array(),
      nodes: new Array(),
    }
  } as App.Clip<T>;

  const nodeSrc = resolved.type === "audio" ? resolved.audioSrc : resolved.videoSrc;

  const inNode = createNode(resolved.title, () => ({src: nodeSrc}), undefined, {src: nodeSrc}, [100, 200]);
  const outNode = createNode("Output", (arg: {src: string}) => ({src: arg.src}), {src: ""}, {src: nodeSrc}, [500, 300]);

  base.filterGraph.edges = [...base.filterGraph.edges, createEdge({node: inNode, key: "src"}, {node: outNode, key: "src"})]
  base.filterGraph.nodes = [inNode, outNode];

  base.outputNode = outNode;

  if (resolved.type === "video" || resolved.type === "image") {
    base = {
      ...base,
      rotation: createAutomation("rotation", resolved.duration, { initial: 0 }),
      matrix: [
        createAutomation("scale", resolved.duration, { bounds: [0, 6] }),
        0, 0,
        createAutomation("scale", resolved.duration, { bounds: [0, 6] }),
        createAutomation("position", resolved.duration, {initial: 0}),
        createAutomation("position", resolved.duration, {initial: 0})
      ],
    };
  } else if (resolved.type === "audio") {
    base = {
      ...base,
      volume: createAutomation("volume", resolved.duration),
      pan: 0,
    };
  }

  return base;
};

/**
 * cyrb53 (c) 2018 bryc (github.com/bryc)
 *
 * License: Public Domain
 *
 * "A fast and simple 53-bit string hash function with decent collision
 * resistance. Largely inspired by MurmurHash2/3, but with a focus on
 * speed/simplicity."
 */
export const cyrb53 = (str: string, seed = 0) => {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for(let i = 0, ch; i < str.length; i++) {
      ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1  = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2  = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
};

export const CLIP_TRIM_HANDLE_WIDTH = 8;

export const getClipTrimEdge = (clientX: number, left: number, right: number): "left" | "right" | null => {
  if (right <= left || clientX < left || clientX > right) return null;
  const hitWidth = Math.min(CLIP_TRIM_HANDLE_WIDTH, (right - left) / 4);
  if (clientX - left <= hitWidth) return "left";
  if (right - clientX <= hitWidth) return "right";
  return null;
};

export const getTimelineEnd = (clips: App.Clip[]) =>
  clips.reduce((end, clip) => Math.max(end, getClipEndPos(clip)), 0);

export const getRulerInterval = (pixelsPerSecond: number) => {
  const minimumInterval = 88 / pixelsPerSecond;
  const magnitude = 10 ** Math.floor(Math.log10(minimumInterval));
  return ([1, 2, 5, 10].find(step => step * magnitude >= minimumInterval) ?? 10) * magnitude;
};

export const updateScrubberAndScroll = (t: number) => {
  time.set(t);
  const width = get(timelineWidth);
  const left = get(scroll);
  const x = t * get(scaleFactor);
  if (width > 0 && (x < left || x >= left + width - 1)) {
    scroll.set(Math.max(0, x - width / 2));
  }
};

export function getTimelineFitScale(end: number, width: number) {
  if (!Number.isFinite(end) || end <= 0 || width <= 0) return undefined;
  return Math.min(5, (Math.max(1, width - 16) / end) / 100);
}

export function fitTimelineToProject(end: number) {
  const fitted = getTimelineFitScale(end, get(timelineWidth));
  if (!fitted) return;
  scale.set(fitted);
  scroll.set(0);
}

export const zoomTimeline = (nextScale: number, minimum = 0.02) => {
  const currentScale = get(scale);
  const clamped = Math.min(5, Math.max(minimum, nextScale));
  if (clamped === currentScale) return;

  const left = get(scroll);
  const width = get(timelineWidth);
  const playheadX = get(time) * get(scaleFactor) - left;
  const anchor = playheadX >= 0 && playheadX < width ? playheadX : width / 2;
  scale.set(clamped);
  scroll.set(Math.max(0, (left + anchor) * (clamped / currentScale) - anchor));
};

export const createAutomation = <T = App.AutomationType>(type: T, duration: number, opts?: {
  initial?: number,
  bounds?: [number, number] | null,
}): App.Automation<T> => ({
  uuid: uuidv4(),
  type: type,
  anchor: "start",
  offset: 0,
  duration,
  curves: [],
  staticVal: opts?.initial ?? 1,
  valueBounds: opts?.bounds ?? null,
});

export const lerpAutomation = <T = App.AutomationType>(a: App.Automation<T>, offset: number, time: number): number => {
  const points = a.curves;
  if (!points.length) return a.staticVal;

  const elapsed = time - offset - a.offset;
  const t = a.duration > 0 ? elapsed / a.duration : elapsed < 0 ? 0 : 1;
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [right, to] = points[i];
    const [left, from] = points[i - 1];
    if (t < right && right > left) return from + (to - from) * (t - left) / (right - left);
  }
  return points[points.length - 1][1];
};

export const createNode = <T extends (args: any) => Record<string, any>>(
    title: string,
    transform: T,
    inputs: Parameters<T>[0],
    outputs: ReturnType<T>,
    pos?: [number, number]
  ): App.EditorNode<T> => {
    let node: App.EditorNode<T> = {
      title,
      uuid: uuidv4(),
      transform,
      inputs: writable(inputs),
      initialInputs: inputs,
      outputs: writable(outputs),
      pos: pos ?? [0, 0],
      ref: null,
    };

    node.inputs.subscribe((s: any) => {
      const transformed = transform(s) as ReturnType<T>;
      node.outputs.set(transformed);
    });

    return node;
  };

export const getClipByUUID = (uuid: string, type: App.MediaType): App.VideoClip | App.AudioClip | App.ImageClip => {
  if (type === "audio") {
    return get(audioClips).find(clip => clip.uuid === uuid) as App.AudioClip;
  } else {
    return get(videoClips).find(clip => clip.uuid === uuid) as App.VideoClip | App.ImageClip;
  }
};

export const createEdge = <
  T extends (args: any) => Record<string, any>,
  U extends (args: any) => Record<string, any>
>(
  outVertex: App.EdgeVertex<T, "out">,
  inVertex: App.EdgeVertex<U, "in">
) => {
  const unsubscribe = outVertex.node.outputs.subscribe((e: any) => {
    let out = e[outVertex.key];
    inVertex.node.inputs.update((e: any) => ({ ...e, [inVertex.key]: out }));
  });

  // wrapper method to reset input to initial value after we unsubscribe
  const _unsubscribe = () => {
    console.log("unsub");
    unsubscribe();
    const initialInputVal = inVertex.node.initialInputs[inVertex.key];
    inVertex.node.inputs.update((e:any) => ({ ...e, [inVertex.key]: initialInputVal }));
  };

  return { outVertex, inVertex, unsubscribe: _unsubscribe };
};


import { derived, writable, type Writable } from "svelte/store";
import type { createMediaFromFile } from "$lib/loader";
import { spring } from "svelte/motion";
import { DEFAULT_EXPORT_SETTINGS } from "$lib/export-settings";
import { DEFAULT_TRACKS, DEFAULT_TRACK_TARGETS, type TimelineTrack } from "$lib/timeline-tracks";


export const selected: Writable<[string, App.MediaType] | null> = writable(null);

export const scale = writable(1);

/**
 * The scaling factor of the timeline; represented as the number of pixels
 * a second takes up.
 */
export const scaleFactor = derived(scale, $scale => 100 * $scale);

export const timelineWidth = writable(0);

export const time = writable(0);
export const openTransformAutomation = writable<string | null>(null);
export const recordTransformDrags = writable(true);

export const videoClips: Writable<(App.VideoClip | App.ImageClip)[]> = writable([]);
export const audioClips: Writable<App.AudioClip[]> = writable([]);
export const timelineTracks = writable<TimelineTrack[]>([...DEFAULT_TRACKS]);
export const trackTargets = writable({ ...DEFAULT_TRACK_TARGETS });


/**
 * The resolution of the player as inputted by the user. This is rounded to the
 * nearest even integer.
 */
export const res = writable([1920, 1080]);
export const exportSettings = writable({ ...DEFAULT_EXPORT_SETTINGS });

/**
 * The resolution of the player, rounded to the nearest even integer. This is
 * safe for video encoders.
 */
export const safeRes = derived(res, $res => [$res[0] - ($res[0] % 2), $res[1] - ($res[1] % 2)]);

/**
 * The amount the timeline is scrolled horizontally.
 */
export const scroll = writable(0);

/**
 * Whether or not playback is currently paused
 */
export const paused = writable(true);
export const loopPlayback = writable(false);


export const aCtx: Writable<AudioContext | null> = writable(null);


export const pointerMode: Writable<"select" | "slice"> = writable("select");

/**
 * Media that has been uploaded and fully resolved
 */
export const uploaded: Writable<Array<ReturnType<typeof createMediaFromFile>>> = writable([]);

export const volumeMultiplier = writable(1);

export const selectedNodeUUID: Writable<string|null> = writable(null);

export const panelPos = spring<[number, number]>([0, 0], {
  stiffness: 0.1,
  damping: 0.3,
});

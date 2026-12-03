import { scale, scroll, time, timelineWidth, videoClips } from "$lib/stores";
import { createAutomation, createClip, fitTimelineToProject, getClipDuration, getClipEndPos, getClipTrimEdge, getCurrentClips, getLastTimelineClip, getRulerInterval, getTimelineEnd, lerpAutomation, updateScrubberAndScroll, zoomTimeline } from "$lib/utils";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("clip trim hit testing", () => {
  it("recognizes both handles using the clip's viewport position", () => {
    expect(getClipTrimEdge(104, 100, 200)).toBe("left");
    expect(getClipTrimEdge(196, 100, 200)).toBe("right");
    expect(getClipTrimEdge(150, 100, 200)).toBeNull();
    expect(getClipTrimEdge(99, 100, 200)).toBeNull();
  });

  it("leaves room to move a short clip between its handles", () => {
    expect(getClipTrimEdge(101, 100, 108)).toBe("left");
    expect(getClipTrimEdge(107, 100, 108)).toBe("right");
    expect(getClipTrimEdge(104, 100, 108)).toBeNull();
  });
});

describe("timeline navigation", () => {
  beforeEach(() => {
    scale.set(1);
    time.set(0);
    scroll.set(0);
    timelineWidth.set(400);
  });

  afterEach(() => {
    scale.set(1);
    time.set(0);
    scroll.set(0);
    timelineWidth.set(0);
  });

  it("includes the first frame and uses trimmed audio to find the project end", () => {
    const clip = createClip({ type: "audio", duration: 10, title: "Audio", audioSrc: "", uuid: "" }, { offset: 0, start: 1, end: 2 });
    expect(getCurrentClips([clip], 0)).toBe(clip.uuid);
    expect(getTimelineEnd([clip])).toBe(7);
    expect(getCurrentClips([clip], 7)).toBeNull();
  });

  it("uses readable ruler intervals at different zoom levels", () => {
    expect([2, 40, 100, 500].map(getRulerInterval)).toEqual([50, 5, 1, 0.2]);
  });

  it("scrolls a seek target into the actual timeline viewport", () => {
    updateScrubberAndScroll(10);
    expect(get(time)).toBe(10);
    expect(get(scroll)).toBe(800);
    updateScrubberAndScroll(9);
    expect(get(scroll)).toBe(800);
  });

  it("fits even a long project without changing the playhead", () => {
    time.set(75);
    scroll.set(1000);
    fitTimelineToProject(3600);
    expect(get(scale) * 100 * 3600).toBeCloseTo(384);
    expect(get(scroll)).toBe(0);
    expect(get(time)).toBe(75);
  });

  it("keeps the visible playhead in place while zooming", () => {
    time.set(5);
    scroll.set(350);
    zoomTimeline(2);
    expect(get(scale)).toBe(2);
    expect(get(scroll)).toBe(850);
  });
});

describe("getCurrentClips", () => {
  it("should return null if no clips are found", () => {
    const clips = [createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]})];

    expect(getCurrentClips(clips, 11)).toBeNull();
  });

  it("should return a string of clip UUIDs", () => {
    const clips = [createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]})];

    expect(getCurrentClips(clips, 5)).toBe(clips[0].uuid);
  });
});

describe("getLastTimelineClip", () => {
  beforeEach(() => {

  });

  it("should return null if no clips are found", () => {
    videoClips.set([]);
    expect(getLastTimelineClip()).toBeNull();
  });

  it("should return the last clip in the timeline", () => {
    videoClips.set([
      createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}),
      createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}, {offset: 5})
    ]);

    expect(getLastTimelineClip()).toBe(get(videoClips)[1]);
  });
});

describe("getClipDuration", () => {
  it("returns the duration of a clip", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]});

    expect(getClipDuration(clip)).toBe(10);
  });

  it("returns the duration of a clip with start and end offsets", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}, {start: 5, end: 4});

    expect(getClipDuration(clip)).toBe(1);
  });

  it("returns 0 when the start offset exceeds the clip duration", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}, {start: 11, end: 12});

    expect(getClipDuration(clip)).toBe(0);
  })

  it("returns 0 when the end offset exceeds the clip duration", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}, {start: 5, end: 12});

    expect(getClipDuration(clip)).toBe(0);
  });

  it("returns 0 when the sum of end offsets exceeds the clip duration", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}, {start: 5, end: 6});

    expect(getClipDuration(clip)).toBe(0);
  });
});

describe("getClipEndPos", () => {
  it("returns the end position of a clip", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]});

    expect(getClipEndPos(clip)).toBe(10);
  });

  it("returns the end position of a clip with an offset", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}, {offset: 5});

    expect(getClipEndPos(clip)).toBe(15);
  });

  it("returns the end position of a clip with a start offset", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}, {start: 5});

    expect(getClipEndPos(clip)).toBe(5);
  });

  it("returns the end position of a clip with a start and end offset", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}, {start: 5, end: 4});

    expect(getClipEndPos(clip)).toBe(1);
  });

  it("returns the end position of a clip with a time offset and edge offsets", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]}, {offset: 5, start: 1, end: 1});

    expect(getClipEndPos(clip)).toBe(13);
  })
});

describe("createClip", () => {
  it("creates an image clip", () => {
    const clip = createClip<"image">({type: "image", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]});

    expect(clip.type).toBe("image");
  });

  it("creates an video clip", () => {
    const clip = createClip<"video">({type: "video", duration: 10, title: "", src: "", uuid: "", dimensions: [0,0]});

    expect(clip.type).toBe("video");
  });

  it("creates an audio clip", () => {
    const clip = createClip<"audio">({type: "audio", duration: 10, title: "", src: "", uuid: ""});

    expect(clip.type).toBe("audio");
  });
});

describe("createAutomation", () => {
  it("creates a new automation clip", () => {
    const automation = createAutomation("scale", 10);

    expect(automation.type).toBe("scale");
  });
});

describe("lerpAutomation", () => {
  it("uses clip-relative seconds, applies the automation offset, and interpolates from nonzero values", () => {
    const automation = createAutomation("position", 8);
    automation.offset = 2;
    automation.curves = [[0, 100], [0.5, 200], [1, 250]];
    expect(lerpAutomation(automation, 5, 6)).toBe(100);
    expect(lerpAutomation(automation, 5, 9)).toBe(150);
    expect(lerpAutomation(automation, 5, 11)).toBe(200);
    expect(lerpAutomation(automation, 5, 15)).toBe(250);
  });
  it("returns the first value if the time is before the first automation point", () => {
    const automation = createAutomation("scale", 10);
    automation.curves[0] = [0, 1];
    automation.curves[1] = [1, 2];


    expect(lerpAutomation(automation, 0, -1)).toBe(1);
  });

  it("returns the last value if the time is at or after the final key", () => {
    const automation = createAutomation("scale", 10);
    automation.curves[0] = [0, 1];
    automation.curves[1] = [1, 2];
    expect(lerpAutomation(automation, 0, 10)).toBe(2);

    expect(lerpAutomation(automation, 0, 11)).toBe(2);
  });

  it("lerps between two automation points", () => {
    const automation = createAutomation("scale", 10);
    automation.curves[0] = [0, 0];
    automation.curves[1] = [1, 1];

    expect(lerpAutomation(automation, 0, 5)).toBe(0.5);
  });
});


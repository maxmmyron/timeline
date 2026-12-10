import { createMediaFromFile, releaseMedia } from "#lib/loader.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const file = (name: string, type = "") => new File(["sample data"], name, { type });
const revoke = vi.fn();

beforeEach(() => {
  revoke.mockClear();
  vi.stubGlobal("URL", class extends URL { static revokeObjectURL = revoke; });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("media import", () => {
  it("rejects unsupported and empty files before creating a URL", async () => {
    vi.mocked(URL.createObjectURL).mockClear();
    await expect(createMediaFromFile(file("notes.txt", "text/plain")).media).rejects.toThrow("Unsupported file type");
    await expect(createMediaFromFile(new File([], "empty.wav")).media).rejects.toThrow("empty");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("uses a familiar extension when MIME is missing and reads video metadata once", async () => {
    const createElement = vi.spyOn(document, "createElement");
    const entry = createMediaFromFile(file("movie.MP4"));
    const video: HTMLVideoElement = createElement.mock.results[0].value;
    Object.defineProperties(video, {
      duration: { value: 12.5 }, videoWidth: { value: 1920 }, videoHeight: { value: 1080 },
    });
    video.dispatchEvent(new Event("loadedmetadata"));

    expect(createElement).toHaveBeenCalledTimes(1);
    const media = await entry.media;
    expect(media).toMatchObject({ uuid: entry.uuid, title: "movie.MP4", type: "video", duration: 12.5, dimensions: [1920, 1080] });
    expect(revoke).not.toHaveBeenCalled();
    releaseMedia(media);
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith("blob:mock");
  });

  it("reports decoding errors and releases the failed file URL", async () => {
    const createElement = vi.spyOn(document, "createElement");
    const { media } = createMediaFromFile(file("broken.wav", "audio/wav"));
    createElement.mock.results[0].value.dispatchEvent(new Event("error"));
    await expect(media).rejects.toThrow("could not read");
    expect(revoke).toHaveBeenCalledWith("blob:mock");
  });

  it("rejects invalid duration without leaving an import pending", async () => {
    const createElement = vi.spyOn(document, "createElement");
    const { media } = createMediaFromFile(file("invalid.mp3", "audio/mpeg"));
    createElement.mock.results[0].value.dispatchEvent(new Event("loadedmetadata"));
    await expect(media).rejects.toThrow("no readable duration");
    expect(revoke).toHaveBeenCalledWith("blob:mock");
  });

  it("times out and cleans up when the browser never reports metadata", async () => {
    vi.useFakeTimers();
    const { media } = createMediaFromFile(file("stalled.mp3", "audio/mpeg"));
    const failure = expect(media).rejects.toThrow("could not read");
    await vi.advanceTimersByTimeAsync(15_000);
    await failure;
    expect(revoke).toHaveBeenCalledWith("blob:mock");
  });

  it("reads the natural dimensions of images", async () => {
    const image = document.createElement("img");
    Object.defineProperties(image, {
      naturalWidth: { value: 640 }, naturalHeight: { value: 480 },
    });
    vi.stubGlobal("Image", function () { return image; });
    const { media } = createMediaFromFile(file("frame.webp", "image/webp"));
    image.dispatchEvent(new Event("load"));
    await expect(media).resolves.toMatchObject({ type: "image", dimensions: [640, 480] });
  });
});

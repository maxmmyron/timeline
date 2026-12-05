import { v4 as uuidv4 } from "uuid";

const IMPORT_TIMEOUT_MS = 15_000;
const extensionTypes: Partial<Record<string, App.MediaType>> = {
  mp4: "video", m4v: "video", mov: "video", webm: "video", ogv: "video",
  mp3: "audio", wav: "audio", ogg: "audio", oga: "audio", m4a: "audio", flac: "audio", aac: "audio", opus: "audio",
  jpg: "image", jpeg: "image", png: "image", gif: "image", webp: "image", avif: "image", bmp: "image",
};

export const createMediaFromFile = (file: File) => createMediaFromBlob(file, file.name);

export const createMediaFromBlob = (blob: Blob, title: string) => {
  const uuid = uuidv4();
  return { uuid, title, media: resolveMedia(blob, uuid, title) };
};

export const resolveMedia = async (file: Blob, uuid: string, title = (file as File).name): Promise<App.Media> => {
  if (!title) throw new Error("No filename provided.");
  if (!file.size) throw new Error("This file is empty.");

  const mime = file.type.split("/")[0];
  const extension = title.split(".").pop()?.toLowerCase() ?? "";
  const type = mime === "video" || mime === "audio" || mime === "image"
    ? mime
    : !file.type || file.type === "application/octet-stream" ? extensionTypes[extension] : undefined;
  if (!type) throw new Error("Unsupported file type. Choose a video, audio, or image file.");

  const src = URL.createObjectURL(file);
  try {
    if (type === "image") {
      const dimensions = await readImageDimensions(src);
      return { uuid, title, type, videoSrc: src, dimensions, duration: 7 };
    }

    const { duration, dimensions } = await readMetadata(src, type);
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("This file has no readable duration.");
    if (type === "audio") return { uuid, title, type, duration, audioSrc: src };
    if (!dimensions?.[0] || !dimensions[1]) throw new Error("This file has no readable video track.");
    return { uuid, title, type, duration, dimensions, audioSrc: src, videoSrc: src };
  } catch (error) {
    URL.revokeObjectURL(src);
    throw error;
  }
};

export function getMediaSource(media: App.Media) {
  const src = media.type === "audio" ? media.audioSrc : media.videoSrc;
  return typeof src === "string" && src ? src : undefined;
}

export const releaseMedia = (media: App.Media) => {
  const sources = new Set<string>();
  if ("audioSrc" in media) sources.add(media.audioSrc);
  if ("videoSrc" in media) sources.add(media.videoSrc);
  for (const src of sources) URL.revokeObjectURL(src);
};

const readImageDimensions = (src: string) => new Promise<[number, number]>((resolve, reject) => {
  const image = new Image();
  const cleanup = () => {
    clearTimeout(timeout);
    image.onload = image.onerror = null;
    image.removeAttribute("src");
  };
  const fail = () => {
    cleanup();
    reject(new Error("This browser could not read the image."));
  };
  const timeout = setTimeout(fail, IMPORT_TIMEOUT_MS);
  image.onload = () => {
    const { naturalWidth, naturalHeight } = image;
    if (!naturalWidth || !naturalHeight) return fail();
    cleanup();
    resolve([naturalWidth, naturalHeight]);
  };
  image.onerror = fail;
  image.src = src;
});

const readMetadata = (src: string, type: "audio" | "video") => new Promise<{
  duration: number;
  dimensions?: [number, number];
}>((resolve, reject) => {
  const media = document.createElement(type);
  const cleanup = () => {
    clearTimeout(timeout);
    media.onloadedmetadata = media.onerror = null;
    media.removeAttribute("src");
    media.load();
  };
  const fail = () => {
    cleanup();
    reject(new Error("This browser could not read the file. Try a different format or encoding."));
  };
  const timeout = setTimeout(fail, IMPORT_TIMEOUT_MS);
  media.preload = "metadata";
  media.onloadedmetadata = () => {
    const duration = media.duration;
    const dimensions: [number, number] | undefined = media instanceof HTMLVideoElement
      ? [media.videoWidth, media.videoHeight]
      : undefined;
    cleanup();
    resolve({ duration, dimensions });
  };
  media.onerror = fail;
  media.src = src;
});

import { vi } from "vitest";

globalThis.Image = window.Image;

// mock the HTMLMediaElement.prototype.load method, since JSDOM doesn't support loading media elements by default
window.HTMLVideoElement.prototype.load = vi.fn(() => {});
window.HTMLAudioElement.prototype.load = vi.fn(() => {});

globalThis.URL.createObjectURL = vi.fn(() => "blob:mock");

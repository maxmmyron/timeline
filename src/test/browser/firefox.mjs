import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

const suite = process.argv[2] ?? "all";
if (!["all", "preview", "export", "smoke"].includes(suite)) throw new Error(`Unknown Firefox suite: ${suite}`);
if (typeof WebSocket === "undefined") throw new Error("Firefox integration tests require Node.js 22 or newer.");

const fixturePath = "/__timeline_firefox_test";
const artifactDir = "test-results/firefox";
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Timeline Firefox tests</title>
<link rel="icon" href="data:,"><style>body{margin:0}#surface{position:relative;overflow:hidden;width:128px;height:96px;background:#000}</style></head>
<body><div id="surface"></div><div id="controls"></div><script type="module" src="/src/test/browser/fixtures.ts"></script></body></html>`;

function wait(promise, timeout, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeout); })]).finally(() => clearTimeout(timer));
}

function connectBrowser(browser) {
  let logs = "";
  return wait(new Promise((resolve, reject) => {
    const read = (chunk) => {
      logs = (logs + chunk).slice(-8000);
      const url = logs.match(/WebDriver BiDi listening on (ws:\/\/\S+)/)?.[1];
      if (url) resolve(new URL("/session", url));
    };
    browser.stdout.on("data", read);
    browser.stderr.on("data", read);
    browser.once("error", (error) => reject(new Error(`Could not launch Firefox (${error.message}). Install Firefox or set FIREFOX_BIN.`)));
    browser.once("exit", (code) => reject(new Error(`Firefox exited before BiDi connected (${code}).\n${logs}`)));
  }), 12_000, "Firefox did not expose its WebDriver BiDi endpoint.");
}

function bidi(socket) {
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
    const request = pending.get(reply.id);
    if (!request) return;
    if (reply.type === "error") request.reject(new Error(`${reply.error}: ${reply.message}`));
    else request.resolve(reply.result);
  });
  socket.addEventListener("close", () => {
    for (const request of pending.values()) request.reject(new Error("Firefox closed its BiDi connection"));
  });
  return async (method, params = {}) => {
    const current = ++id;
    const result = new Promise((resolve, reject) => pending.set(current, { resolve, reject }));
    try {
      socket.send(JSON.stringify({ id: current, method, params }));
      return await wait(result, 30_000, `Timed out running ${method}`);
    } finally { pending.delete(current); }
  };
}

const profile = await mkdtemp(join(tmpdir(), "timeline-firefox-"));
let server, browser, socket, send;
try {
  await writeFile(join(profile, "user.js"), 'user_pref("media.autoplay.default", 0);\n');
  server = await createServer({
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [{ name: "timeline-firefox-fixtures", configureServer(vite) {
      vite.middlewares.use((req, res, next) => {
        if (req.url !== fixturePath) return next();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(html);
      });
    } }],
  });
  await server.listen();
  const address = server.httpServer.address();
  browser = spawn(process.env.FIREFOX_BIN || "firefox", ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port", "0", "about:blank"], { stdio: ["ignore", "pipe", "pipe"] });
  socket = new WebSocket(await connectBrowser(browser));
  await wait(new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("Could not connect to Firefox BiDi")), { once: true });
  }), 8000, "Timed out connecting to Firefox BiDi");
  send = bidi(socket);
  await send("session.new", { capabilities: { alwaysMatch: { acceptInsecureCerts: false } } });
  const { contexts } = await send("browsingContext.getTree", {});
  const context = contexts[0].context;
  await send("browsingContext.setViewport", { context, viewport: { width: 800, height: 600 }, devicePixelRatio: 1 });
  const navigate = (path) => send("browsingContext.navigate", { context, url: `http://127.0.0.1:${address.port}${path}`, wait: "complete" });

  async function inPage(description, fn, ...args) {
    const result = await send("script.callFunction", {
      target: { context }, awaitPromise: true,
      functionDeclaration: `async () => JSON.stringify(await (${fn})(...${JSON.stringify(args)}) ?? null)`,
    });
    if (result.type === "exception") throw new Error(`${description}: ${result.exceptionDetails.text}`);
    return JSON.parse(result.result.value);
  }

  function called(name, ...args) {
    return inPage(name, (name, ...args) => window.fixtures[name](...args), name, ...args);
  }

  async function snapshot(at) {
    await called("previewAt", at);
    const { data } = await send("browsingContext.captureScreenshot", {
      context, origin: "viewport", clip: { type: "box", x: 0, y: 0, width: 128, height: 96 },
    });
    return data;
  }

  const perform = (...actions) => send("input.performActions", { context, actions });
  const pointerActions = (actions) => ({ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions });
  const pointer = (...actions) => perform(pointerActions(actions));
  const key = (type, value) => ({ type, value });
  const keyboard = (actions) => ({ type: "key", id: "keyboard", actions });
  const press = (value) => perform(keyboard([key("keyDown", value), key("keyUp", value)]));
  const move = (point, duration = 0) => ({ type: "pointerMove", origin: "viewport", duration, ...point });
  const down = { type: "pointerDown", button: 0 };
  const up = { type: "pointerUp", button: 0 };

  const clickActions = (point) => [move(point), down, up];
  const click = (point) => pointer(...clickActions(point));
  const grab = (point) => [move(point), down];
  const drag = ({ from, to }) => pointer(...grab(from), move(to, 100), up);

  async function smokeEditor() {
    await navigate("/");
    const waitForElement = (selector, text = null) => inPage(`wait for ${text ?? selector}`, (selector, text) => new Promise((resolve, reject) => {
      const check = () => {
        if (![...document.querySelectorAll(selector)].some((element) => text === null || element.textContent?.trim() === text)) return;
        clearTimeout(timeout);
        observer.disconnect();
        resolve(null);
      };
      const observer = new MutationObserver(check);
      const timeout = setTimeout(() => {
        observer.disconnect();
        reject(new Error(`Editor never rendered ${text ?? selector}`));
      }, 20_000);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      check();
    }), selector, text);
    const buttonCenter = (title) => inPage(`find ${title} button`, (title) => {
      const button = [...document.querySelectorAll("main button")].find((button) => button.textContent?.trim() === title);
      if (!(button instanceof HTMLButtonElement) || button.disabled) throw new Error(`No enabled ${title} button`);
      button.scrollIntoView({ block: "center", inline: "nearest" });
      const bounds = button.getBoundingClientRect();
      return { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2) };
    }, title);
    const paneState = () => inPage("read editor panes", () => ({
      active: [...document.querySelectorAll('main button[aria-pressed="true"]')]
        .map((button) => button.textContent?.trim())
        .filter((text) => text === "Preview" || text === "Export"),
      exportMounted: !!document.querySelector('section[aria-label="Export project"]'),
      emptyPreview: document.querySelector("main")?.textContent?.includes("Add a visual clip to the timeline"),
    }));
    const playbackState = () => inPage("read playback and clip count", () => ({
      status: document.querySelector("footer")?.textContent?.match(/\b(?:PAUSED|PLAYING)\b/)?.[0],
      focused: document.activeElement?.textContent?.trim(),
      clips: document.querySelectorAll("[data-timeline-clip]").length,
    }));

    // The workspace mounts after the layout's client-side AudioContext initialization.
    await waitForElement("[data-timeline-pane]");
    const preview = { active: ["Preview"], exportMounted: false, emptyPreview: true };
    assert.deepEqual(await paneState(), preview, "The hydrated workspace starts in Preview");
    await click(await buttonCenter("Export"));
    assert.deepEqual(await paneState(), { active: ["Export"], exportMounted: true, emptyPreview: false }, "Export replaces Preview");
    await click(await buttonCenter("Preview"));
    assert.deepEqual(await paneState(), preview, "Preview replaces Export");

    await inPage("import generated PNG", async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 16;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not create an image canvas");
      ctx.fillStyle = "#20d060";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve, reject) => canvas.toBlob((png) => png ? resolve(png) : reject(new Error("Could not generate PNG"))));
      const input = document.querySelector('main input[type="file"]');
      if (!(input instanceof HTMLInputElement)) throw new Error("Editor file input is missing");
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], "editor-smoke.png", { type: "image/png" }));
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const add = "Add at playhead";
    await waitForElement("main button:enabled", add);
    await click(await buttonCenter(add));
    await waitForElement("[data-preview-clip]");
    const paused = { status: "PAUSED", focused: add, clips: 1 };
    assert.deepEqual(await playbackState(), paused, "Adding one clip leaves the Add button focused");
    await press("\uE00D"); // Space must reach the global capture handler, not the focused button.
    assert.deepEqual(await playbackState(), { ...paused, status: "PLAYING" }, "Space starts playback without adding a clip");
    await press("\uE00D");
    assert.deepEqual(await playbackState(), paused, "Space pauses playback without adding a clip");

    const wheelResize = await inPage("resize timeline with Alt + wheel", async () => {
      const pane = document.querySelector("[data-timeline-pane]");
      const before = pane.getBoundingClientRect().height;
      const canceled = !pane.dispatchEvent(new WheelEvent("wheel", { altKey: true, deltaY: -48, bubbles: true, cancelable: true }));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return { canceled, change: Math.round(pane.getBoundingClientRect().height - before) };
    });
    assert.deepEqual(wheelResize, { canceled: true, change: 48 }, "Alt + wheel resizes the timeline and consumes native scrolling");
    console.log("PASS editor-route: hydration, pane switching, Space capture, and nonpassive Alt + wheel resize");
  }

  async function snapshots(times) {
    const frames = [];
    for (const at of times) frames.push(await snapshot(at));
    return frames;
  }

  async function compare(name, actual, expected, { tolerance, changed: maxChanged, mean: maxMean }) {
    const { changed, mean, diff } = await called("compare", actual, expected, tolerance);
    const summary = `${(changed * 100).toFixed(2)}% changed pixels, mean channel delta ${mean.toFixed(2)}`;
    if (changed > maxChanged || mean > maxMean) {
      await mkdir(artifactDir, { recursive: true });
      await Promise.all(Object.entries({ actual, expected, diff }).map(([label, image]) =>
        writeFile(join(artifactDir, `${name}-${label}.png`), Buffer.from(image, "base64"))));
      assert.fail(`${name}: ${summary}. See ${artifactDir}/${name}-*.png`);
    }
    console.log(`PASS ${name}: ${summary}`);
  }

  async function compareFrames(prefix, labels, frames, references, limits) {
    assert.equal(frames.length, labels.length, `${prefix}: decoded frame count`);
    assert.equal(references.length, labels.length, `${prefix}: reference frame count`);
    for (const [i, label] of labels.entries()) await compare(`${prefix}-${label}`, frames[i], references[i], limits);
  }

  function assertFrameGrid(timestamps, fps, label) {
    for (const [index, at] of timestamps.entries()) {
      assert.ok(Math.abs(at - index / fps) <= 0.001, `${label} frame ${index} has unexpected timestamp ${at}`);
    }
  }

  if (suite === "all" || suite === "smoke") await smokeEditor();
  // Use a new document so the editor's stores and animation loop cannot leak into the fixtures.
  if (suite !== "smoke") await navigate(fixturePath);

  if (suite === "all" || suite === "preview") {
    await called("scene", false);
    for (const [label, at] of [["gap", 0.1], ["before-overlay", 0.3], ["layered-transform", 0.9], ["past-trim", 1.65]]) {
      await compare(`preview-${label}`, await snapshot(at), await called("expected", at), { tolerance: 3, changed: 0.005, mean: 0.5 });
    }
    await called("scene", true);
    await compare("preview-blur-fade-bypass", await snapshot(0.9), await called("expected", 0.9), { tolerance: 5, changed: 0.02, mean: 1 });

    const { insertion, dragTo } = await called("volumeGraphScene");
    await press("\uE006"); // Return on the focused graph surface.
    assert.deepEqual(await called("volumeGraphKeys"), [[0, 1], [0.25, 1], [1, 1]]);
    await click(insertion);
    assert.equal((await called("volumeGraphKeys")).length, 3, "A plain mouse click must not insert a key");
    await perform(
      keyboard([key("keyDown", "\uE009"), { type: "pause" }, { type: "pause" }, key("keyUp", "\uE009")]),
      pointerActions(clickActions(insertion)),
    );
    let keys = await called("volumeGraphKeys");
    assert.equal(keys.length, 4);
    assert.ok(Math.abs(keys[2][0] - 0.65) < 0.02 && Math.abs(keys[2][1] - 1.2) < 0.04);
    await drag({ from: insertion, to: dragTo });
    keys = await called("volumeGraphKeys");
    assert.ok(Math.abs(keys[2][0] - 0.8) < 0.02 && Math.abs(keys[2][1] - 0.8) < 0.04);
    const beforeShift = keys[2];
    const keyCenter = await called("controlCenter", "Automation key 3");
    await perform(
      keyboard([key("keyDown", "\uE008"), { type: "pause" }, { type: "pause" }, { type: "pause" }, key("keyUp", "\uE008")]),
      pointerActions([...grab(keyCenter), move({ x: keyCenter.x - 24, y: keyCenter.y - 6 }, 100), up]),
    );
    keys = await called("volumeGraphKeys");
    assert.ok(keys[2][0] < beforeShift[0], "Shift-drag should move along the dominant axis");
    assert.equal(keys[2][1], beforeShift[1], "Shift-drag should preserve the other axis");

    await click(insertion); // Focus the plot without changing the selected key.
    await press("\uE017"); // Delete.
    await press("\uE003"); // Backspace with no key left selected must not delete the clip.
    assert.deepEqual(await called("volumeGraphKeys"), [[0, 1], [0.25, 1], [1, 1]]);
    await called("focusVolumeKey", 1);
    await press("\uE017"); // The first key cannot be removed.
    assert.deepEqual(await called("volumeGraphKeys"), [[0, 1], [0.25, 1], [1, 1]]);
    await called("focusVolumeKey", 2);
    await press("\uE003");
    assert.deepEqual(await called("volumeGraphKeys"), [[0, 1], [1, 1]]);
    await press("\uE006"); // Return restores the playhead key from the plot.
    assert.deepEqual(await called("lockPendingVolumeKey"), [[0, 1], [0.25, 1], [1, 1]]);
    await press("\uE017"); // With the graph closed, Delete removes the clip again.
    assert.equal(await called("volumeGraphKeys"), null);
    console.log("PASS volume-automation: insertion, constrained drag, focus-scoped deletion, protected endpoints, and rejecting a locked draft");

    const loop = await called("loopControlScene");
    assert.deepEqual(await called("loopControlState"), [false, "false"]);
    await click(loop);
    assert.deepEqual(await called("loopControlState"), [true, "true"]);
    await press("l");
    assert.deepEqual(await called("loopControlState"), [false, "false"]);
    console.log("PASS loop icon: starts off and tracks both click and shortcut");

    await drag(await called("trimScene"));
    assert.deepEqual(await called("trimTimings"), [[1.25, 1.75, 0, 0], [4, 2, 0, 0]]);
    await drag(await called("trimDrag", "right", -25));
    assert.deepEqual(await called("trimTimings"), [[1.25, 1.5, 0, 0], [4, 2, 0, 0]]);
    console.log("PASS clip-trim-handles: left and right trims preserve the shared source");

    const { from: scrubFrom, sweepTo, release, initialColor, finalSourceTime } = await called("scrubVideoScene");
    await pointer(...grab(scrubFrom), move(sweepTo, 1600));
    const heldFrames = (await called("heldScrubFrames")).filter((color) => color !== initialColor);
    assert.ok(heldFrames.length >= 2, `Expected multiple new decoded frames before pointer release, got ${JSON.stringify(heldFrames)}`);
    await pointer(move(release), up);
    await called("waitForScrubFrame", finalSourceTime, "white");
    console.log("PASS video-scrubbing: decoded frames during a held ruler drag and an exact trimmed frame on release");

    await drag(await called("transformDragScene"));
    assert.ok(await called("transformDragPosition") > 12, "Preview drag updates the playhead's transform key");
    console.log("PASS transform-automation: Inspector and Preview edit the same key");
  }

  if (suite === "all" || suite === "export") {
    await called("checkOutputControls");
    console.log("PASS export-controls: narrow light/dark layout, validation, and settings persistence");
    await drag(await called("trackScene"));
    const foreground = await called("assertTrackMove");
    await drag(await called("trackDragPoints", "audio"));
    await called("assertTrackMove");
    await compare("preview-track-foreground", await snapshot(0.9), foreground, { tolerance: 3, changed: 0.005, mean: 0.5 });
    const grip = await called("controlCenter", "Reorder V2");
    const slot = await called("controlCenter", "Reorder V1");
    const held = { x: grip.x, y: slot.y - 7 };
    await pointer(...grab(grip), move(held, 100));
    assert.ok(Math.abs((await called("controlCenter", "Reorder V2")).y - held.y) <= 1, "Dragged grip follows the pointer across slots");
    await called("assertTrackOrder", "2,1,1,2");
    await pointer(up);
    await called("reorderAudioWithKeys");
    await called("assertTrackOrder", "1,2,2,1");
    console.log("PASS timeline-track-handle: pointer-following drag and keyboard reordering");
    const reordered = await snapshot(0.9);
    await compare("preview-track-reorder", reordered, await called("expected", 0.9), { tolerance: 3, changed: 0.005, mean: 0.5 });
    const [trackFrame] = await called("renderFrames", [0.9], true, "worker");
    await compare("export-track-reorder", trackFrame, reordered, { tolerance: 20, changed: 0.04, mean: 5 });
    await pointer(move({ x: 300, y: 20 }));
    assert.equal(await called("removeVisibility"), 0, "Remove is hidden outside its header");
    await pointer(move(await called("controlCenter", "Remove V2")));
    assert.equal(await called("removeVisibility"), 1, "Remove is visible on header hover");
    await called("removeFixtureTrack");
    await compare("preview-track-removal", await snapshot(0.9), reordered, { tolerance: 3, changed: 0.005, mean: 0.5 });
    const sweep = await called("prepareTrackSweep");
    await pointer(...grab(sweep.from));
    for (const fraction of [0.2, 0.28, 0.44, 0.56, 0.72, 0.95, 0.6, 0.24, 0.8, 1]) {
      const y = Math.round(sweep.from.y + (sweep.to.y - sweep.from.y) * fraction);
      await pointer(move({ x: sweep.from.x, y }, 16));
      const grip = await called("controlCenter", "Reorder V4");
      assert.ok(Math.abs(grip.y - y) <= 1, `Grip stalled during multi-track drag: ${grip.y}, expected ${y}`);
    }
    await called("assertTrackOrder", "4,3,2,1,2,1");
    await pointer(up);
    await called("assertTrackOrder", "3,2,1,4,2,1");
    console.log("PASS timeline-multi-track-drag: repeated crossings and reversals follow the pointer");
    await called("checkTrackScrolling");
    console.log("PASS timeline-track-scrolling");
    const states = await called("trackOutputScene");
    const visible = await snapshot(0.9);
    assert.deepEqual(await called("previewAudioTracks"), ["low", "high"]);
    await called("clickTrackControl", "Lock V2");
    await drag(states.lockedDrag);
    await called("assertLockedClip");
    await compare("preview-locked-track", await snapshot(0.9), visible, { tolerance: 3, changed: 0.005, mean: 0.5 });
    await called("clickTrackControl", "Mute A2");
    assert.deepEqual(await called("previewAudioTracks"), ["low"]);
    await compare("export-locked-track-and-mute", await called("renderTrackStates", true), visible, { tolerance: 20, changed: 0.04, mean: 5 });
    await called("clickTrackControl", "Visibility V2");
    await compare("preview-hidden-track", await snapshot(0.9), states.red, { tolerance: 3, changed: 0.005, mean: 0.5 });
    await compare("export-hidden-track", await called("renderTrackStates", true), states.red, { tolerance: 20, changed: 0.04, mean: 5 });
    await called("clickTrackControl", "Visibility V1");
    await called("clickTrackControl", "Mute A1");
    assert.deepEqual(await called("previewAudioTracks"), []);
    await compare("export-all-tracks-disabled", await called("renderTrackStates", false), states.black, { tolerance: 20, changed: 0.04, mean: 5 });
    await called("clickTrackControl", "Mute A2");
    assert.deepEqual(await called("previewAudioTracks"), ["high"]);
    await called("scene", false);
    const times = [0.1, 0.3, 0.9];
    const references = await snapshots(times);
    const frames = await called("renderFrames", times, true, "worker");
    await compareFrames("export", ["gap", "base", "layered-transform"], frames, references, { tolerance: 20, changed: 0.04, mean: 5 });
    const [trimGap, trimmed] = await called("renderTrimmedVideo");
    await compare("export-video-trim-gap", trimGap, references[0], { tolerance: 20, changed: 0.04, mean: 5 });
    await compare("export-video-trim", trimmed, frames[2], { tolerance: 22, changed: 0.06, mean: 6 });
    for (const [mode, prefix, labels] of [
      ["hold", "export-shared-video", ["before", "first", "second", "repeat", "last", "after"]],
      ["up", "export-interpolation", ["before", "first-blend", "aligned", "second-blend", "last", "after"]],
      ["down", "export-downsample", ["before", "blend", "aligned", "after"]],
    ]) {
      const { frames, references } = await called("renderSharedVideo", mode);
      await compareFrames(prefix, labels, frames, references, { tolerance: 22, changed: 0.04, mean: 6 });
    }
    for (const [format, fps, mime] of [["webm", 60, "video/webm"], ["mkv", 12.5, "video/x-matroska"], ["mp4", 24, "video/mp4"]]) {
      const result = await called("renderFormat", format, fps);
      if (result.unsupported) {
        console.log(`PASS export-${format}: unavailable encoder reported without changing format`);
        continue;
      }
      assert.equal(result.filename, `timeline.${format}`);
      assert.equal(result.mime.split(";")[0], mime);
      assert.equal(result.timestamps.length, Math.ceil(result.duration * fps));
      assertFrameGrid(result.timestamps, fps, format);
      console.log(`PASS export-${format}: ${fps} fps, ${result.audio ? "with" : "without"} audio`);
    }
    await called("scene", true);
    const reference = await snapshot(0.9);
    const [frame] = await called("renderFrames", [0.9], false, "worker");
    await compare("export-blur-fade-bypass", frame, reference, { tolerance: 15, changed: 0.04, mean: 5 });
    for (const effect of ["distort", "blur-distort"]) {
      await called("scene", effect);
      const times = [0.9, 1.3];
      const references = await snapshots(times);
      const exported = await called("renderFrames", times, false, "document");
      for (const [i, at] of times.entries()) {
        const raw = await called("compositedStill", at);
        await compare(`composite-${effect}-${at}`, raw, references[i], { tolerance: 8, changed: 0.015, mean: 2 });
        await compare(`export-${effect}-${at}`, exported[i], raw, { tolerance: 25, changed: 0.065, mean: 7 });
      }
    }
    await called("scene", false);
    await called("cancelExport");
    console.log("PASS export-cancellation");
    const { timestamps, duration, fps, renderMs, decoded, maxMarkerError } = await called("measureExportCadence");
    assert.equal(timestamps.length, 300, "Encoded frame count for 10 seconds at 30 fps");
    assert.equal(decoded, timestamps.length, "Decoded frame count");
    assertFrameGrid(timestamps, fps, "Motion cadence");
    assert.ok(maxMarkerError <= 2, `Marker position deviated by up to ${maxMarkerError} pixels`);
    console.log(`PASS export-motion-cadence: ${timestamps.length} frames at ${fps} fps (${(renderMs / 1000).toFixed(2)} s render, ${duration} s timeline)`);
  }
} finally {
  if (send && socket.readyState === WebSocket.OPEN) await wait(send("session.end"), 1500, "Firefox session did not close").catch(() => {});
  socket?.close();
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const exited = new Promise((resolve) => browser.once("exit", resolve));
    browser.kill();
    await wait(exited, 3000, "Firefox did not exit").catch(() => browser.kill("SIGKILL"));
  }
  await server?.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}

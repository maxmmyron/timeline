<script lang="ts">
  import { audioClips, loopPlayback, paused, pointerMode, scale, selected, time, videoClips } from "$lib/stores";
  import { fitTimelineToProject, updateScrubberAndScroll, zoomTimeline } from "$lib/utils";
  import { getTimelineEnd } from "$lib/clip-timing";
  import IconButton from "../IconButton.svelte";
  import Runtime from "../Runtime.svelte";
  import { handlePlaybackSpace } from "$lib/playback-shortcut";
  import { getEditorShortcut, keyOpenAutomation } from "$lib/editor-shortcuts";
  import { duplicateSelectedClip, getClipBoundary, splitTimelineClip } from "$lib/timeline-edits";
  import ShortcutReference from "../ShortcutReference.svelte";

  let shortcutReference: ShortcutReference;

  $: projectEnd = getTimelineEnd([...$videoClips, ...$audioClips]);


  const decrease = () => zoomTimeline($scale / 1.5);
  const increase = () => zoomTimeline($scale * 1.5);

  function seekTo(value: number) {
    $paused = true;
    updateScrubberAndScroll(value);
  }

  function handleShortcut(event: KeyboardEvent) {
    const action = getEditorShortcut(event);
    if (!action) return false;
    event.preventDefault();
    const navigating = action === "previousBoundary" || action === "nextBoundary";
    if (event.repeat && !navigating) return true;
    switch (action) {
      case "selectTool": $pointerMode = "select"; break;
      case "sliceTool": $pointerMode = "slice"; break;
      case "split": {
        const clip = ($selected?.[1] === "audio" ? $audioClips : $videoClips).find((item) => item.uuid === $selected?.[0]);
        if (clip) splitTimelineClip(clip, $time);
        break;
      }
      case "previousBoundary":
      case "nextBoundary": {
        const boundary = getClipBoundary([...$videoClips, ...$audioClips], $time, action === "previousBoundary" ? -1 : 1);
        if (boundary !== undefined) seekTo(boundary);
        break;
      }
      case "loop": $loopPlayback = !$loopPlayback; break;
      case "fit": fitTimelineToProject(projectEnd); break;
      case "keyframe": keyOpenAutomation(); break;
      case "duplicate": duplicateSelectedClip(); break;
      case "help": shortcutReference.show(); break;
    }
    return true;
  }

  function togglePlayback() {
    if ($paused && $loopPlayback && projectEnd > 0 && $time >= projectEnd) updateScrubberAndScroll(0);
    $paused = !$paused;
  }
</script>

<svelte:window
  on:keydown|capture={(event) => handlePlaybackSpace(event, togglePlayback)}
  on:keyup|capture={(event) => handlePlaybackSpace(event, togglePlayback)}
  on:keydown={(e) => {
    if (handleShortcut(e) || e.defaultPrevented || e.isComposing) return;
    const target = e.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, button, a, [role="grid"], [aria-label="Timeline horizontal scroll"]'))) return;

    if (e.ctrlKey && e.altKey) {
      if (e.key === "=") increase();
      else if (e.key === "-") decrease();
      else if (e.key === "0") zoomTimeline(1);
      else return;
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const step = e.shiftKey ? 0.5 : 1 / 60;
      if (e.key === "ArrowLeft") seekTo(Math.max(0, $time - step));
      else if (e.key === "ArrowRight") seekTo($time + step);
      else if (e.key === "Home") seekTo(0);
      else if (e.key === "End") seekTo(projectEnd);
      else return;
    } else return;
    e.preventDefault();
  }}
/>

<div
  class="editor-bar flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 text-[var(--muted)]"
>
  <h2 class="editor-label flex items-center gap-2 pr-1"><span class="text-[var(--accent)]" aria-hidden="true">04</span> Timeline</h2>
  <div class="flex gap-0.5 border-l border-[var(--line)] pl-2">
    <IconButton
      name="Pointer"
      alt="Select clips (V)"
      aria-keyshortcuts="V"
      toggled={$pointerMode === "select"}
      on:click={() => ($pointerMode = "select")}
    />
    <IconButton
      name="SplitClip"
      alt="Split Clip tool (C)"
      aria-keyshortcuts="C"
      toggled={$pointerMode === "slice"}
      on:click={() => ($pointerMode = "slice")}
    />
  </div>
  <div class="flex items-center gap-1 border-l border-[var(--line)] pl-2">
    <IconButton name="ZoomOut" alt="Zoom Out" on:click={decrease} />
    <input class="w-12 sm:w-20" aria-label="Timeline zoom" aria-valuetext={`${Math.round($scale * 100)}%`} type="range" min={Math.log(0.02)} max={Math.log(5)} step="any" value={Math.log($scale)} on:input={(event) => zoomTimeline(Math.exp(event.currentTarget.valueAsNumber))} />
    <IconButton name="ZoomIn" alt="Zoom In" on:click={increase} />
    <span class="hidden w-9 text-right text-[11px] tabular-nums sm:inline">{Math.round($scale * 100)}%</span>
  </div>
  <div class="ml-auto flex items-center gap-0.5">
    <button type="button" class="editor-control h-6 px-1.5" aria-pressed={$loopPlayback} title="Loop the timeline (L)" aria-keyshortcuts="L" on:click={() => ($loopPlayback = !$loopPlayback)}>Loop</button>
    <IconButton
      name="BeginningSkip"
      alt="Skip to start"
      on:click={() => seekTo(0)}
    />
    <IconButton
      name={$paused ? "Play" : "Pause"}
      alt={$paused ? "Play" : "Pause"}
      on:click={togglePlayback}
    />
    <IconButton
      name="EndSkip"
      alt="Skip to end"
      on:click={() => seekTo(projectEnd)}
    />
  </div>
  <span class="border border-[var(--line)] bg-[var(--inset)] px-1.5 py-0.5 text-[var(--accent)]"><Runtime time={$time} /></span>
  <button type="button" class="editor-control h-6 w-6" aria-label="Editor shortcuts" aria-keyshortcuts="?" title="Editor shortcuts (?)" on:click={() => shortcutReference.show()}>?</button>
</div>

<ShortcutReference bind:this={shortcutReference} />

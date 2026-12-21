import { Capacitor } from "@capacitor/core";

const audioContexts = new Set();
const resumingContexts = new WeakSet();
const NativeAudioContext = window.AudioContext || window.webkitAudioContext;
let playbackActive = false;

function resumeContext(context) {
  if (!playbackActive || context.state !== "suspended" || resumingContexts.has(context)) return;
  resumingContexts.add(context);
  context.resume()
    .catch((resumeError) => {
      window.dispatchEvent(new CustomEvent("jiplash-audio-resume-error", {
        detail: resumeError,
      }));
    })
    .finally(() => resumingContexts.delete(context));
}

function resumeActiveContexts() {
  if (playbackActive) audioContexts.forEach(resumeContext);
}

if (Capacitor.getPlatform() === "android" && NativeAudioContext) {
  // Keep the simulator's audio graph active when Android suspends Web Audio.
  class BackgroundAudioContext extends NativeAudioContext {
    constructor(...args) {
      super(...args);
      audioContexts.add(this);
      this.addEventListener("statechange", () => {
        if (this.state === "closed") audioContexts.delete(this);
        else resumeContext(this);
      });
    }
  }

  window.AudioContext = BackgroundAudioContext;
  if (window.webkitAudioContext === NativeAudioContext) {
    window.webkitAudioContext = BackgroundAudioContext;
  }

  document.addEventListener("visibilitychange", resumeActiveContexts);
  window.addEventListener("pageshow", resumeActiveContexts);
  window.addEventListener("focus", resumeActiveContexts);
}

export function setBackgroundAudioActive(isActive) {
  playbackActive = isActive;
  if (isActive) resumeActiveContexts();
}

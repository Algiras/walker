import { isCached, Progress } from "../voice/cache";
import { PickDecider } from "../voice/decide";
import { TEV1_DATA_URL } from "../voice/tev1";
import { $ } from "./dom";
import { trapFocus } from "./modal";

type Step = "llm";

export interface SetupHooks {
  /** The model is loaded. */
  onModel: (decider: PickDecider) => void;
  /** The dialog was closed. */
  onClose: () => void;
}

function stepProgress(step: Step): Progress {
  const li = $(`step-${step}`);
  const state = li.querySelector<HTMLElement>(".step-state")!;
  const track = li.querySelector<HTMLElement>(".sk-track")!;
  const fill = track.querySelector<HTMLElement>("i")!;
  const files = new Map<string, { got: number; total: number }>();
  let best = 0;
  li.classList.remove("cached", "done", "failed");
  fill.style.width = "0";
  track.classList.add("skeleton");
  state.textContent = "Starting";
  return (file, got, total) => {
    files.set(file, { got, total: total || got });
    let g = 0, t = 0;
    for (const v of files.values()) { g += v.got; t += v.total; }
    best = Math.max(best, t ? g / t : 0);
    fill.style.width = `${best * 100}%`;
    track.setAttribute("aria-valuenow", String(Math.round(best * 100)));
    state.textContent = `${Math.round(best * 100)}%`;
  };
}

function stepEnd(step: Step, outcome: "done" | "failed", text: string) {
  const li = $(`step-${step}`);
  li.classList.remove("cached");
  li.classList.add(outcome);
  li.querySelector(".sk-track")!.classList.remove("skeleton");
  li.querySelector<HTMLElement>(".step-state")!.textContent = text;
  if (outcome === "done") li.querySelector<HTMLElement>("i")!.style.width = "100%";
}

/** The optional download of the decision model. While it is open the game stands still. */
export class Setup {
  open = false;
  private ready = false;
  private untrap: (() => void) | null = null;
  private el = $("setup");
  private startBtn = $<HTMLButtonElement>("start");
  private loadBtn = $<HTMLButtonElement>("load");

  constructor(private hooks: SetupHooks) {
    this.startBtn.addEventListener("click", () => this.close());
    this.loadBtn.addEventListener("click", () => void this.load());
    $("setupOpen").addEventListener("click", () => void this.show());
  }

  private note(message: string) { $("setup-note").textContent = message; }

  private async show() {
    this.open = true;
    this.el.hidden = false;
    this.untrap ??= trapFocus(this.el, [...document.querySelectorAll<HTMLElement>("body > header, body > main")]);
    const gpu = "gpu" in navigator;
    this.loadBtn.hidden = this.ready;
    this.loadBtn.disabled = !gpu;
    (gpu && !this.ready ? this.loadBtn : this.startBtn).focus();
    if (this.ready) return;
    const hit = await isCached(TEV1_DATA_URL);
    const li = $("step-llm");
    li.classList.toggle("cached", hit);
    li.querySelector<HTMLElement>(".step-state")!.textContent = hit ? "Downloaded" : "Not downloaded";
    this.note(!gpu ? "WebGPU is not available in this browser, so the model cannot run. Keyword matching still works." : hit ? "Already downloaded. Loading takes a few seconds." : "Downloads about 770 MB once, then it is cached in this browser.");
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.el.hidden = true;
    this.untrap?.();
    this.untrap = null;
    this.hooks.onClose();
  }

  private async load() {
    this.loadBtn.disabled = true;
    this.loadBtn.textContent = "Loading…";
    try {
      // The model's runtime is large, so the page only fetches it when the player asks for the model.
      const { loadPicker } = await import("../voice/llm");
      const decider = new PickDecider("Tev1 0.8B", await loadPicker(stepProgress("llm")));
      stepEnd("llm", "done", "webgpu");
      this.hooks.onModel(decider);
      this.ready = true;
      this.loadBtn.hidden = true;
      this.note("Ready.");
      this.startBtn.focus();
    } catch (e) {
      stepEnd("llm", "failed", "Failed");
      this.note(`Failed: ${(e as Error).message}`);
      this.loadBtn.disabled = false;
      this.loadBtn.textContent = "Try again";
    }
  }
}

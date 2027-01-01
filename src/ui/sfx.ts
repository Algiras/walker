import { sound } from "../game/engine";

/** Plays the effects the module synthesises. Silent until the first click or key press, as browsers require. */
export class Sfx {
  enabled = true;
  private context: AudioContext | null = null;
  private buffers = new Map<number, AudioBuffer>();
  private last = new Map<number, number>();

  unlock() {
    if (typeof AudioContext === "undefined") return;
    this.context ??= new AudioContext();
    void this.context.resume();
  }

  play(id: number) {
    const ctx = this.context;
    if (!ctx || !this.enabled || ctx.state !== "running") return;
    // Many towers firing at once would otherwise add up to noise.
    if (ctx.currentTime - (this.last.get(id) ?? -1) < 0.06) return;
    this.last.set(id, ctx.currentTime);
    let buffer = this.buffers.get(id);
    if (!buffer) {
      const samples = sound(id, ctx.sampleRate);
      buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.copyToChannel(samples, 0);
      this.buffers.set(id, buffer);
    }
    const source = ctx.createBufferSource();
    const volume = ctx.createGain();
    volume.gain.value = 0.35;
    source.buffer = buffer;
    source.connect(volume).connect(ctx.destination);
    source.start();
  }
}

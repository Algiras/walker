import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { boardSize } from "../src/ui/layout";
import { within } from "../src/ui/time";
import { HeroVoice } from "../src/voice/hero-voice";
import { Listener, Recognition, recognitionClass, onDevice } from "../src/voice/speech";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("board size", () => {
  const aspect = 18 / 11;

  it("is limited by the height when the stage is wide", () => {
    const { w, h } = boardSize({ stageW: 964, stageH: 550, chrome: 78, aspect, stacked: false });
    expect(h).toBeLessThanOrEqual(550 - 78);
    expect(w).toBeLessThanOrEqual(964);
    expect(Math.abs(w / h - aspect)).toBeLessThan(0.02);
  });

  it("is limited by the width when the stage is narrow", () => {
    expect(boardSize({ stageW: 600, stageH: 700, chrome: 78, aspect, stacked: false }).w).toBe(600);
  });

  it("never gets smaller than the minimum", () => {
    expect(boardSize({ stageW: 600, stageH: 100, chrome: 78, aspect, stacked: false }).w).toBe(240);
  });

  it("follows the width alone when the page is one column", () => {
    expect(boardSize({ stageW: 354, stageH: 100, chrome: 78, aspect, stacked: true }).w).toBe(354);
  });
});

describe("giving up on stuck work", () => {
  it("passes on the result of work that finishes in time", async () => {
    vi.useFakeTimers();
    const done = within(1000, new Promise<string>((resolve) => setTimeout(() => resolve("heard"), 200)), "Listening");
    await vi.advanceTimersByTimeAsync(300);
    await expect(done).resolves.toBe("heard");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fails with what was being done when it takes too long", async () => {
    vi.useFakeTimers();
    const done = within(1000, new Promise<string>(() => {}), "Listening");
    const failure = expect(done).rejects.toThrow("Listening took too long");
    await vi.advanceTimersByTimeAsync(1100);
    await failure;
  });

  it("passes on the failure of work that fails", async () => {
    await expect(within(1000, Promise.reject(new Error("no device")), "Listening")).rejects.toThrow("no device");
  });
});

describe("colour contrast", () => {
  const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");

  const block = (after: string) => {
    const start = css.indexOf("{", css.indexOf(after));
    for (let i = start, depth = 0; i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}" && --depth === 0) return css.slice(start + 1, i);
    }
    throw new Error(`no block after ${after}`);
  };
  const tokens = (body: string) => Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const light = tokens(block(":root {"));
  const dark = { ...light, ...tokens(block("prefers-color-scheme: dark) {\n  :root")) };

  const resolve = (all: Record<string, string>, name: string): string => {
    const v = all[name];
    const ref = v.match(/^var\(--([\w-]+)\)$/);
    return ref ? resolve(all, ref[1]) : v;
  };
  const channel = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  const text: [string, string][] = [
    ["ink", "card"], ["ink", "bg"],
    ["muted", "card"], ["muted", "bg"], ["muted", "accent-soft"],
    ["accent-text", "card"], ["accent-text", "bg"], ["accent-text", "accent-soft"],
    ["ok-text", "card"], ["warn", "card"],
  ];
  const parts: [string, string][] = [["ring", "card"], ["ring", "bg"]];

  for (const [name, theme] of [["light", light], ["dark", dark]] as const) {
    it(`keeps text readable (4.5:1) in the ${name} theme`, () => {
      for (const [fg, bg] of text) expect(ratio(resolve(theme, fg), resolve(theme, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    });

    it(`keeps the main button readable along its whole gradient in the ${name} theme`, () => {
      for (const stop of theme.fill.match(/#[0-9a-f]{6}/g)!) expect(ratio(theme["on-fill"], stop), stop).toBeGreaterThanOrEqual(4.5);
    });

    it(`keeps the focus ring visible (3:1) in the ${name} theme`, () => {
      for (const [fg, bg] of parts) expect(ratio(resolve(theme, fg), resolve(theme, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
    });
  }
});

describe("hero voice", () => {
  const LINE = "Holding position.";
  const sources: { started: boolean; stopped: boolean }[] = [];

  function setup(state: "running" | "suspended" = "running") {
    sources.length = 0;
    class Source {
      buffer: { duration: number } | null = null;
      onended: (() => void) | null = null;
      started = false;
      stopped = false;
      connect() {}
      start() {
        this.started = true;
        setTimeout(() => this.onended?.(), (this.buffer?.duration ?? 0) * 1000);
      }
      stop() {
        this.stopped = true;
        queueMicrotask(() => this.onended?.());
      }
      constructor() { sources.push(this); }
    }
    class Context {
      state = state;
      destination = {};
      createGain() { return { gain: { value: 0 }, connect: (n: unknown) => n }; }
      createDynamicsCompressor() { return { threshold: { value: 0 }, ratio: { value: 0 }, connect: (n: unknown) => n }; }
      createBufferSource() { return new Source(); }
      decodeAudioData() { return Promise.resolve({ duration: 0.5 }); }
      resume() { return state === "suspended" ? new Promise<void>(() => {}) : Promise.resolve(); }
    }
    vi.useFakeTimers();
    vi.stubGlobal("document", { baseURI: "http://localhost/" });
    vi.stubGlobal("AudioContext", Context);
    vi.stubGlobal("fetch", async (url: URL) => ({
      ok: true,
      json: async () => ({ lines: { [LINE]: "line.mp3" }, version: "1" }),
      arrayBuffer: async () => new ArrayBuffer(8),
      url,
    }));
    return new HeroVoice();
  }

  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is speaking from the moment a line is accepted until it has finished", async () => {
    const hero = setup();
    expect(hero.speaking).toBe(false);
    hero.say(LINE);
    expect(hero.speaking).toBe(true);
    await pass(300);
    expect(sources[0].started).toBe(true);
    expect(hero.speaking).toBe(true);
    await pass(500);
    expect(hero.speaking).toBe(false);
  });

  it("holds a reply back while the player is talking, and is not speaking meanwhile", async () => {
    const hero = setup();
    let talking = true;
    hero.holdWhile = () => talking;
    hero.say(LINE);
    await pass(1000);
    expect(sources).toHaveLength(0);
    expect(hero.speaking).toBe(false);
    talking = false;
    await pass(200);
    expect(sources[0].started).toBe(true);
    expect(hero.speaking).toBe(true);
  });

  it("drops a game event instead of speaking over the player", async () => {
    const hero = setup();
    hero.holdWhile = () => true;
    hero.say(LINE, 1);
    await pass(1000);
    expect(sources).toHaveLength(0);
    expect(hero.speaking).toBe(false);
  });

  it("gives up waiting for a player who never stops, rather than staying silent for ever", async () => {
    const hero = setup();
    hero.holdWhile = () => true;
    hero.say(LINE);
    await pass(7000);
    expect(sources[0]?.started).toBe(true);
  });

  it("does not start a line on a suspended audio context, and is not left speaking", async () => {
    const hero = setup("suspended");
    hero.say(LINE);
    await pass(2000);
    expect(sources).toHaveLength(0);
    expect(hero.speaking).toBe(false);
  });

  it("says nothing once switched off", async () => {
    const hero = setup();
    hero.setEnabled(false);
    hero.say(LINE);
    expect(hero.speaking).toBe(false);
    await pass(1000);
    expect(sources).toHaveLength(0);
  });
});

/** Stands in for the browser's recogniser. No real microphone is involved. */
class FakeRecognition implements Recognition {
  static made: FakeRecognition[] = [];
  lang = "";
  interimResults = false;
  continuous = true;
  processLocally?: boolean;
  onresult: Recognition["onresult"] = null;
  onerror: Recognition["onerror"] = null;
  onend: Recognition["onend"] = null;
  constructor() { FakeRecognition.made.push(this); }
  start() {}
  stop() { this.onend?.(); }
  say(text: string, isFinal: boolean) {
    this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] });
  }
}

describe("speaking an order, with a fake recogniser", () => {
  const listen = (local = false) => {
    FakeRecognition.made = [];
    const log: string[] = [];
    const listener = new Listener(FakeRecognition, local, {
      heard: (t) => log.push(`heard ${t}`),
      partial: (t) => log.push(`partial ${t}`),
      listening: (on) => log.push(on ? "on" : "off"),
      problem: (m) => log.push(m),
    });
    return { listener, log, made: () => FakeRecognition.made };
  };

  it("opens the microphone only when asked, once, and hands over the final phrase", () => {
    const { listener, log, made } = listen();
    expect(made()).toHaveLength(0);
    listener.start();
    listener.start();
    expect(made()).toHaveLength(1);
    made()[0].say("build at", false);
    made()[0].say(" build at Alpha ", true);
    listener.stop();
    expect(log).toEqual(["on", "partial build at", "heard build at Alpha", "off"]);
    expect(made()[0].processLocally).toBeUndefined();
  });

  it("asks for recognition on the device when the browser has it", () => {
    const { listener, made } = listen(true);
    listener.start();
    expect(made()[0].processLocally).toBe(true);
  });

  it("says in words why nothing was heard", () => {
    const { listener, log, made } = listen();
    listener.start();
    made()[0].onerror!({ error: "not-allowed" });
    expect(log.at(-1)).toContain("You can still type");
  });

  it("finds the recogniser only where the browser has one", async () => {
    expect(recognitionClass({})).toBeNull();
    expect(recognitionClass({ webkitSpeechRecognition: FakeRecognition })).toBe(FakeRecognition);
    expect(await onDevice(FakeRecognition)).toBe(false);
  });
});

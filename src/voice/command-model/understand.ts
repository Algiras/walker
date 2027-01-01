/**
 * Text and game state in, ranked commands with a confidence out. Which pad, enemy or perk was meant is read
 * by rules; which kind of order it is comes from the model. Legality is the game's: pass `legal`.
 */
import type { Model } from "./infer";
import { hedged, PADS, read, Slots, words } from "./text";
import { condition, When } from "./when";

export type Mode = "nearest" | "strongest" | "weakest" | "first" | "last";
export type Order =
  | { kind: "move"; to: { type: "pad"; name: string } | { type: "base" } | { type: "spawn" } }
  | { kind: "nudge"; dir: "left" | "right" | "up" | "down" }
  | { kind: "attack"; mode: Mode | "number" | "rank"; n?: number }
  | { kind: "build"; pad: string; tower?: "cannon" | "frost" }
  | { kind: "upgrade" | "sell"; pad: string }
  | { kind: "speed"; fast: boolean }
  | { kind: "choose"; slot: number }
  | { kind: "patrol" | "hold" | "pause" | "resume" | "nextwave" | "undo" | "repeat" | "preview" | "blast" | "rally" }
  /** The player left the pad to the game: resolve with `game.bestCandidate(command)`. */
  | { kind: "auto"; prefer?: "build" | "upgrade"; near?: "base" | "spawn"; area?: string; pressure?: boolean; tower?: "cannon" | "frost" }
  | { kind: "when"; when: When; count?: number; then: Order };

export interface World {
  /** Numbers (1 to 8) of the pads that have a tower. */
  towers: number[];
  /** The pad "it" and "there" mean: where the hero stands, or else the pad of the last order. */
  padInMind: number | null;
  /** Names of the perks on offer, if an offer is open. */
  offer?: string[];
}

export interface Choice { command: Order; confidence: number }
export interface Reading {
  command: Order | null;
  confidence: number;
  ranked: Choice[];
  /** Why nothing was made of it, in words for the player. */
  note?: string;
  label: string;
}

/** The game acts at 0.7; a guess about which tower was meant stays under that. */
const ASK = 0.69;
const AGAIN = "I did not catch that. Say it again?";
const FUNCTION_WORDS = new Set(["you", "me", "i", "he", "she", "they", "we", "it", "the", "a", "an", "and", "but", "or", "of", "to", "is", "um", "uh", "so"]);
const padName = (n: number) => PADS[n - 1] ? PADS[n - 1][0].toUpperCase() + PADS[n - 1].slice(1) : `${n}`;

function build(label: string, s: Slots, w: World, text: string): { command: Order | null; cap?: number; note?: string } {
  const named = s.pads[0] ?? null;
  const referred = s.refers ? w.padInMind : null;
  const pad = named ?? referred;
  const auto = (prefer?: "build" | "upgrade"): Order => ({ kind: "auto", prefer, near: s.place ?? undefined, area: s.area ?? undefined, pressure: s.pressure || undefined, tower: s.tower ?? undefined });
  const tower = s.tower ?? undefined;
  switch (label) {
    case "build": return { command: pad ? { kind: "build", pad: padName(pad), tower } : auto("build") };
    case "upgrade": return { command: pad ? { kind: "upgrade", pad: padName(pad) } : auto("upgrade") };
    case "defend": return { command: pad ? (w.towers.includes(pad) ? { kind: "upgrade", pad: padName(pad) } : { kind: "build", pad: padName(pad), tower }) : auto() };
    case "sell": {
      if (named) return { command: { kind: "sell", pad: padName(named) } };
      const guess = referred ?? (w.towers.length === 1 ? w.towers[0] : null);
      return guess ? { command: { kind: "sell", pad: padName(guess) }, cap: ASK } : { command: null, note: "Which tower should I sell?" };
    }
    case "move":
    case "nudge": {
      if (pad) return { command: { kind: "move", to: { type: "pad", name: padName(pad) } } };
      if (s.place) return { command: { kind: "move", to: { type: s.place } } };
      return s.dir ? { command: { kind: "nudge", dir: s.dir } } : { command: null, note: "Where should I go?" };
    }
    case "attack_pick":
    case "attack_nearest": case "attack_strongest": case "attack_weakest": case "attack_first": case "attack_last": {
      if (s.rank !== null) return { command: { kind: "attack", mode: "rank", n: s.rank } };
      if (label !== "attack_pick") return { command: { kind: "attack", mode: label.slice(7) as Mode } };
      return s.number !== null ? { command: { kind: "attack", mode: "number", n: s.number } } : { command: null, note: "Which enemy?" };
    }
    case "fast": return { command: { kind: "speed", fast: true } };
    case "slow": return { command: { kind: "speed", fast: false } };
    case "choose": {
      const said = words(text).join(" ");
      const byName = (w.offer ?? []).findIndex((name) => said.includes(name.toLowerCase()));
      if (!w.offer) return { command: null, note: "There is nothing to choose right now." };
      const slot = byName >= 0 ? byName : s.choice ?? (s.number !== null && s.number <= 3 ? s.number - 1 : null);
      return slot === null ? { command: null, note: "Say which one: first, second or third." } : { command: { kind: "choose", slot } };
    }
    case "none": return { command: null };
    default: return { command: { kind: label as "patrol" } };
  }
}

/** One order; split a sentence of several before calling, and pass it through `repair` first. */
export function understand(model: Model, text: string, world: World, legal: (c: Order) => boolean = () => true): Reading {
  const cond = condition(text);
  const order = cond?.rest ?? text;
  const { delex, slots } = read(order);
  const nothing = (label: string, note = AGAIN): Reading => ({ command: null, confidence: 0, ranked: [], label, note });
  if (!delex) return nothing("none");

  // A stray "you" or "the" is what recognition makes of noise.
  if (delex.split(" ").every((w) => FUNCTION_WORDS.has(w))) return nothing("none");

  const probs = model.probs(delex);
  const byScore = probs.map((p, i) => ({ p, label: model.labels[i] })).sort((a, b) => b.p - a.p);
  // While perks are on offer, a bare "the second one" picks a perk, not the second enemy.
  if (world.offer && slots.choice !== null && !/\b(attack|shoot|kill|target|hit|enemy|tower|pad)\b/.test(words(order).join(" "))) {
    byScore.unshift({ p: Math.max(byScore[0].p, ASK), label: "choose" });
  }
  const wrap = (c: Order): Order => (cond ? { kind: "when", when: cond.when, count: cond.count, then: c } : c);
  const ranked: Choice[] = [];
  for (const { p, label } of byScore.slice(0, 5)) {
    const b = build(label, slots, world, order);
    if (b.command) ranked.push({ command: wrap(b.command), confidence: Math.min(p, b.cap ?? 1) });
  }
  const best = byScore[0];
  const made = build(best.label, slots, world, order);
  // What is left after cutting out a known condition must not still hang on something.
  if (hedged(order)) return { ...nothing(best.label, "I cannot wait for that, or do a \"don't\". Say what to do now."), ranked: [] };
  if (!made.command) return { ...nothing(best.label, made.note), ranked: ranked.filter((r) => legal(r.command)) };
  const command = wrap(made.command);
  return { command, confidence: Math.min(best.p, made.cap ?? 1), ranked: ranked.filter((r) => legal(r.command)), label: best.label };
}

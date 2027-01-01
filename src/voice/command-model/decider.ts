/** The order model as one of the game's deciders. */
import type { Command } from "../../game/commands";
import { Game, PERKS } from "../../game/sim";
import type { Decider, Decision } from "../decide";
import { mismatch } from "../guard";
import { settle } from "../settle";
import type { Model } from "./infer";
import { read } from "./text";
import { Order, understand, World } from "./understand";

const worldFrom = (game: Game): World => {
  const here = game.map.pads.find((p) => Math.hypot(game.hero.pos.x - p.pos.x, game.hero.pos.y - p.pos.y) < 0.3);
  const last = game.last;
  const named = last && "pad" in last ? last.pad : last?.kind === "move" && last.to.type === "pad" ? last.to.name : null;
  return {
    towers: game.towers.map((t) => t.id),
    padInMind: here?.number ?? (named ? game.padByName(named)?.number : null) ?? null,
    offer: game.offer?.map((p) => PERKS[p].name),
  };
};

/** The pad an order names when this map does not have it. The game cannot be asked about such a pad. */
const missingPad = (game: Game, c: Order): string | null => {
  if (c.kind === "when") return missingPad(game, c.then);
  const pad = "pad" in c ? c.pad : c.kind === "move" && c.to.type === "pad" ? c.to.name : null;
  return pad && !game.padByName(pad) ? pad : null;
};

/** "Build where the enemies are" leaves the pad to the game. "Put up a tower at Bravo" read as an upgrade is a build while Bravo is empty. */
const resolve = (game: Game, c: Order, text: string): Command | null => {
  if (c.kind === "upgrade" && !game.towerAt(c.pad) && mismatch(text, c, game)) return { kind: "build", pad: c.pad, tower: read(text).slots.tower ?? undefined };
  if (c.kind !== "auto") return c as Command;
  const best = game.bestCandidate(c)?.command ?? null;
  return best?.kind === "build" && c.tower ? { ...best, tower: c.tower } : best;
};

export class ModelDecider implements Decider {
  readonly name = "order model";
  constructor(private model: Model) {}

  async decide(text: string, game: Game): Promise<Decision> {
    const t0 = performance.now();
    const r = understand(this.model, text, worldFrom(game), (c) => c.kind === "auto" || (!missingPad(game, c) && !game.refusal(c as Command)));
    const missing = r.command && missingPad(game, r.command);
    const command = r.command && !missing ? resolve(game, r.command, text) : null;
    const ranked = r.ranked.flatMap((x) => {
      const c = resolve(game, x.command, text);
      return c ? [{ command: c, confidence: x.confidence }] : [];
    });
    const s = command
      ? settle(text, command, r.confidence, game)
      : { command: null, status: "reject" as const, note: missing ? `There is no pad ${missing}.` : r.note ?? "I did not catch that. Say it again?" };
    return { ...s, confidence: r.confidence, ranked, trace: `model: ${r.label}`, ms: performance.now() - t0 };
  }
}

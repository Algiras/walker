/** Plays each order in eval/cases.txt through a decider the way main.ts would, and judges what the hero did. */
import "../tests/engine";
import type { Command } from "../src/game/commands";
import { generateMap } from "../src/game/map";
import type { Game as GameType } from "../src/game/sim";
import { Game } from "../src/game/sim";
import { decideOrder, Decider } from "../src/voice/decide";
import { splitCommands } from "../src/voice/verbs";

interface State { seed: number; towers: [pad: string, level: number][]; gold: number; warmup: number; last?: Command; paused?: boolean; fast?: boolean; offer?: string[] }

const STATES: Record<string, State> = {
  open: { seed: 21, towers: [], gold: 100, warmup: 0 },
  mid: { seed: 7, towers: [["Bravo", 1]], gold: 100, warmup: 9, last: { kind: "attack", mode: "nearest" } },
  fort: { seed: 21, towers: [["Alpha", 1], ["Charlie", 2], ["Echo", 1]], gold: 200, warmup: 8, last: { kind: "build", pad: "Echo" } },
  maxed: { seed: 11, towers: [["Alpha", 3], ["Delta", 1]], gold: 300, warmup: 12, last: { kind: "upgrade", pad: "Delta" } },
  broke: { seed: 5, towers: [["Bravo", 1], ["Delta", 2]], gold: 5, warmup: 10, last: { kind: "move", to: { type: "base" } } },
  quiet: { seed: 11, towers: [["Bravo", 1], ["Echo", 2], ["Golf", 1]], gold: 150, warmup: 0, last: { kind: "move", to: { type: "pad", name: "Charlie" } } },
  paused: { seed: 7, towers: [["Alpha", 1]], gold: 100, warmup: 8, paused: true },
  offer: { seed: 21, towers: [["Alpha", 1]], gold: 200, warmup: 0, offer: ["Bounty", "Shrapnel", "Masons"] },
  fast: { seed: 7, towers: [["Alpha", 1]], gold: 100, warmup: 8, fast: true },
};

export function buildState(name: string): GameType {
  const s = STATES[name];
  if (!s) throw new Error(`no state ${name}`);
  const g = new Game(generateMap(s.seed));
  for (const [pad, level] of s.towers) g.addTower(pad, level);
  g.gold = s.gold;
  // The rewritten game waits to be told before the first wave.
  if (s.warmup) g.command({ kind: "nextwave" });
  for (let i = 0; i < Math.round(s.warmup * 30); i++) g.step(1 / 30);
  g.gold = s.gold;
  g.hero.order = { type: "idle" };
  // Away from every pad, the base and the spawn, so no walk is pruned by position.
  g.hero.pos = { x: 9, y: 5.5 };
  // Something has happened already, so there is something to undo.
  if (name !== "open") g.command({ kind: "hold" });
  g.last = s.last ?? null;
  if (s.paused) g.command({ kind: "pause" });
  if (s.fast) g.command({ kind: "speed", fast: true });
  // The rewritten game's upgrade offer, which this copy of the game lacks.
  if (s.offer) Object.defineProperty(g, "offer", { get: () => [3, 1, 6] });
  return g;
}

export interface Case { state: string; category: string; heldout: boolean; text: string; accept: string[][] }

export const parseCases = (file: string): Case[] =>
  file.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => {
    const [state, category, heldout, text, accept] = l.split("~");
    return { state, category, heldout: heldout === "1", text, accept: accept.split(" ; ").map((a) => a.split("|")) };
  });

const NEWER = new Set(["blast", "rally", "preview", "choose", "when"]);

export function encode(c: Command): string {
  switch (c.kind) {
    case "when": return `when:${c.when}:${encode(c.then)}`;
    case "choose": return `choose:${c.slot}`;
    case "move": return `move:${c.to.type === "pad" ? c.to.name : c.to.type}`;
    case "nudge": return `nudge:${c.dir}`;
    case "attack": return c.n === undefined ? `attack:${c.mode}` : `attack:${c.mode}:${c.n}`;
    case "build": return `build:${c.pad}${(c as { tower?: string }).tower ? `:${(c as { tower?: string }).tower}` : ""}`;
    case "upgrade": case "sell": return `${c.kind}:${c.pad}`;
    case "speed": return `speed:${c.fast ? "fast" : "normal"}`;
    default: return c.kind;
  }
}

function fitsGoal(g: GameType, c: Command, goal: string): boolean {
  if (c.kind !== "build" && c.kind !== "upgrade") return false;
  const stats = g.padStats();
  const chosen = stats.find((s) => s.name === c.pad)!;
  const top = (f: (s: (typeof stats)[number]) => number, n: number) => [...stats].sort((a, b) => f(b) - f(a)).slice(0, n).includes(chosen);
  if (goal === "any") return true;
  if (goal === "base") return top((s) => s.progress, 3);
  if (goal === "spawn") return top((s) => -s.progress, 3);
  if (goal === "pressure") return !stats.some((s) => s.threat > 0) || chosen.threat > 0 || top((s) => s.threat, 2);
  return chosen.where.includes(goal);
}

const accepts = (g: GameType, c: Command, want: string) =>
  want.startsWith("defend:") ? fitsGoal(g, c, want.slice(7)) : encode(c) === want;

export type Fault = "ok" | "wrong action" | "needless ask" | "wrong ask" | "missed" | "dropped";
export interface Step { clause: string; status: string; did: string; confidence: number; ms: number; fault: Fault; trace: string }
export interface Result extends Omit<Case, "accept"> { accept: string[][]; steps: Step[]; fault: Fault }

const SEVERITY: Fault[] = ["ok", "needless ask", "wrong ask", "missed", "dropped", "wrong action"];

function judge(g: GameType, want: string[], command: Command | null, status: string): { did: string; fault: Fault } {
  const held = status === "reject" || !command || (!NEWER.has(command.kind) && !!g.refusal(command));
  if (held) return { did: "refuse", fault: want.includes("refuse") ? "ok" : "missed" };
  const fits = want.some((w) => accepts(g, command, w));
  if (status === "act") return { did: encode(command), fault: fits ? "ok" : "wrong action" };
  const did = `ask:${encode(command)}`;
  if (want.includes("ask") || want.some((w) => w.startsWith("ask:") && accepts(g, command, w.slice(4)))) return { did, fault: "ok" };
  return { did, fault: fits ? "needless ask" : "wrong ask" };
}

/** Lets the hero finish before the next clause is decided, as the game's queue does. */
function finish(g: GameType) {
  const paused = g.paused;
  if (paused) g.command({ kind: "resume" });
  const gold = g.gold;
  for (let i = 0; i < 600 && g.hero.order.type !== "idle"; i++) {
    const o = g.hero.order;
    if (i > 90 && (o.type === "patrol" || (o.type === "attack" && o.n === undefined))) break;
    g.step(1 / 30);
  }
  // Kill rewards would make affordability depend on how long the walk was.
  g.gold = Math.min(g.gold, gold);
  if (paused) g.command({ kind: "pause" });
}

export async function runCase(decider: Decider, c: Case): Promise<Result> {
  const g = buildState(c.state);
  const clauses = splitCommands(c.text);
  const steps: Step[] = [];
  for (let i = 0; i < clauses.length; i++) {
    const want = c.accept[i] ?? ["refuse"];
    const d = await decideOrder(decider, clauses[i], g);
    const { did, fault } = judge(g, want, d.command, d.status);
    steps.push({ clause: clauses[i], status: d.status, did, confidence: d.confidence, ms: d.ms, fault, trace: d.trace });
    if (did === "refuse" || did.startsWith("ask:")) break;
    if (!NEWER.has(d.command!.kind)) {
      g.command(d.command!);
      finish(g);
    }
  }
  let fault = steps.reduce<Fault>((w, s) => (SEVERITY.indexOf(s.fault) > SEVERITY.indexOf(w) ? s.fault : w), "ok");
  if (fault === "ok" && steps.length < c.accept.length) fault = "dropped";
  return { ...c, steps, fault };
}

export function report(name: string, results: Result[]): string {
  const row = (label: string, rs: Result[]) => {
    const n = (f: Fault) => rs.filter((r) => r.fault === f).length;
    const ok = n("ok");
    return `| ${label} | ${rs.length} | ${((100 * ok) / rs.length).toFixed(0)}% | ${n("wrong action")} | ${n("needless ask")} | ${n("wrong ask")} | ${n("missed") + n("dropped")} |`;
  };
  const cats = [...new Set(results.map((r) => r.category))];
  const ms = results.flatMap((r) => r.steps.map((s) => s.ms)).sort((a, b) => a - b);
  return [
    `## ${name}`,
    `| group | orders | correct | wrong action | needless ask | wrong ask | missed |`,
    `|---|---|---|---|---|---|---|`,
    row("**all**", results),
    row("seen phrasing", results.filter((r) => !r.heldout)),
    row("held-out phrasing", results.filter((r) => r.heldout)),
    ...cats.map((c) => row(c, results.filter((r) => r.category === c))),
    ``,
    `Decision time: median ${ms[ms.length >> 1].toFixed(2)} ms, 95th percentile ${ms[Math.floor(ms.length * 0.95)].toFixed(2)} ms.`,
  ].join("\n");
}

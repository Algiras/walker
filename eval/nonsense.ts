// npx tsx eval/nonsense.ts eval/cases-nonsense.txt rules|model
import "../tests/engine";
import { readFileSync } from "node:fs";
import { generateMap } from "../src/game/map";
import { Game } from "../src/game/sim";
import { decideOrder, Decider } from "../src/voice/decide";
import { RuleDecider } from "../src/voice/rules";

const [file, which] = process.argv.slice(2);
let decider: Decider = new RuleDecider();
if (which === "model") {
  const { loadModel } = await import("../src/voice/command-model/infer");
  const { ModelDecider } = await import("../src/voice/command-model/decider");
  const here = (f: string) => new Uint8Array(readFileSync(new URL(`../src/voice/command-model/${f}`, import.meta.url)));
  decider = new ModelDecider(await loadModel(here("model.bin"), here("commands.wasm")));
}
function state() {
  const g = new Game(generateMap(21));
  for (const [pad, level] of [["Alpha", 1], ["Charlie", 2], ["Echo", 1]] as const) g.addTower(pad, level);
  g.command({ kind: "nextwave" });
  for (let i = 0; i < 240; i++) g.step(1 / 30);
  g.gold = 200;
  g.command({ kind: "hold" });
  g.last = { kind: "build", pad: "Echo" };
  return g;
}
const tally: Record<string, string[]> = { acted: [], asked: [], "refused by the game": [], "not understood": [] };
const lines = readFileSync(file, "utf8").split("\n").filter((l) => l && !l.startsWith("#"));
for (const line of lines) {
  const text = line.split("~")[3];
  const g = state();
  const d = await decideOrder(decider, text, g);
  const no = d.command && g.refusal(d.command);
  const what = d.command ? JSON.stringify(d.command) : "";
  const key = d.command && !no ? (d.status === "act" ? "acted" : "asked") : d.command ? "refused by the game" : "not understood";
  tally[key].push(`"${text}" ${what}`);
}
console.log(`${which}: ${lines.length} sentences`, Object.fromEntries(Object.entries(tally).map(([k, v]) => [k, v.length])));
for (const k of ["acted", "asked"]) for (const v of tally[k]) console.log(`  ${k}: ${v}`);

// npx tsx eval/run.ts rules|model cases|cases-spoken|cases-new
import { readFileSync } from "node:fs";
import type { Decider } from "../src/voice/decide";
import { RuleDecider } from "../src/voice/rules";
import { parseCases, report, Result, runCase } from "./harness";

const [which, set] = process.argv.slice(2);
let decider: Decider = new RuleDecider();
let mend = (t: string) => t;
if (which === "model") {
  const { loadModel } = await import("../src/voice/command-model/infer");
  const { ModelDecider } = await import("../src/voice/command-model/decider");
  mend = (await import("../src/voice/command-model/text")).repair;
  const here = (f: string) => new Uint8Array(readFileSync(new URL(`../src/voice/command-model/${f}`, import.meta.url)));
  decider = new ModelDecider(await loadModel(here("model.bin"), here("commands.wasm")));
}
const results: Result[] = [];
for (const c of parseCases(readFileSync(new URL(`${set}.txt`, import.meta.url), "utf8"))) results.push(await runCase(decider, { ...c, text: mend(c.text) }));
console.log(report(`${which}: ${set}`, results));

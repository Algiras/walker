/** Do the browser code and Blood give the same probabilities as Python? */
import { readFileSync } from "node:fs";
import { loadModel } from "../src/voice/command-model/infer";

const here = (f: string) => readFileSync(new URL(f, import.meta.url));
const model = await loadModel(new Uint8Array(here("../src/voice/command-model/model.bin")), new Uint8Array(here("../src/voice/command-model/commands.wasm")));
const ref = JSON.parse(here("data/reference.json").toString()) as { texts: string[]; probs: number[][] };
let worst = 0, other = 0;
const best = (p: number[]) => p.indexOf(Math.max(...p));
const t0 = performance.now();
const got = ref.texts.map((t) => model.probs(t));
const ms = (performance.now() - t0) / ref.texts.length;
got.forEach((p, i) => {
  p.forEach((v, k) => (worst = Math.max(worst, Math.abs(v - ref.probs[i][k]))));
  if (best(p) !== best(ref.probs[i])) other++;
});
console.log(`${ref.texts.length} sentences: largest difference from Python ${worst.toExponential(1)}, different top label ${other}, ${ms.toFixed(3)} ms each`);
if (other || worst > 1e-3) process.exit(1);

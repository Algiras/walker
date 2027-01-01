# The order model

A small classifier that turns a typed or spoken-then-transcribed order into a game command. It runs on the CPU
in any browser (no WebGPU, no threads, no server) and replaces Tev1 (about 770 MB) as the default decider.

## How it works

1. `repair()` drops a self-correction ("go left, no wait, right" becomes "go right").
2. `read()` takes out the details by rule: pads, enemy numbers, rank, direction, tower kind, perk choice. What is
   left is the sentence with placeholders.
3. The model (hashed words and character trigrams to fivegrams, int8 weights, Blood compiled to WebAssembly) picks
   one of 26 intents, one of which is `none`.
4. `understand()` joins the two and drops anything the game says is illegal. Confidence is temperature-scaled, so
   the game's own thresholds apply: act from 70%, ask from 25%, otherwise "not understood".

## Calling it from the game

`src/voice/command-model/decider.ts` is the `ModelDecider` for `decideOrder`. `src/main.ts` loads it at start with
relative URLs and applies `repair()` before orders are split. The keyword parser covers until the two files arrive, or
if they fail to load.

The bare interface is `loadModel(modelBytes, wasmBytes)` then `understand(model, text, world, legal)`, which returns
`{ command, confidence, ranked, note, label }`.

The keyword parser acts only on sentences made entirely of words an
order is made of (`src/voice/vocabulary.ts`).

## Results

Orders are in `eval/cases*.txt`, one per line: state, category, held-out flag, text, accepted outcomes. "Held-out"
means a phrasing pattern the training templates do not use.

### Before and after, on the first game (TypeScript), same harness

| decider | typed correct / wrong actions (368) | spoken correct / wrong actions (103) |
|---|---|---|
| keyword parser, as found | 68% / 52 | 60% / 34 |
| keyword parser, bugs fixed | 70% / 48 | 60% / 34 |
| Tev1, as found | 70% / 33 | 45% / 28 |
| Tev1, bugs fixed | 71% / 24 | 44% / 28 |
| order model | 83% / 5 | 94% / 0 |

Of 60 nonsense sentences, on the same game: keyword parser acted on 36; Tev1 acted on 35 and asked about 25;
the order model acted on 3 and asked about 5. All 30 unclear spoken orders were handled correctly by the order
model, against 8 for Tev1 and 25 for the keyword parser.

### In the rewritten game (`walker`), through `decideOrder`

| decider | typed (368) | spoken (103) | new commands (36) | nonsense that caused an action or a question (60) |
|---|---|---|---|---|
| keyword parser, as it is | 67% / 51 wrong | 65% / 29 | 67% / 5 | 35 acted, 0 asked |
| keyword parser, patched | 64% / 11 | 66% / 6 | 61% / 1 | 0 |
| order model | 82% / 6 | 94% / 0 | 81% / 0 | 3 acted, 5 asked |

The patched parser buys its safety with misses (121 of 368 typed orders ignored, against 69 before).

### Seen against held-out (order model, first harness)

| set | seen | held-out |
|---|---|---|
| typed | 99% | 55% |
| spoken | 97% | 90% |
| new commands | 100% | 57% |

The seen figures are close to meaningless as a measure of skill: the same author wrote the orders and the training
templates. Judge the model by the held-out column. Its failures there are mostly safe ones: an unknown synonym
("liquidate", "scoot", "flog") gives "not understood".

On the first scored run, before any change prompted by the results, the model had 83% typed (held-out 57%) with 4
wrong actions, 92% spoken with 2, and 81% on new commands with 1.

### Does the confidence mean what it says?

All evaluation orders, order model, first step of each:

| band | seen: count, right | held-out: count, right |
|---|---|---|
| act (70% and over) | 278, 100% | 74, 91% |
| ask (25 to 70%) | 4, 75% | 24, 38% |
| refuse (under 25%) | 39, 92% | 88, 48% |

On unfamiliar phrasing, "act" is about as reliable as it claims (91% against a mean confidence of 95%), "ask" is a
little generous (38% against 46%), and about half of what is refused should have been understood.

### Size and speed

- `model.bin` 794 KB (about 560 KB gzipped) and `commands.wasm` 9.5 KB. Both are served with the game.
- Served as static files under a sub-path without COOP/COEP headers (`crossOriginIsolated` false), in the desktop
  app's Chromium on an Apple-silicon Mac: 745 sentences matched Python (largest difference 7e-7, same top intent
  every time); median 0.02 ms and 95th percentile 0.04 ms per order; compile and parse 1 ms. Fetch times were from
  localhost, so they say nothing about a real connection.
- Tev1 for comparison: about 770 MB download, needs WebGPU; 325 ms median per model call in the same browser and
  765 ms in Node on CPU. On a sample of 62 typed orders the browser gave the same outcome as Node on 60.

## Training

    PYTHON=<python with numpy> sh train/run.sh

About 3 minutes on a laptop CPU, fixed seed. `train/generate.ts` writes 180,000 examples from templates, excluding
every evaluation and development sentence. `train/dev.txt` is used to calibrate. `train/words.txt` is a 3,000-word
list taken from the vocabulary of potion-base-8M (MIT), used to make sentences that are not orders.

## Measuring

    npx tsx eval/run.ts rules|tev1|model [cases|cases-spoken|cases-new|cases-nonsense]

## Limits

- One person (the model's author) wrote the evaluation orders and the templates. Nobody else's phrasing has been
  tried, and no real speech recogniser output.
- After seeing first results, these changed: pronoun templates ("upgrade it", "build there") in training, a guard
  so "you" alone is not an order, how "choose" behaves when no perk is offered, and a few accepted answers in the
  evaluation files (waiting orders, "upgrade it again" on a maxed tower, the state used for perk choices).
- English only.
- Not measured: a slow phone, a browser other than Chromium, or the deployed GitHub Pages site.

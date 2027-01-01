# Walker

Command a hero in a tower-defense game with words. You write or say what you want; the game decides which order you meant; the hero carries it out and looks after itself in between. There is no other control: no movement keys, no clicking on the map.

**Play:** https://algiras.github.io/walker/

- **Levels:** five short ones, each adding one idea, then free play (15 waves on a new map). Progress and best scores stay in your browser.
- **Text** is enough to finish every level. **Voice** is an extra, through the browser's own speech recognition where it has one.
- **Decisions:** a small model trained for this game (`src/voice/command-model/`, about 560 KB gzipped, run by Blood on WebAssembly). Keyword rules cover until it has loaded, or if it fails. It is good at orders like the ones it was trained on and weaker at new wording: see `docs/command-model.md` for the measured accuracy. Optionally Together's [Tev1 0.8B](https://huggingface.co/togethercomputer/Tev1-0.8B-experimental) (about 770 MB, WebGPU), offered under **Smarter decisions** and downloaded only if you ask. It never writes text: the game lists the legal actions and the model picks one.
- **Game core:** written in [Blood](https://github.com/anomalyco/blood) and run as a 99 KB WebAssembly module ([how](#how-blood-is-used)).

The site is plain static files (GitHub Pages works): no server, keys, threads or special headers.

| Level | New idea | Orders that win it (say `choose the first` when an upgrade is offered) |
|---|---|---|
| 1. First watch | building | "build a tower at Alpha", "build a tower at Charlie when you can", "upgrade tower 1 when you can", "build at Echo when you can" |
| 2. The right tool | tower kinds | "frost tower at Foxtrot", "build a cannon at Alpha", "build at Charlie when you can", "upgrade Alpha when you can", "build a cannon at Bravo when you can" |
| 3. Stand your ground | your hero and its abilities | "build a tower at Delta", "go to Delta", "upgrade Delta when you can", "build a cannon at Foxtrot when you can", "blast when 4 enemies are close", "rally when 4 enemies are close", then keep upgrading and building at Bravo and Charlie |
| 4. Orders that wait | planning ahead, a boss | "build a cannon at Foxtrot", "build at Charlie when you can", "upgrade Foxtrot when you can", "go to Delta", "blast when 4 enemies are close", "rally when the boss appears", then upgrade and add a frost tower at Delta |
| 5. The siege | all of it | "build at Foxtrot when you can", "build at Echo when you can", "upgrade Foxtrot when you can", "upgrade Echo when you can" (repeat each upgrade once), "build at Delta when you can", later Charlie and Bravo |

These are not the only ways. `tests/levels.test.ts` has the exact sequences and timings and proves each level can be won with typed orders alone, and is lost with none.

## Controls

Type an order and press Enter, or press **Talk** (or hold **Space**) and say one. `P` pauses; the pause and ×2 buttons work too. Menus are ordinary buttons. `?level=2` opens a level, `?seed=123` plays free on a fixed map, `?start=1` skips the level menu.

| You want | Say something with | Example |
|---|---|---|
| A specific tower | `build` / `upgrade` + a pad name or number | "build a tower at Bravo", "upgrade tower 3" |
| A tower by goal | `defend` / `protect` + `base`, `spawn`, `left` / `right` / `top` / `bottom`, or `where the enemies are` | "defend the base", "build near the spawn to stop them early" |
| The game to choose | `more defense`, `stronger`, `reinforce` with no place | "we need more defense" |
| Sell or remove a tower | `sell` / `remove` / `delete` / `scrap` / `demolish` / `destroy` + a pad or number | "sell tower 3", "delete tower 2" |
| Move the hero | `go to` / `retreat` + a pad, `base` or `spawn`; `go left` / `right` / `up` / `down` | "go to Charlie", "go left" |
| Patrol | `patrol` | "patrol the path" |
| Focus fire | `attack` + `nearest` / `strongest` / `weakest` / `first` / `last`, an enemy number, or its place in line | "attack the strongest one", "attack enemy 3", "attack the last one", "attack the second one" |
| Stop | `stop` / `hold` | "stop, hold position" |
| Fix a mistake | `undo` / `revert` / `take that back` | "undo that" |
| Again | `again` / `repeat` | "do that again" |
| A kind of tower | `arrow`, `cannon`, `frost` | "build a cannon at Alpha" |
| Area blast, rally | `blast`, `rally` | "blast", "rally the towers" |
| An upgrade on offer | `choose` + first, second, third or its name | "choose the first" |
| What is coming | `what's next` | "what's coming next?" |
| An order that waits | `when you can`, `when 3 enemies are close`, `when the boss appears`, `when the field is clear` | "blast when 4 enemies are close" |
| The game | `pause`, `resume`, `speed up`, `next wave` | "pause the game", "call the next wave" |

**Several commands in one sentence.** "Go to Charlie and then build a tower there" is split at *and*, *then*, commas and sentence ends. The first command runs; the next one is only worked out after the first has finished (a walk ends on arrival, an endless order such as an attack mode or a patrol yields after three seconds), so it sees the game as it is by then. If a command is not understood or needs confirming, the rest of the queue is dropped. A piece without a verb ("build at Alpha and Bravo") stays with the command before it. Any new command clears the queue.

Enemies carry a number (1, 2, 3 in spawn order within a wave) on the map; "First" is the enemy furthest along the path, "last" the one at the back, "second" the second from the front.

**Undo** takes back the most recent change, one step at a time: an order the hero is still carrying out is cancelled, and a finished build, upgrade or sale is reverted (a build or upgrade is fully refunded; a sold tower comes back if you can cover the refund again). **Stop** only cancels what the hero is doing.

### Pads, towers and gold

- Every pad has a number (1, 2, 3, left to right) and a name (Alpha, Bravo, Charlie, in the same order), visible before anything is built. A tower takes its pad's number, so "tower 3", "pad 3" and "Charlie" are the same spot. "Two", "to" and "too" at the end of a phrase are heard as 2.
- Arrow towers cost 50 and upgrade for 40 then 70; cannons 70, 55, 90 (hit a crowd); frost 60, 45, 75 (slows). Maximum level 3. Selling refunds 60% of everything spent on that tower. Enemies drop gold when they die. "You choose" never sells.
- If you cannot afford something, the tower is at maximum level, or there is nothing to sell, the hero shakes and says why. It does not walk off first.
- Each decision shows a short verdict (good, fine, poor) and why, for example selling your only tower while enemies are on the field. It is advice only.

### When the hero is not sure

The confidence is how decisively the best action beats the runner-up, so several near-identical towers sharing the leftover probability do not drag it down.

| Confidence | What happens |
|---|---|
| 70% or more | the hero acts |
| 25% to 70% | the hero shakes and asks "did you mean …? say yes"; "yes" confirms, "no" cancels, it expires after 10 s |
| under 25% | "I did not catch that" |

Also guarded: "build at Charlie" when Charlie already has a tower is refused with a hint, never turned into an upgrade (and the reverse). One action per sentence.

The full list of actions, their parameters and when each is legal is in [docs/commands.md](docs/commands.md).

## Voice

Voice uses the browser's `SpeechRecognition`, on the device where the browser offers that. Where it does not, the page says first that the browser may send your audio to its maker, and asks. The microphone starts only when you press Talk or Space, and the button shows when it is listening. Where the browser has no speech recognition, the voice controls are hidden.

## The hero answers aloud

Like a unit acknowledging an order in Command & Conquer, the hero says what it is about to do in a deep male voice: "Building at Charlie.", "Upgrading tower three.", "Engaging target four.", "Insufficient funds.", "Say again?", and game events such as "Wave two incoming." and "Base under attack." Lines never overlap: replies to your orders are queued and play one after another. The queue is short (three), so speech cannot fall far behind the game, and the oldest waiting line is dropped when it is full. Game events are only said when nothing else is playing or waiting.

The voice is **pre-recorded**, not synthesised in the page: everything the hero can say is a short fixed line (`allLines()` in `src/voice/callouts.ts`: command acknowledgements, refusals, pad names, tower and target numbers, wave numbers). `npm run gen:voice` records each line once with Kokoro (`am_onyx`, the deepest of its male voices), then ffmpeg trims the silence, lowers the pitch about 8%, speeds the line up 12% without changing the pitch, adds low-end weight, compresses lightly and encodes 64 kbps mono MP3 (`--reencode` redoes just this step after changing the filter). The manifest carries a version so browsers pick up new recordings. The files are about 3 MB in `public/voice/`, loaded in the background and played through the Web Audio API. It needs no model and no WebGPU. Lines added since the last recording (abilities, waiting orders, perks) appear as text only; a unit test checks that everything the hero can say aloud has a recording. **Sound** turns it off.

## How a command flows

```
typed text, or browser speech recognition → text → legal actions now → order model, keyword rules or Tev1 → Command → Blood game
```

`decideOrder(decider, text, game)` in `src/voice/decide.ts` is the one decision step: text and state in, ranked legal actions with confidence out. A different model plugs in there.

| Path | What |
|---|---|
| `blood/` | the game: map, rules, levels, simulation, waiting orders, particles, sounds, terrain, balance tests |
| `src/game/` | the bridge to the module (`engine.ts`, `sim.ts`), canvas renderer, level texts, saved progress |
| `src/voice/decide.ts`, `when.ts`, `context.ts`, `verbs.ts`, `rules.ts`, `guard.ts`, `fuzzy.ts` | legal-action list, waiting orders, keyword gate and rules |
| `src/voice/command-model/` | the order model, its weights and its WebAssembly |
| `src/voice/tev1.ts`, `llm.ts` | optional Tev1 runner |
| `src/voice/speech.ts`, `callouts.ts`, `hero-voice.ts` | speech recognition, what the hero says, recorded lines |

## How Blood is used

Blood v0.0.28. Everything that decides what happens in the game is in `blood/`; TypeScript draws, listens and shows text.

| Feature | Where | What it gives |
|---|---|---|
| `std.hot` boxes (`try_box_new`, `take`, `put`) | `exports.blood` | the whole game stays in Wasm memory between calls, behind one handle |
| `@export` and slices as (pointer, length) | `exports.blood` | the JavaScript boundary, no generated glue |
| Services, layers, `provide` | tests | the three players of the balance run are swappable layers |
| `std.tasks.par_map` | `tests.blood` | 300 whole games checked in about a second |
| Property tests over a `std.Tape` | `tests.blood` | random order strings never break the rules |
| `std.test.expect` snapshot | `tests.blood` | the balance numbers are pinned; `blood test --update` rewrites them |
| Typed failures (`fails`, `fail`, `try`/`catch`) | `sim.blood` | each refused order carries its reason to the UI |
| Enums with payloads, exhaustive `match` | `sim.blood`, `standing.blood` | a new order cannot be forgotten in one place |
| Refined type, `requires`/`ensures` | `rules.blood`, `sim.blood` | invalid tower levels and waves are caught where they arise |
| `@derive(Copy, Eq)`, `@overflow(wrap)` | throughout, `rng.blood` | value types; the same seeded generator as before |
| SIMD `std.simd.f32x4` | `sparks.blood`, `terrain.blood` | 512 particles and the terrain picture |

Synthesised sound effects are also Blood (`sound.blood`) filling an `[f32]` buffer.

Tried and not used: `std.hot.try_with_box_mut` (refused a closure that changes the caller's locals or fails), SIMD over a `Vec` view (refused, so fixed arrays), an explicit `impl std.Storable`. Blood's audio, verify, motion and noise packages were not available offline.

### Rebuilding the module

`src/game/walker.wasm` is committed, so the web build needs no Blood. After changing `blood/`, run `./build.sh` (needs Blood, a wasm32 clang in `BLOOD_CC` and `wasm-ld` in `BLOOD_WASM_LD`).

## Tests

```bash
npm install
npm test            # map, simulation, levels, balance of each level, keyword rules and gate, UI
npm run gen:audio   # records spoken test fixtures with Kokoro (cached; only missing clips are synthesised)
npm run gen:voice   # records the hero's lines to public/voice/ (needs ffmpeg; cached, --force to redo)
npm run test:e2e    # spoken fixtures → Whisper (test harness only) → Tev1 → expected command in a given game state
npm run bench:llm   # decision accuracy on the ground-truth text
```

The end-to-end cases live in `tests/e2e/scenarios.ts`: named game states (seed, towers, gold, wave progress, hero position) and a phrase with the expected outcome. The audio fixtures in `tests/fixtures/audio/` are committed. The first e2e run downloads about 1.3 GB into the gitignored `.cache/`. `blood test --release` in `blood/` runs the balance check: over 100 free-play seeds a sensible player wins 61%, a careless one 0% and doing nothing 0%.

## Deploy

```bash
npm run deploy      # runs the tests, builds, and publishes dist/ to the gh-pages branch
```

GitHub Pages serves the `gh-pages` branch. Pages cannot send COOP/COEP headers, so all WebAssembly here is single-threaded. Every URL is relative, so the site works under a sub-path.

## Design

The UI follows Wix Design System conventions: Wix Madefor type (self-hosted, no font requests to third parties), the WDS blue and neutral palette behind named tokens, 6px spacing steps, 8px cards, pill buttons, and light and dark themes. The optional model download shows its progress, and the command panel shows skeleton lines while a command is being worked out (only if it takes noticeably long). Skeletons stay still for people who prefer reduced motion.

## Models, privacy and data

| What | Model | License | Downloaded from |
|---|---|---|---|
| Decisions, optional | [Tev1 0.8B](https://huggingface.co/goldenfox/tev1-0.8b-decision-onnx), by Together AI on Qwen3.5-0.8B, ONNX export by goldenfox | Qwen3.5 is Apache-2.0; the fine-tune's license is not final | `huggingface.co` (about 770 MB) |
| Hero voice | Kokoro-82M, voice `am_onyx` | Apache-2.0 | ships with the site as recordings |

Your orders and your game are not sent anywhere; there is no backend, analytics or account. Speech recognition belongs to your browser and may send audio to its maker (see [Voice](#voice)). If you ask for the model, the browser fetches it from `huggingface.co`, and its runtime may fetch files from `cdn.jsdelivr.net`. The models are third-party and can misjudge an order, and none of their authors endorse Walker. The "unit acknowledging an order" style is only inspired by classic strategy games.

## Credits and licenses

Code: MIT.

- Tev1 0.8B: check [the model card](https://huggingface.co/togethercomputer/Tev1-0.8B-experimental) before redistributing.
- Kokoro-82M (Apache-2.0) recorded the test fixtures and the hero's voice lines at build time.

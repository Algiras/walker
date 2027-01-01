import { loadEngine } from "./game/engine";
import { generateMap } from "./game/map";
import wasmUrl from "./game/walker.wasm?url";
import { Game, groupText, Order, rules } from "./game/sim";
import { render, sizeCanvas } from "./game/render";
import { LEVEL_TEXT } from "./game/levels";
import { finish, loadProgress } from "./game/progress";
import { Command, describeCommand } from "./game/commands";
import { Decider, decideOrder, Ranked } from "./voice/decide";
import { RuleDecider } from "./voice/rules";
import { loadModelDecider } from "./voice/command-model/load";
import { repair } from "./voice/command-model/text";
import { examplesFor } from "./voice/examples";
import { splitCommands } from "./voice/verbs";
import { HeroVoice } from "./voice/hero-voice";
import { calloutFor, CONFIRM, eventLine, refusalCallout, warmLines } from "./voice/callouts";
import { Listener, onDevice, recognitionClass } from "./voice/speech";
import { $, announce, setText } from "./ui/dom";
import { boardSize } from "./ui/layout";
import { trapFocus } from "./ui/modal";
import { Setup } from "./ui/setup";
import { Sfx } from "./ui/sfx";
import { within } from "./ui/time";

await loadEngine(wasmUrl);

const params = new URLSearchParams(location.search);
const GIVE_UP_MS = 30_000;

const canvas = $<HTMLCanvasElement>("game");
const ctx = canvas.getContext("2d")!;
let game: Game;
/** 1 to 5, or 0 for free play. */
let level = 1;
let ended = false;
let progress = loadProgress();
let decider: Decider = new RuleDecider();
// The small order model ships with the game; the keyword parser covers until it has arrived.
void loadModelDecider().then(
  (d) => {
    if (!(decider instanceof RuleDecider)) return;
    decider = d;
    $("decider").textContent = `Decided by: ${d.name}`;
  },
  (e) => log(`The order model did not load (${e.message}). Keywords only.`),
);
let listener: Listener | null = null;
const hero = new HeroVoice();
const sfx = new Sfx();
hero.holdWhile = () => listener?.listening === true;
const sayLine = (line: string | null) => { if (line) hero.say(line, 2); };

/** Starts a level, or free play on a map of its own when `n` is 0. */
function newGame(n: number, seed = Math.floor(Math.random() * 1e6)) {
  level = n;
  ended = false;
  game = n ? Game.level(n) : new Game(generateMap(seed));
  const say = game.say.bind(game);
  game.say = (message) => { say(message); log(message); };
  game.announce = (e) => hero.say(eventLine(e), 1);
  game.onSound = (id) => sfx.play(id);
  setText($("seed"), n ? `Level ${n}: ${LEVEL_TEXT[n - 1].title}` : `Free play · seed ${seed}`);
  $("brief").textContent = n ? LEVEL_TEXT[n - 1].brief : "Fifteen waves. Hold the base to the end.";
  params.delete("seed");
  params.delete("level");
  params.set(n ? "level" : "seed", String(n || seed));
  history.replaceState(null, "", `?${params}`);
  logBox.replaceChildren();
  $("banner").hidden = true;
  $("empty").hidden = false;
  $("result").hidden = true;
  pending = null;
  clearQueue();
  hero.prefetch(warmLines(game));
  $("decider").textContent = `Decided by: ${decider.name}`;
  showExamples();
}

// --- levels -------------------------------------------------------------------------------------

const levelScreen = $("levels");
let untrapLevels: (() => void) | null = null;
const levelsOpen = () => !levelScreen.hidden;

function showLevels() {
  listener?.stop();
  $("level-list").replaceChildren(
    ...LEVEL_TEXT.map((text, i) => {
      const n = i + 1;
      const li = document.createElement("li");
      const b = document.createElement("button");
      const open = n <= progress.unlocked;
      b.disabled = !open;
      const best = progress.best[n];
      b.textContent = `${n}. ${text.title}${open ? (best ? ` · best ${best}` : "") : " · locked"}`;
      b.addEventListener("click", () => { hideLevels(); newGame(n); $("text").focus(); });
      li.append(b);
      return li;
    }),
  );
  levelScreen.hidden = false;
  untrapLevels ??= trapFocus(levelScreen, [...document.querySelectorAll<HTMLElement>("body > header, body > main")]);
  const buttons = [...$("level-list").querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
  buttons.at(-1)?.focus();
}

function hideLevels() {
  levelScreen.hidden = true;
  untrapLevels?.();
  untrapLevels = null;
}

/** Shows how the game ended and what can be done next. */
function end() {
  ended = true;
  const won = game.state === "won";
  progress = finish(progress, level, won, game.score);
  const last = level === LEVEL_TEXT.length;
  $("banner-title").textContent = !won ? "The base has fallen" : last ? "The siege is broken" : level ? `Level ${level} complete` : "Victory";
  $("banner-text").textContent = `Score ${game.score}. Best ${progress.best[level]}.${!won ? ` You reached wave ${game.wave} of ${game.waves}.` : last ? " You have finished all five levels. Free play is waiting." : ""}`;
  $("next").hidden = !won || !level;
  $("next").textContent = last ? "Free play" : "Next level";
  $("retry").textContent = won ? "Play again" : "Try again";
  $("banner").hidden = false;
  clearQueue();
  (won && level ? $("next") : $("retry")).focus();
}

$("next").addEventListener("click", () => { newGame(level < LEVEL_TEXT.length ? level + 1 : 0); $("text").focus(); });
$("retry").addEventListener("click", () => { newGame(level, level ? undefined : Number(params.get("seed"))); $("text").focus(); });
$("toLevels").addEventListener("click", showLevels);
$("levelsOpen").addEventListener("click", showLevels);
$("free").addEventListener("click", () => { hideLevels(); newGame(0); $("text").focus(); });

function showExamples() {
  const items = [...(level ? LEVEL_TEXT[level - 1].try : []), ...examplesFor(game).map((ex) => ex.text)];
  $("examples").replaceChildren(
    ...items.map((text) => {
      const li = document.createElement("li");
      li.innerHTML = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
      return li;
    }),
  );
}

const logBox = $("log");

function log(message: string) {
  const d = document.createElement("div");
  d.textContent = message;
  logBox.prepend(d);
  while (logBox.childElementCount > 100) logBox.lastElementChild!.remove();
}

function setTiming(rows: [string, string][]) {
  $("timing").querySelector("tbody")!.innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("");
}

// --- skeleton while the command is being worked out ---------------------------------------------

let thinkingTimer: number | undefined;

/** Shows skeleton lines in place of the result, but only if the work takes long enough to notice. */
function thinking(on: boolean) {
  clearTimeout(thinkingTimer);
  if (!on) {
    $("thinking").hidden = true;
    return;
  }
  thinkingTimer = window.setTimeout(() => {
    $("empty").hidden = true;
    $("result").hidden = true;
    $("thinking").hidden = false;
    announce("Working out the command.");
  }, 140);
}

function showResult() {
  $("empty").hidden = true;
  $("thinking").hidden = true;
  $("result").hidden = false;
}

/** Shows what the hero decided and reads the result out to screen readers; the trace is for the screen only. */
function setDecision(message: string, trace?: string) {
  $("decision").textContent = trace ? `${message}  ·  ${trace}` : message;
  const heard = $("heard").textContent;
  const advice = $("advice").textContent;
  announce([heard ? `Heard ${heard}.` : "", message, advice].filter(Boolean).join(" "));
}

function fail(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  log(`Error: ${message}`);
  showResult();
  $("heard").textContent = "";
  $("advice").textContent = "";
  setDecision(`Something went wrong: ${message}`);
}

// --- running commands ---------------------------------------------------------------------------

const YES = /^\s*(yes|yeah|yep|yup|confirm|do it|sure|ok|okay|correct|right)\b/i;
const NO = /^\s*(no|nope|cancel|never mind|nevermind|stop that|wrong)\b/i;
let pending: { command: Command; until: number } | null = null;

function advise(c: Command) {
  const a = game.assess(c);
  const el = $("advice");
  el.textContent = a ? `${{ good: "Good move", ok: "Fine", poor: "Poor move" }[a.verdict]}: ${a.note}` : "";
  el.dataset.verdict = a?.verdict ?? "";
}

function run(c: Command) {
  advise(c);
  const line = calloutFor(c, game);
  const out = game.command(c);
  log(out.message);
  sayLine(out.ok ? line : refusalCallout(out.message));
  return out;
}

/** The other actions the decider weighed, so the player can see how their words were read. */
function showRanked(ranked: Ranked[]) {
  $("ranked").textContent = ranked.length > 1 ? `Considered: ${ranked.slice(0, 3).map((r) => `${describeCommand(r.command)} ${Math.round(r.confidence * 100)}%`).join(" · ")}` : "";
}

// --- several commands in one sentence: do one, then work out the next with the game as it now stands ----

let queue: string[] = [];
let issuedAt = 0;
let working = false;

const showQueue = () => {
  $("queued").textContent = queue.length ? `Next: “${queue[0]}”${queue.length > 1 ? ` and ${queue.length - 1} more` : ""}` : "";
};

function clearQueue() {
  queue = [];
  showQueue();
}

/** An order that never finishes by itself, so the next command should not wait for it. */
const endless = (o: Order) => o.type === "patrol" || (o.type === "attack" && o.mode !== "number" && o.mode !== "rank");

function readyForNext() {
  const o = game.hero.order;
  return o.type === "idle" || (endless(o) && performance.now() - issuedAt > 3000);
}

async function advanceQueue() {
  if (working || !queue.length || !readyForNext()) return;
  const clause = queue.shift()!;
  showQueue();
  working = true;
  try {
    const acted = await interpret(clause, performance.now());
    if (!acted && queue.length) {
      log(`Stopped: not doing “${queue.join(" … ")}”.`);
      clearQueue();
    }
  } catch (e) {
    clearQueue();
    fail(e);
  } finally {
    working = false;
  }
}

/** Decides one clause against the current game and acts on it. Returns whether a command was carried out. */
async function interpret(text: string, t0: number): Promise<boolean> {
  thinking(true);
  try {
    const d = await within(GIVE_UP_MS, decideOrder(decider, text, game), "Deciding");
    thinking(false);
    showResult();
    $("heard").textContent = `“${text}”`;
    $("advice").textContent = "";
    showRanked(d.ranked);
    const pct = `${Math.round(d.confidence * 100)}%`;
    let acted = false;
    if (d.status === "act" && d.command) {
      const out = run(d.command);
      acted = out.ok;
      if (acted) issuedAt = performance.now();
      // A waiting order's reply already repeats it.
      const said = d.command.kind === "when" ? out.message : `Understood: ${describeCommand(d.command)}. ${out.message}`;
      setDecision(acted ? said : out.message, acted ? d.trace : undefined);
    } else if (d.status === "confirm" && d.command && game.refusal(d.command)) {
      // No point asking "did you mean…?" about something the game would refuse anyway.
      const no = game.refusal(d.command)!;
      game.hero.shake = 0.6;
      setDecision(no);
      log(no);
      sayLine(refusalCallout(no));
    } else if (d.status === "confirm" && d.command) {
      pending = { command: d.command, until: Date.now() + 10_000 };
      game.hero.shake = 0.35;
      advise(d.command);
      setDecision(`${d.note} Did you mean “${describeCommand(d.command)}”? Say yes to confirm.`);
      log(`Not sure (${pct}): ${describeCommand(d.command)}?`);
      sayLine(CONFIRM);
    } else {
      game.hero.shake = 0.6;
      setDecision(`I did not do anything. ${d.note ?? "I did not understand that."}`, d.trace);
      log(d.note ?? "Not understood.");
      sayLine(refusalCallout(d.note ?? "I did not catch that."));
    }
    const rows: [string, string][] = [];
    rows.push([`Decision (${decider.name})`, `${d.ms.toFixed(0)} ms`]);
    rows.push(["Release to action", `${(performance.now() - t0).toFixed(0)} ms`]);
    setTiming(rows);
    return acted;
  } finally {
    thinking(false);
  }
}

async function handleText(text: string, t0: number) {
  if (!text.trim()) {
    showResult();
    $("heard").textContent = "(nothing heard)";
    $("decision").textContent = "";
    $("advice").textContent = "";
    announce("Nothing heard.");
    return;
  }

  if (pending && Date.now() < pending.until) {
    if (YES.test(text)) {
      const c = pending.command;
      pending = null;
      showResult();
      $("heard").textContent = `“${text}”`;
      const out = run(c);
      if (out.ok) issuedAt = performance.now();
      setDecision(out.ok ? `Confirmed: ${describeCommand(c)}` : out.message);
      return;
    }
    if (NO.test(text)) {
      pending = null;
      showResult();
      $("heard").textContent = `“${text}”`;
      $("advice").textContent = "";
      setDecision("Cancelled.");
      return;
    }
  }
  pending = null;
  clearQueue();

  const [first, ...rest] = splitCommands(repair(text));
  working = true;
  try {
    const acted = await interpret(first, t0);
    if (rest.length) {
      if (acted) {
        queue = rest;
        showQueue();
      } else {
        log(`Stopped: not doing “${rest.join(" … ")}”.`);
      }
    }
  } catch (e) {
    fail(e);
  } finally {
    working = false;
  }
}

// --- speaking an order --------------------------------------------------------------------------

const talkBtn = $<HTMLButtonElement>("talk");
const consent = $("consent");
const CONSENT = "walker.microphone";
const stored = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };

async function setUpVoice() {
  const Class = recognitionClass();
  if (!Class) return;
  const local = await onDevice(Class);
  listener = new Listener(Class, local, {
    heard: (text) => { setText($("status"), "Press Talk, or hold Space, and say one order."); void handleText(text, performance.now()); },
    partial: (text) => setText($("status"), `Hearing: ${text}`),
    listening: (on) => {
      talkBtn.setAttribute("aria-pressed", String(on));
      talkBtn.textContent = on ? "⏺ Listening…" : "🎙 Talk";
      if (on) setText($("status"), local ? "Listening on this device." : "Listening.");
    },
    problem: (message) => { setText($("status"), message); announce(message); },
  });
  talkBtn.dataset.local = String(local);
  $("voice").hidden = false;
}

/** The microphone starts only on a press, and not before the player knows where the sound may go. */
function talk(on: boolean) {
  if (!listener) return;
  if (!on) return listener.stop();
  if (talkBtn.dataset.local !== "true" && stored(CONSENT) !== "yes") {
    consent.hidden = false;
    $("consent-yes").focus();
    return;
  }
  listener.start();
}

talkBtn.addEventListener("click", () => talk(!listener?.listening));
$("consent-yes").addEventListener("click", () => {
  try { localStorage.setItem(CONSENT, "yes"); } catch { /* asked again next time */ }
  consent.hidden = true;
  talkBtn.focus();
  listener?.start();
});
$("consent-no").addEventListener("click", () => { consent.hidden = true; $("text").focus(); });
void setUpVoice();

const setup = new Setup({
  onModel: (d) => {
    decider = d;
    $("decider").textContent = `Decided by: ${d.name}`;
  },
  onClose: () => $("text").focus(),
});

// --- sound --------------------------------------------------------------------------------------

const soundBtn = $<HTMLButtonElement>("sound");
const showSound = () => {
  $("soundIcon").textContent = hero.enabled ? "🔊" : "🔇";
  soundBtn.setAttribute("aria-pressed", String(hero.enabled));
  sfx.enabled = hero.enabled;
};
soundBtn.addEventListener("click", () => {
  hero.setEnabled(!hero.enabled);
  showSound();
  if (hero.enabled) hero.unlock();
});
showSound();
const unlockAudio = () => {
  hero.unlock();
  sfx.unlock();
  hero.prefetch(warmLines(game));
};
// A touch only counts as a gesture when it ends, so pointerup rather than pointerdown.
addEventListener("pointerup", unlockAudio, { once: true });
addEventListener("keydown", unlockAudio, { once: true });

// --- the game's own controls: none of them moves the hero ----------------------------------------

/** Pause and speed are the only commands that come from a button. */
function press(c: Command & { kind: "pause" | "resume" | "speed" }) {
  log(game.command(c).message);
}
$("pause").addEventListener("click", () => press({ kind: game.paused ? "resume" : "pause" }));
$("speed").addEventListener("click", () => press({ kind: "speed", fast: game.speed === 1 }));

addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  const typing = target.tagName === "INPUT";
  if (e.key === "Escape") {
    if (setup.open) setup.close();
    else if (levelsOpen()) hideLevels();
    else if (typing) target.blur();
    return;
  }
  if (setup.open || levelsOpen() || typing) return;
  // Space talks, unless it is pressing a button. It is claimed even when it repeats.
  if (e.code === "Space" && listener && target.tagName !== "BUTTON" && target.tagName !== "SUMMARY") {
    e.preventDefault();
    if (!e.repeat) talk(true);
  } else if (e.key.toLowerCase() === "p" && !e.repeat && !e.metaKey && !e.ctrlKey) press({ kind: game.paused ? "resume" : "pause" });
});
addEventListener("keyup", (e) => {
  if (e.code === "Space" && (e.target as HTMLElement).tagName !== "BUTTON") listener?.stop();
});
addEventListener("blur", () => listener?.stop());
document.addEventListener("visibilitychange", () => { if (document.hidden) listener?.stop(); });

$<HTMLFormElement>("typed").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>("text");
  const text = input.value;
  if (!text.trim()) return;
  input.value = "";
  void handleText(text, performance.now());
});

// --- the loop -----------------------------------------------------------------------------------

const hudText = { wave: $("wave"), gold: $("gold"), hp: $("hp"), order: $("order"), flags: $("flags"), pauseIcon: $("pause-icon"), pauseLabel: $("pause-text"), situation: $("situation") };
const speedBtn = $("speed");
const banner = $("banner");
let waitingShown = "";

function hud() {
  setText(hudText.wave, `${game.wave}/${game.waves}`);
  setText(hudText.gold, String(game.gold));
  setText(hudText.hp, String(game.baseHp));
  setText(hudText.order, game.orderText());
  const ready = (name: string, wait: number) => (wait > 0 ? `${name} ${Math.ceil(wait)}s` : `${name} ready`);
  const coming = game.countdown !== null ? `next wave in ${Math.ceil(game.countdown)}s: ${game.waveGroups(game.wave + 1).map(groupText).join(", ")}` : "";
  setText(hudText.flags, [game.paused ? "paused" : "", game.speed === 2 ? "×2" : "", ready("blast", game.recharge.blast), ready("rally", game.recharge.rally), coming].filter(Boolean).join(" · "));
  setText(hudText.pauseIcon, game.paused ? "▶" : "⏸");
  setText(hudText.pauseLabel, game.paused ? "Resume" : "Pause");
  const fast = String(game.speed === 2);
  if (speedBtn.getAttribute("aria-pressed") !== fast) speedBtn.setAttribute("aria-pressed", fast);
  const waiting = game.standing.join("\n");
  if (waiting !== waitingShown) {
    waitingShown = waiting;
    $("standing").replaceChildren(...game.standing.map((text) => Object.assign(document.createElement("li"), { textContent: `Waiting: ${text}` })));
  }
  // What the picture shows, for those who cannot see it.
  const towers = game.towers.map((t) => `${t.kind} tower ${t.id} at ${t.pad}, level ${t.level}`).join("; ");
  setText(hudText.situation, `Pads: ${game.map.pads.map((p) => `${p.number} ${p.name}, ${p.where}`).join("; ")}. Towers: ${towers || "none"}.`);
  if (game.state !== "playing" && !ended) end();
}

const stage = document.querySelector<HTMLElement>(".stage")!;
const board = document.querySelector<HTMLElement>(".board")!;
const hudBar = document.querySelector<HTMLElement>(".hud")!;
const tip = $("tip");
const stacked = matchMedia("(max-width: 900px)");
const fit = () => {
  const { w, h } = boardSize({
    stageW: stage.clientWidth,
    stageH: stage.clientHeight,
    chrome: tip.offsetHeight + hudBar.offsetHeight + 24,
    aspect: game.map.w / game.map.h,
    stacked: stacked.matches,
  });
  for (const el of [canvas, board, banner]) {
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
  }
  sizeCanvas(canvas);
  render(ctx, game);
};
// Fitting inside the observer callback resizes what is being observed when the page is one column, which the browser reports as an error.
let refitting = false;
const resized = new ResizeObserver(() => {
  if (refitting) return;
  refitting = true;
  requestAnimationFrame(() => {
    refitting = false;
    fit();
  });
});
for (const el of [stage, hudBar, tip]) resized.observe(el);
const wide = matchMedia("(min-width: 901px)");
const syncExamples = () => ($<HTMLDetailsElement>("try").open = wide.matches);
wide.addEventListener("change", syncExamples);
syncExamples();

// ?seed= opens free play on that map, ?level= a level, ?start=1 skips the level screen.
const asked = Number(params.get("level"));
const seed = params.get("seed");
if (seed !== null && /^\d+$/.test(seed)) newGame(0, Number(seed));
else {
  newGame(Number.isInteger(asked) && asked >= 1 && asked <= rules().levels ? Math.min(asked, progress.unlocked) : Math.min(progress.unlocked, rules().levels));
  if (!params.has("start")) showLevels();
}
if (params.has("start")) levelScreen.hidden = true;
let last = performance.now();
let acc = 0;
function frame(now: number) {
  if (!setup.open && !levelsOpen()) acc += Math.min(0.25, (now - last) / 1000) * game.speed;
  last = now;
  while (acc >= 1 / 30) { game.step(1 / 30); acc -= 1 / 30; }
  render(ctx, game, game.paused ? 1 : acc * 30);
  hud();
  void advanceQueue();
  requestAnimationFrame(frame);
}
fit();
requestAnimationFrame(frame);

if (import.meta.env.DEV) {
  Object.assign(window, {
    walker: {
      get game() { return game; },
      get decider() { return decider; },
      get queue() { return queue; },
      say: (t: string) => handleText(t, performance.now()),
    },
  });
}

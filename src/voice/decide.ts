import { Command, describeCommand } from "../game/commands";
import { Game } from "../game/sim";
import { actionOptions, extraOptions } from "./context";
import { hintFrom, ruleParse, worldOf } from "./rules";
import { asUpgrade, condition, CONDITION_HELP, isConditional } from "./when";
import { ACT_CONFIDENCE, AGREEMENT_CONFIDENCE, Decision, settle } from "./settle";
import { abilityNamed, cleanTranscript, gateOptions, hasEvidence, intents, normalize, padsNamed, perkSlot, slotNumber, withTower } from "./verbs";

export type { Decision, Ranked, Status } from "./settle";

export interface Decider {
  readonly name: string;
  decide(text: string, game: Game): Promise<Decision>;
}

export interface PickRequest {
  utterance: string;
  context: string;
  options: { key: string; text: string }[];
}
/**
 * One typed or spoken order, from words to a ranked, confident command. A condition ("when they are close")
 * is read by keywords and what is left goes on: to the keyword parser first, as the moment it is meant for
 * has not come and the model is only offered what is possible now.
 */
export async function decideOrder(decider: Decider, text: string, game: Game): Promise<Decision> {
  const t0 = performance.now();
  if (!isConditional(text)) return decider.decide(text, game);
  const found = condition(cleanTranscript(text));
  const reject = (note: string): Decision => ({ command: null, confidence: 0, status: "reject", ranked: [], note, trace: "condition", ms: performance.now() - t0 });
  if (!found) return reject(CONDITION_HELP);
  if (!found.rest) return reject("What should I do then?");
  let then = asUpgrade(ruleParse(found.rest, worldOf(game)), found.rest);
  let confidence = 1;
  if (!then) {
    const d: Decision = await decider.decide(found.rest, game);
    if (!d.command) return reject(d.note ?? "I did not understand what to do then.");
    then = d.command;
    confidence = d.confidence;
  }
  const command: Command = { kind: "when", when: found.when, count: found.count, then: then! };
  const no = game.refusal(command);
  if (no) return reject(no);
  return { command, confidence, status: "act", ranked: [{ command, confidence }], trace: "waiting order", ms: performance.now() - t0 };
}

/** Probability of each option, in the order given. */
export type PickFn = (req: PickRequest) => Promise<number[]>;

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** What to tell the player when the words point at an action that cannot exist right now. */
function nothingTo(text: string, game: Game): string {
  const found = intents(text);
  if (found.includes("ability")) return game.refusal({ kind: abilityNamed(normalize(text)) }) ?? "That is not possible right now.";
  if (found.includes("choose")) return game.refusal({ kind: "choose", slot: perkSlot(text) ?? 0 }) ?? "Say which one: first, second or third.";
  if (found.includes("sell")) return "There is no tower there to sell.";
  const slot = slotNumber(text);
  if (slot !== null && !game.map.pads[slot - 1]) return `There is no pad ${slot}.`;
  const missing = padsNamed(text).find((name) => !game.padByName(name));
  if (missing) return `There is no pad ${missing}.`;
  if (found.includes("attack")) return "There are no enemies to attack.";
  if (found.includes("move")) return "The hero is already there.";
  return "That is not possible right now.";
}

/** Jev-style decider: one calibrated pick-one over every plausible action in the current game state. */
export class PickDecider implements Decider {
  readonly name: string;
  constructor(name: string, private pick: PickFn) { this.name = name; }

  async decide(heard: string, game: Game): Promise<Decision> {
    const text = cleanTranscript(heard);
    const t0 = performance.now();
    const reject = (note: string, trace: string): Decision => ({ command: null, confidence: 0, status: "reject", ranked: [], note, trace, ms: performance.now() - t0 });
    const evidence = hasEvidence(text);
    if (!evidence && text.split(/\s+/).filter(Boolean).length <= 2) return reject("I did not catch that. Say it again?", "nothing to act on in that");
    const opts = gateOptions([...extraOptions(text), ...actionOptions(game)], text);
    if (!opts.length) return reject(nothingTo(text, game), "no legal action matches");

    // One option left means the words settled it: the model has nothing to choose between.
    const probs = opts.length === 1 ? [1] : await this.pick({ utterance: text, context: game.summary(), options: opts });
    const index = probs.indexOf(Math.max(...probs));
    const chosen = opts[index];
    if (!chosen) return reject("I did not catch that. Say it again?", "the model gave no usable answer");
    // How decisively the winner beats the runner-up. Raw probability understates certainty when
    // several near-identical options (every build, every upgrade) share the remaining mass.
    const runnerUp = Math.max(0, ...probs.filter((_, i) => i !== index));
    const margin = probs[index] / (probs[index] + runnerUp);

    let command: Command | null = null;
    let what = `${pct(margin)} ${chosen.text}`;
    if (chosen.value === "auto") {
      command = game.bestCandidate(hintFrom(normalize(text)))?.command ?? null;
      what = `${pct(margin)} game chose ${command ? describeCommand(command) : "nothing"}`;
      if (!command) return reject("Every pad has a tower and every tower is at the maximum level.", what);
    } else if (chosen.value) {
      command = chosen.value;
      what = `${pct(margin)} ${describeCommand(command)}`;
    }

    if (command) command = withTower(command, text);
    const ranked = opts
      .flatMap((o, i) => (o.value && o.value !== "auto" ? [{ command: withTower(o.value, text), confidence: probs[i] }] : []))
      .sort((a, b) => b.confidence - a.confidence);
    const byRules = ruleParse(text, worldOf(game));
    const agree = !!command && !!byRules && JSON.stringify(byRules) === JSON.stringify(command);
    // Without a single keyword to anchor it, a guess may be offered for confirmation but never acted on.
    const confidence = agree ? Math.max(margin, AGREEMENT_CONFIDENCE) : evidence ? margin : Math.min(margin, ACT_CONFIDENCE - 0.01);
    return { ...settle(text, command, confidence, game), confidence, ranked, trace: agree ? `${what} · keywords agree` : what, ms: performance.now() - t0 };
  }
}

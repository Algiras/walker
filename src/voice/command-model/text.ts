/** What the model never has to learn: which pad, enemy, direction or perk was named. The model reads the sentence with those blanked out. */
import { lev } from "../fuzzy";

export const PADS = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel"];
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const SOUND_ALIKE: Record<string, number> = { won: 1, to: 2, too: 2, for: 4, fore: 4, ate: 8 };
const ORDINALS: Record<string, number> = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, "2nd": 2, "3rd": 3, "4th": 4, "5th": 5, "6th": 6, "7th": 7, "8th": 8 };
/** What speech recognition writes for a pad name. */
const HEARD_PADS: Record<string, string> = { alfa: "alpha", charley: "charlie", gulf: "golf", ekko: "echo", echoes: "echo" };
/** Game words within two letters of a pad name. */
const NOT_PADS = new Set(["delete", "home", "gold", "each", "help", "hold", "goal", "bravely", "detail", "pack", "perk"]);
const BEFORE_NUMBER = new Set(["tower", "towers", "pad", "slot", "number", "no", "enemy", "monster", "creep", "option", "perk", "target"]);

export const words = (text: string) => text.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);

export function padName(word: string): string | null {
  const w = HEARD_PADS[word] ?? word;
  if (PADS.includes(w)) return w;
  if (w.length < 4 || NOT_PADS.has(w)) return null;
  return PADS.find((p) => { const d = lev(w, p); return d <= 2 && d / Math.max(w.length, p.length) <= 0.3; }) ?? null;
}

const REPAIR = /\b(?:no wait|wait no|actually no|no actually|sorry no|no sorry|or rather|no scratch that|scratch that|i mean|no hang on|hang on no|actually|sorry|rather|no)\b/g;
const FRESH = /^(?:go|move|walk|build|put|sell|upgrade|attack|pause|resume|stop|stay|hold|never mind|patrol|keep|dont|do)\b/;

/**
 * "Build at alpha no delta" and "go left, no wait, right" keep the correction and the verb before it.
 * A correction that starts its own order ("retreat no stay where you are") replaces the sentence.
 */
export function repair(text: string): string {
  const s = words(text).join(" ");
  // Untouched sentences keep their commas, which the sentence splitter needs.
  if (!new RegExp(REPAIR.source).test(s)) return text;
  for (const m of [...s.matchAll(REPAIR)].reverse()) {
    const head = s.slice(0, m.index).trim().split(" ").filter(Boolean);
    const tail = s.slice(m.index + m[0].length).trim();
    if (!head.length || !tail) continue;
    // "No need to", "that is no good": an ordinary "no", not a change of mind.
    if (m[0] === "no" && /^(need|good|more|longer|one|way|idea)\b/.test(tail)) continue;
    if (/^(?:scratch that)$/.test(m[0]) && head.length < 2) continue;
    if (FRESH.test(tail)) return tail;
    const first = tail.split(" ")[0];
    const like = (w: string) => (padName(first) ? !!padName(w) : /^(left|right|up|down)$/.test(first) ? /^(left|right|up|down)$/.test(w) : /^(strongest|weakest|nearest|first|last)$/.test(first) ? /^(strongest|weakest|nearest|first|last)$/.test(w) : first in NUMBERS || first === "tower" ? w === "tower" || w === "enemy" : false);
    let at = -1;
    for (let i = head.length - 1; i >= 0; i--) if (like(head[i])) { at = i; break; }
    if (at >= 0) return [...head.slice(0, at), tail].join(" ");
    return m[0] === "actually" || m[0] === "rather" || m[0] === "no" ? text : tail;
  }
  return text;
}

export interface Slots {
  /** Pads named or numbered, as 1 to 8, in the order said. */
  pads: number[];
  /** A bare or enemy number, for "attack number five". */
  number: number | null;
  rank: number | null;
  dir: "left" | "right" | "up" | "down" | null;
  place: "base" | "spawn" | null;
  area: "left" | "right" | "top" | "bottom" | "center" | null;
  pressure: boolean;
  tower: "cannon" | "frost" | null;
  /** 0 to 2, for an upgrade offer. */
  choice: number | null;
  /** "it", "there", "that one", "what I just built". */
  refers: boolean;
}

export interface Read { delex: string; slots: Slots }

const AROUND_THAT = /\b(it|there|that one|that same|that tower|the same|the one i|i just|last one|last tower)\b/;

export function read(text: string): Read {
  const w = words(text);
  const out: string[] = [];
  const pads: number[] = [];
  let number: number | null = null;
  for (let i = 0; i < w.length; i++) {
    const cur = w[i], next = w[i + 1];
    if (cur === "fox" && next === "trot") { out.push("_pad"); pads.push(6); i++; continue; }
    const noun = cur === "tower" || cur === "pad" || cur === "slot" || (cur === "number" && !/^(enemy|monster|creep|target|option|perk)$/.test(w[i - 1] ?? ""));
    const n = next === undefined ? undefined : /^\d+$/.test(next) ? Number(next) : NUMBERS[next] ?? (i + 2 === w.length ? SOUND_ALIKE[next] : undefined);
    const aboutEnemies = w.some((x) => /^(attack|kill|shoot|target|enemy|dead|eliminate)$/.test(x)) && !w.includes("tower") && !w.includes("pad");
    if (noun && n !== undefined) {
      if (cur === "number" && aboutEnemies) { out.push("number", "_num"); number = n; }
      else { out.push("_pad"); pads.push(n); }
      i++;
      continue;
    }
    const digit = /^\d+$/.test(cur) ? Number(cur) : cur in NUMBERS && (cur !== "one" || BEFORE_NUMBER.has(w[i - 1] ?? "")) ? NUMBERS[cur] : undefined;
    if (digit !== undefined) { out.push("_num"); number = digit; continue; }
    if (BEFORE_NUMBER.has(w[i - 1] ?? "") && cur in SOUND_ALIKE && next === undefined) { out.push("_num"); number = SOUND_ALIKE[cur]; continue; }
    const pad = padName(cur);
    if (pad) { out.push("_pad"); pads.push(PADS.indexOf(pad) + 1); continue; }
    out.push(cur);
  }
  const s = w.join(" ");
  const has = (re: RegExp) => re.exec(s)?.[1] ?? null;
  const rankWord = w.find((x) => x in ORDINALS);
  const dir = has(/\b(left|right|up|down|north|south|east|west|leftwards?|rightwards?|upwards?|downwards?|western|eastern)\b/);
  const dirName = dir && (({ north: "up", south: "down", east: "right", west: "left", western: "left", eastern: "right" } as Record<string, string>)[dir] ?? dir.replace(/wards?$/, ""));
  const area = has(/\b(left|right|top|bottom|middle|center|centre|western|eastern|west|east|north|south)\b/);
  const choice = has(/\b(first|second|third)\b/) ?? has(/\b(?:option|number|pick|take|choose|slot) (one|two|three|1|2|3)\b/);
  return {
    delex: out.map((x) => (x in ORDINALS ? "_ord" : x)).join(" "),
    slots: {
      pads: pads.filter((p, i) => pads.indexOf(p) === i),
      number,
      rank: rankWord ? ORDINALS[rankWord] : null,
      dir: dirName as Slots["dir"],
      place: /\b(base|home|headquarters|retreat|fall back)\b/.test(s) ? "base" : /\b(spawn|entrance|start|door|where (they|the enemies|the monsters) (come|appear|enter))\b/.test(s) ? "spawn" : null,
      area: area && ({ centre: "center", middle: "center", western: "left", west: "left", eastern: "right", east: "right", north: "top", south: "bottom" } as Record<string, string>)[area] as Slots["area"] || (area as Slots["area"]),
      pressure: /\b(pressure|under attack|fighting|hammered|where (they|the enemies|enemies) (are|come))\b/.test(s),
      tower: /\bcannons?\b/.test(s) ? "cannon" : /\b(frost|ice|freezing)\b/.test(s) ? "frost" : null,
      choice: choice === null ? null : ({ first: 0, one: 0, 1: 0, second: 1, two: 1, 2: 1, third: 2, three: 2, 3: 2 } as Record<string, number>)[choice],
      refers: AROUND_THAT.test(s),
    },
  };
}

const LATER = /\b(when|whenever|once|if|until|unless|while|as soon as)\b|\bafter (the|this|that) (next )?wave\b/;
const NOT = /\b(dont|do not|never(?! mind)|no need to|not yet)\b/;

/** The game cannot wait for a condition or carry out a "don't", so an order phrased that way is never acted on outright. */
export const hedged = (text: string): boolean => {
  const s = words(text).join(" ");
  return LATER.test(s) || (NOT.test(s) && !/\b(dont|do not) (move|stop)\b/.test(s));
};

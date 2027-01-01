export type Place =
  | { type: "pad"; name: string }
  | { type: "base" }
  | { type: "spawn" }
  /** Only the on-screen controls can point at an arbitrary spot. */
  | { type: "point"; x: number; y: number };
/** number: the enemy labelled n on the map. rank: the nth enemy from the front of the line. */
export type FocusMode = "nearest" | "strongest" | "weakest" | "first" | "last" | "number" | "rank";
export type Dir = "left" | "right" | "up" | "down";
export type TowerKind = "arrow" | "cannon" | "frost";

/** What a waiting order waits for. */
export type When = "able" | "near" | "boss" | "clear";

export type Command =
  | { kind: "move"; to: Place }
  | { kind: "nudge"; dir: Dir }
  | { kind: "patrol" }
  | { kind: "attack"; mode: FocusMode; n?: number }
  | { kind: "build"; pad: string; tower?: TowerKind }
  | { kind: "upgrade"; pad: string }
  | { kind: "sell"; pad: string }
  | { kind: "hold" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "speed"; fast: boolean }
  | { kind: "nextwave" }
  | { kind: "undo" }
  | { kind: "repeat" }
  /** The hero's two abilities. */
  | { kind: "blast" }
  | { kind: "rally" }
  /** Takes one of the three perks on offer, 0 to 2. */
  | { kind: "choose"; slot: number }
  /** Says what the next wave brings. */
  | { kind: "preview" }
  /** An order the hero carries out by itself once its moment comes. */
  | { kind: "when"; when: When; count?: number; then: Command };

/** Commands that act on the game or on earlier commands, not on the hero. They are never "repeated" or undone. */
export const META: Command["kind"][] = ["pause", "resume", "speed", "nextwave", "undo", "repeat", "choose", "preview", "when"];

export function conditionText(when: When, count = 3): string {
  switch (when) {
    case "able": return "as soon as you can";
    case "near": return `when ${count} ${count === 1 ? "enemy is" : "enemies are"} close`;
    case "boss": return "when the boss appears";
    case "clear": return "when the field is clear";
  }
}

export const placeLabel = (p: Place) => (p.type === "pad" ? p.name : p.type === "point" ? "that spot" : p.type);

export function describeCommand(c: Command): string {
  switch (c.kind) {
    case "move": return `move to ${placeLabel(c.to)}`;
    case "nudge": return `move ${c.dir}`;
    case "patrol": return "patrol the path";
    case "attack":
      if (c.mode === "number") return `attack enemy ${c.n}`;
      if (c.mode === "rank") return `attack the ${ordinal(c.n!)} enemy`;
      return `attack ${c.mode} enemy`;
    case "build": return `build ${c.tower && c.tower !== "arrow" ? `${c.tower} ` : ""}tower at ${c.pad}`;
    case "upgrade": return `upgrade tower at ${c.pad}`;
    case "sell": return `sell (remove) tower at ${c.pad}`;
    case "hold": return "hold position";
    case "pause": return "pause the game";
    case "resume": return "resume the game";
    case "speed": return c.fast ? "speed up" : "normal speed";
    case "nextwave": return "call the next wave";
    case "undo": return "undo the last action";
    case "repeat": return "repeat the last command";
    case "blast": return "blast the enemies around the hero";
    case "rally": return "rally the towers around the hero";
    case "choose": return `choose upgrade ${c.slot + 1}`;
    case "preview": return "say what the next wave brings";
    case "when": return `${describeCommand(c.then)} ${conditionText(c.when, c.count)}`;
  }
}

const ORDINALS = ["zeroth", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
export const ordinal = (n: number) => ORDINALS[n] ?? `${n}th`;

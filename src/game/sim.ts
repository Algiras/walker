import { GameMap, readMap, Vec } from "./map";
import { Command, describeCommand, FocusMode, META, ordinal, Place, TowerKind, When } from "./commands";
export type { TowerKind };
import { engine, read, write } from "./engine";

export type EnemyKind = "grunt" | "fast" | "tank" | "swarm" | "boss";
/** num is the label drawn on the enemy: 1, 2, 3 in spawn order within a wave. */
export interface Enemy { id: number; num: number; kind: EnemyKind; d: number; hp: number; maxHp: number; speed: number; reward: number; pos?: Vec; prev?: Vec; chilled?: boolean; flash?: number }
/** A tower's id is the number of the pad slot it stands on, so "tower 3" and pad 3 are the same thing. */
export interface Tower { id: number; pad: string; pos: Vec; kind: TowerKind; level: number; cd: number; spent: number }
export type Source = "hero" | TowerKind;
export interface Beam { from: Vec; to: Vec; ttl: number; source: Source }
export type Order =
  | { type: "idle" }
  | { type: "move"; label: string; then?: Command }
  | { type: "patrol" }
  | { type: "attack"; mode: FocusMode; n?: number; target?: number };

export interface TowerRules { cost: number; upgrades: number[]; range: number; splash: number }
export interface Rules {
  towers: Record<TowerKind, TowerRules>;
  waves: number;
  heroRange: number;
  blastRadius: number;
  rallyRadius: number;
  blastRecharge: number;
  rallyRecharge: number;
  health: number;
  levels: number;
}

let loaded: Rules | null = null;

/** The numbers the module plays by, read from it once. */
export function rules(): Rules {
  if (loaded) return loaded;
  const data = read((ptr, len) => engine().wk_rules(ptr, len));
  let at = 0;
  const next = () => data[at++];
  const tower = (): TowerRules => ({ cost: next(), upgrades: [next(), next()], range: next(), splash: next() });
  return (loaded = {
    towers: { arrow: tower(), cannon: tower(), frost: tower() },
    waves: next(), heroRange: next(), blastRadius: next(), rallyRadius: next(), blastRecharge: next(), rallyRecharge: next(), health: next(), levels: next(),
  });
}

/** What an arrow tower costs, the one you get when no kind is named. */
export const COSTS = {
  get build() { return rules().towers.arrow.cost; },
  get upgrade() { return rules().towers.arrow.upgrades; },
  refund: 0.6,
};
export const MAX_LEVEL = 3;

/** The perks the module offers, in its numbering. */
export const PERKS = [
  { name: "Sharper arrows", effect: "arrow towers do 40% more damage" },
  { name: "Shrapnel", effect: "cannon blasts reach 50% further" },
  { name: "Permafrost", effect: "frost slows more and for longer" },
  { name: "Bounty", effect: "30% more gold for each enemy" },
  { name: "Veteran hero", effect: "the hero does 60% more damage" },
  { name: "Tactician", effect: "abilities recharge 35% faster" },
  { name: "Masons", effect: "the base gets 6 health back" },
] as const;

/** A group of one wave: what comes and how many. */
export interface Group { kind: EnemyKind; count: number }

const PLURAL: Record<EnemyKind, [string, string]> = {
  grunt: ["grunt", "grunts"], fast: ["runner", "runners"], tank: ["armoured brute", "armoured brutes"],
  swarm: ["swarmling", "swarmlings"], boss: ["boss", "bosses"],
};
export const groupText = (g: Group) => `${g.count} ${PLURAL[g.kind][g.count === 1 ? 0 : 1]}`;

export type GameEvent = { kind: "wave"; n: number } | { kind: "baseHit" | "built" | "upgraded" | "sold" | "lost" };
export interface Outcome { ok: boolean; message: string }
export interface Assessment { verdict: "good" | "ok" | "poor"; note: string }

export interface PadStats {
  name: string;
  where: string;
  level: number;
  coverage: number;
  progress: number;
  threat: number;
}

export interface Candidate { command: Command; label: string; score: number; affordable: boolean; stats: PadStats }
export interface Hint { area?: string; near?: "base" | "spawn"; pressure?: boolean; prefer?: "build" | "upgrade" }
// The numbering the module uses, see blood/exports.blood.
const MODES: FocusMode[] = ["nearest", "strongest", "weakest", "first", "last", "number", "rank"];
const KINDS: EnemyKind[] = ["grunt", "fast", "tank", "swarm", "boss"];
export const TOWER_KINDS: TowerKind[] = ["arrow", "cannon", "frost"];
const SOURCES: Source[] = ["hero", ...TOWER_KINDS];
const OUTCOMES = ["playing", "lost", "won"] as const;
/** Numbers of the sound effects, see blood/sound.blood. */
export const SOUND = { arrow: 0, cannon: 1, frost: 2, hero: 3, death: 4, baseHit: 5, build: 6, blast: 7, rally: 8, wave: 9, won: 10, lost: 11 } as const;
const DIRS = ["left", "right", "up", "down"] as const;
const LABELS = ["base", "spawn", "that spot", ...DIRS];
const SET = { gold: 0, heroPos: 1, heroIdle: 2, tower: 3, shake: 4, wave: 5, baseHp: 6 } as const;
const NO_PAD = 99;
const CONDITIONS: When[] = ["able", "near", "boss", "clear"];
const STANDING = 6;

type Call = [kind: number, a?: number, b?: number, x?: number, y?: number];

const released = new FinalizationRegistry<bigint>((handle) => engine().wk_free(handle));

/** The game as the page and the voice code see it. Rules and state live in the WebAssembly module. */
export class Game {
  map: GameMap;
  readonly towers: Tower[] = [];
  beams: Beam[] = [];
  /** Everything the game has said, oldest first. */
  log: string[] = [];
  last: Command | null = null;
  /** Called when something happens that is worth announcing: a wave arriving, a build finishing, the base being hit. */
  announce: ((e: GameEvent) => void) | null = null;
  /** Called for everything that should be heard, with a number from SOUND. */
  onSound: ((id: number) => void) | null = null;
  /** Where the hero was one step ago, for smooth drawing. */
  heroPrev: Vec = { x: 0, y: 0 };
  hero: { pos: Vec; shake: number; order: Order };

  private handle: bigint;
  private list: Enemy[] = [];
  private known = new Map<number, Enemy>();
  private built = new Map<number, Tower>();
  private undoNames: string[] = [];
  private s = { gold: 0, baseHp: 0, wave: 0, time: 0, outcome: 0, callBonus: 0, score: 0, cleared: 0, blast: 0, rally: 0, rallyLeft: 0, rallyAt: { x: 0, y: 0 }, perks: 0, offer: null as number[] | null, waves: 0, chosen: 0, standing: [] as number[], paused: false, fast: false, waveTimer: 0, arriving: 0, x: 0, y: 0, shake: 0, order: { type: "idle" } as Order };

  /** One of the levels, on its own map with its own purse and waves. */
  static level(n: number): Game {
    const handle = engine().wk_level(n);
    if (!handle) throw new Error(`There is no level ${n}`);
    return new Game(readMap(handle), handle);
  }

  constructor(map: GameMap, handle = engine().wk_new(map.seed >>> 0)) {
    this.map = map;
    this.handle = handle;
    released.register(this, this.handle);
    const game = this;
    this.hero = {
      get pos() { return { x: game.s.x, y: game.s.y }; },
      set pos(p: Vec) { game.set(SET.heroPos, p.x, p.y); },
      get shake() { return game.s.shake; },
      set shake(v: number) { game.set(SET.shake, v); },
      get order() { return game.s.order; },
      set order(o: Order) { if (o.type === "idle") game.set(SET.heroIdle); },
    };
    this.sync();
    this.heroPrev = this.hero.pos;
  }

  /** Length of the path, in tiles. */
  get total() { return this.map.length; }
  get gold() { return this.s.gold; }
  set gold(v: number) { this.set(SET.gold, v); }
  get baseHp() { return this.s.baseHp; }
  set baseHp(v: number) { this.set(SET.baseHp, v); }
  get wave() { return this.s.wave; }
  set wave(v: number) { this.set(SET.wave, v); }
  get time() { return this.s.time; }
  get state() { return OUTCOMES[this.s.outcome]; }
  get score() { return this.s.score; }
  get cleared() { return this.s.cleared; }
  get waves() { return this.s.waves; }
  /** The orders waiting for their moment, as words. */
  get standing() { return this.s.standing.map((tag) => this.undoNames[tag]); }
  /** The enemy the hero went after on its own, if it has no order. */
  get chosen() { return this.s.chosen ? this.list.find((e) => e.id === this.s.chosen) : undefined; }
  /** What calling the next wave now would pay. */
  get callBonus() { return this.s.callBonus; }
  /** Seconds until the next wave comes by itself, or null while one is on the field. */
  get countdown() { return this.s.arriving || this.list.length || this.s.wave >= this.s.waves ? null : Math.max(0, this.s.waveTimer); }
  /** Seconds each ability still needs, 0 when ready. */
  get recharge() { return { blast: this.s.blast, rally: this.s.rally }; }
  get rallied() { return this.s.rallyLeft > 0 ? { at: this.s.rallyAt, left: this.s.rallyLeft } : null; }
  /** The three perks on offer, by number into PERKS, or null. */
  get offer() { return this.s.offer; }
  get perks() { return PERKS.filter((_, i) => this.s.perks & (1 << i)); }
  get paused() { return this.s.paused; }
  get speed(): 1 | 2 { return this.s.fast ? 2 : 1; }

  get enemies() { return this.list; }
  set enemies(list: Enemy[]) {
    for (const e of list) this.known.set(e.id, e);
    const numbers = list.flatMap((e) => [e.id, e.num, KINDS.indexOf(e.kind), e.d, e.hp, e.maxHp, e.speed, e.reward]);
    write(numbers, (ptr, len) => engine().wk_set_enemies(this.handle, ptr, len));
    this.sync();
  }

  private set(what: number, x = 0, y = 0) {
    engine().wk_set(this.handle, what, x, y);
    this.sync();
  }

  /** Reads the module's state. Enemy and tower objects are kept and updated, so they can be held on to. */
  private sync() {
    const data = read((ptr, len) => engine().wk_state(this.handle, ptr, len));
    let at = 0;
    const next = () => data[at++];
    const s = this.s;
    s.gold = next(); s.baseHp = next(); s.wave = next(); s.time = next();
    s.outcome = next(); s.paused = !!next(); s.fast = !!next();
    s.x = next(); s.y = next(); s.shake = next();
    s.order = this.readOrder(next(), next(), next(), next());
    s.waveTimer = next(); s.arriving = next();
    const enemies = next(), towers = next(), beams = next();
    s.callBonus = next(); s.score = next(); s.cleared = next();
    s.blast = next(); s.rally = next(); s.rallyLeft = next(); s.rallyAt = { x: next(), y: next() };
    s.perks = next();
    const offered = !!next(), three = [next(), next(), next()];
    s.offer = offered ? three : null;
    s.waves = next(); s.chosen = next();
    const standing = next(), tags = Array.from({ length: STANDING }, () => next());
    s.standing = tags.slice(0, standing);

    const known = new Map<number, Enemy>();
    this.list = Array.from({ length: enemies }, () => {
      const id = next();
      const e = this.known.get(id) ?? ({ id } as Enemy);
      e.num = next(); e.kind = KINDS[next()]; e.d = next(); e.hp = next(); e.maxHp = next(); e.speed = next(); e.reward = next();
      e.pos = { x: next(), y: next() };
      e.chilled = !!next(); e.flash = next();
      e.prev ??= e.pos;
      known.set(id, e);
      return e;
    });
    this.known = known;

    const built = new Map<number, Tower>();
    this.towers.length = 0;
    for (let i = 0; i < towers; i++) {
      const slot = next();
      const pad = this.map.pads[slot];
      const t = this.built.get(slot) ?? { id: pad.number, pad: pad.name, pos: pad.pos, kind: "arrow" as TowerKind, level: 1, cd: 0, spent: 0 };
      t.kind = TOWER_KINDS[next()]; t.level = next(); t.cd = next(); t.spent = next();
      built.set(slot, t);
      this.towers.push(t);
    }
    this.built = built;

    this.beams = Array.from({ length: beams }, () => ({ from: { x: next(), y: next() }, to: { x: next(), y: next() }, ttl: next(), source: SOURCES[next()] }));
  }

  private readOrder(type: number, a: number, b: number, c: number): Order {
    if (type === 1) {
      const label = a < 8 ? this.map.pads[a].name : LABELS[a - 8];
      const job = b ? (["build", "upgrade", "sell"] as const)[b - 1] : null;
      return { type: "move", label, then: job ? { kind: job, pad: this.map.pads[c].name } : undefined };
    }
    if (type === 2) return { type: "patrol" };
    if (type === 3) return { type: "attack", mode: MODES[a], n: b, target: c || undefined };
    return { type: "idle" };
  }

  private take() {
    let count = 0;
    const data = read((ptr, len) => { count = Number(engine().wk_events(this.handle, ptr, len)); }).slice(0, count * 3);
    for (let i = 0; i < count; i++) this.happened(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]);
  }

  private happened(kind: number, a: number, b: number) {
    const name = () => this.map.pads[a].name;
    const sound = (id: number) => this.onSound?.(id);
    switch (kind) {
      case 0: this.say(`Wave ${a} incoming.`); this.announce?.({ kind: "wave", n: a }); sound(SOUND.wave); break;
      case 1: this.say("An enemy reached the base!"); sound(SOUND.baseHit); break;
      case 2: this.announce?.({ kind: "baseHit" }); break;
      case 3: this.say("The base has fallen."); this.announce?.({ kind: "lost" }); sound(SOUND.lost); break;
      case 4: this.say(`Built tower ${a + 1} at ${name()}.`); this.announce?.({ kind: "built" }); sound(SOUND.build); break;
      case 5: this.say(`Upgraded tower ${a + 1} at ${name()} to level ${b}.`); this.announce?.({ kind: "upgraded" }); sound(SOUND.build); break;
      case 6: this.say(`Sold tower ${a + 1} at ${name()} for ${b} gold.`); this.announce?.({ kind: "sold" }); sound(SOUND.build); break;
      case 7: this.say(this.refusalText(a, b)); break;
      case 8: sound([SOUND.hero, SOUND.arrow, SOUND.cannon, SOUND.frost][a]); break;
      case 9: sound(SOUND.death); if (KINDS[a] === "boss") this.say("Boss down!"); break;
      case 10: sound(SOUND.blast); break;
      case 11: sound(SOUND.rally); break;
      case 12: this.say(`Wave ${a} cleared. +${b} gold.`); break;
      case 13: this.say(`Choose an upgrade: ${this.offer!.map((p, i) => `${i + 1}. ${PERKS[p].name} (${PERKS[p].effect})`).join("; ")}.`); break;
      case 14: this.say("Victory! The base stands."); sound(SOUND.won); break;
      case 15: this.say(`Now: ${this.undoNames[a]}.`); break;
    }
  }

  private refusalText(code: number, v: number): string {
    const pad = () => this.map.pads[v];
    switch (code) {
      case 1: return this.state === "won" ? "The game is won. Start a new map." : "The base has fallen.";
      case 2: return "There are no enemies to attack.";
      case 3: return `There is no enemy ${v} on the field.`;
      case 4: return `There are only ${v} enemies on the field.`;
      case 5: return "No such pad.";
      case 6: return `Pad ${pad().number} ${pad().name} already has a tower.`;
      case 7: return `Not enough gold: a tower costs ${v}, you have ${this.gold}.`;
      case 8: return `There is no tower at ${pad().name} to upgrade.`;
      case 9: return `Tower ${pad().number} is already at the maximum level.`;
      case 10: return `Not enough gold: upgrading costs ${v}, you have ${this.gold}.`;
      case 11: return `There is no tower at ${pad().name} to sell.`;
      case 12: return "The current wave is still arriving.";
      case 13: return "Already paused.";
      case 14: return "Not paused.";
      case 15: return "Nothing to undo.";
      case 16: return `Not enough gold to take the sale back: you need ${v}.`;
      case 17: return `Still recharging: ${v} seconds.`;
      case 18: return "No enemy within reach of the hero. Walk closer first.";
      case 19: return "No tower near the hero to rally.";
      case 20: return "There is no upgrade to choose right now.";
      case 21: return "That was the last wave.";
      default: return "That is not possible right now.";
    }
  }

  say(msg: string) { this.log.push(msg); }

  enemyPos(e: Enemy): Vec { return e.pos!; }
  towerById(id: number) { return this.towers.find((t) => t.id === id); }
  towerAt(pad: string) { return this.towers.find((t) => t.pad === pad); }
  upgradeCost(t: Tower): number | null { return t.level >= MAX_LEVEL ? null : rules().towers[t.kind].upgrades[t.level - 1]; }
  sellValue(t: Tower) { return Math.floor(t.spent * COSTS.refund); }
  padByName(name: string) { return this.map.pads.find((p) => p.name.toLowerCase() === name.toLowerCase()); }

  addTower(pad: string, level = 1, kind: TowerKind = "arrow"): Tower {
    const slot = this.padByName(pad)!.number - 1;
    this.set(SET.tower, slot + 100 * TOWER_KINDS.indexOf(kind), level);
    return this.built.get(slot)!;
  }

  private slot(pad: string) { return (this.padByName(pad)?.number ?? NO_PAD + 1) - 1; }

  private call(c: Command): Call {
    switch (c.kind) {
      case "hold": return [0];
      case "move": {
        const to: Place = c.to;
        if (to.type === "pad") return [1, 0, this.slot(to.name)];
        if (to.type === "point") return [1, 3, 0, to.x, to.y];
        return [1, to.type === "base" ? 1 : 2];
      }
      case "nudge": return [2, DIRS.indexOf(c.dir)];
      case "patrol": return [3];
      case "attack": return [4, MODES.indexOf(c.mode), c.n ?? 0];
      case "build": return [5, this.slot(c.pad), TOWER_KINDS.indexOf(c.tower ?? "arrow")];
      case "upgrade": return [6, this.slot(c.pad)];
      case "sell": return [7, this.slot(c.pad)];
      case "pause": return [8];
      case "resume": return [9];
      case "speed": return [10, c.fast ? 1 : 0];
      case "nextwave": return [11];
      case "undo": return [12];
      case "blast": return [13];
      case "rally": return [14];
      case "choose": return [15, c.slot];
      case "preview": case "repeat": case "when": return [0];
    }
  }

  private send(c: Command, dry: boolean, tag = 0) {
    const [kind, a = 0, b = 0, x = 0, y = 0] = this.call(c);
    let code = 0;
    const [r0, r1, r2, r3] = read((ptr, len) => {
      code = engine().wk_command(this.handle, kind, a, b, x, y, tag, dry ? 1 : 0, ptr, len);
    });
    return { code, out: [r0, r1, r2, r3] as const };
  }

  /** Checks a command against the current state without changing anything. Null means it can go ahead. */
  refusal(c: Command): string | null {
    if (c.kind === "preview") return this.state !== "playing" ? this.refusalText(1, 0) : this.wave >= this.waves ? this.refusalText(21, 0) : null;
    if (c.kind === "when") {
      if (this.state !== "playing") return this.refusalText(1, 0);
      if (c.then.kind === "when") return "One condition at a time.";
      return "pad" in c.then && !this.padByName(c.then.pad) ? this.refusalText(5, 0) : null;
    }
    // A pad or enemy the map does not have is caught by the module like any other refusal.
    const { code, out } = this.send(c.kind === "repeat" ? { kind: "hold" } : c, true);
    if (code) return this.refusalText(code, out[0]);
    return c.kind === "repeat" && !this.last ? "There is nothing to repeat yet." : null;
  }

  /** Keeps an order in the module until its moment comes. */
  private stand(c: Command & { kind: "when" }): Outcome {
    const no = this.refusal(c);
    if (no) {
      this.hero.shake = 0.6;
      return { ok: false, message: no };
    }
    const tag = this.undoNames.push(describeCommand(c)) - 1;
    const [kind, a = 0, b = 0, x = 0, y = 0] = this.call(c.then);
    engine().wk_stand(this.handle, CONDITIONS.indexOf(c.when), c.count ?? 3, kind, a, b, x, y, tag);
    this.sync();
    return { ok: true, message: `Understood. I will ${describeCommand(c)}.` };
  }

  command(c: Command): Outcome {
    if (c.kind === "when") return this.stand(c);
    if (c.kind === "repeat" || c.kind === "preview") {
      const no = this.refusal(c);
      if (no) {
        this.hero.shake = 0.6;
        return { ok: false, message: no };
      }
      if (c.kind === "repeat") return this.command(this.last!);
      return { ok: true, message: `Wave ${this.wave + 1}: ${this.waveGroups(this.wave + 1).map(groupText).join(", ")}.` };
    }
    const tag = this.undoNames.push(orderName(c)) - 1;
    const { code, out } = this.send(c, false, tag);
    this.sync();
    // Read before the events are drained: the text may depend on what this command just did.
    const message = code ? this.refusalText(code, out[0]) : this.doneText(c, ...out);
    this.take();
    if (code) return { ok: false, message };
    if (!META.includes(c.kind)) this.last = c;
    return { ok: true, message };
  }

  /** What wave `n` brings, in the order it arrives. */
  waveGroups(n: number): Group[] {
    const data = read((ptr, len) => engine().wk_plan(this.handle, n, ptr, len));
    if (n < 1 || n > this.waves) return [];
    return [0, 1, 2].map((i) => ({ kind: KINDS[data[i * 2]], count: data[i * 2 + 1] })).filter((g) => g.count > 0);
  }

  /** Every live spark: x, y, seconds left and colour, four numbers each. */
  sparks(): Float64Array {
    let count = 0;
    const data = read((ptr, len) => { count = Number(engine().wk_sparks(this.handle, ptr, len)); });
    return data.subarray(0, count * 4);
  }

  undo(): Outcome { return this.command({ kind: "undo" }); }

  private doneText(c: Command, done: number, a: number, b: number, level: number): string {
    const pad = () => this.map.pads[a];
    if (done === 1) return b ? `Wave ${a} called early. +${b} gold.` : `Wave ${a} called.`;
    if (done === 2) return `Cancelled: ${this.undoNames[a]}.`;
    if (done === 3) return `Reverted: removed tower ${pad().number} at ${pad().name}, refunded ${b}.`;
    if (done === 4) return `Reverted: tower ${pad().number} at ${pad().name} is back to level ${level}, refunded ${b}.`;
    if (done === 6) return `Blast! It hit ${a} ${a === 1 ? "enemy" : "enemies"}.`;
    if (done === 7) return `Rally! ${a} ${a === 1 ? "tower fires" : "towers fire"} twice as fast.`;
    if (done === 8) return `Upgrade taken: ${PERKS[a].name}.`;
    if (done === 5) return `Tower ${pad().number} at ${pad().name} is back, level ${level}.`;
    switch (c.kind) {
      case "hold": return "Holding position.";
      case "attack": return c.mode === "number" ? `Attacking enemy ${c.n}.` : c.mode === "rank" ? `Attacking the ${ordinal(c.n!)} enemy.` : `Attacking the ${c.mode} enemy.`;
      case "patrol": return "Patrolling the path.";
      case "nudge": return `Moving ${c.dir}.`;
      case "move": return `Moving to ${c.to.type === "pad" ? this.padByName(c.to.name)!.name : c.to.type === "point" ? "that spot" : c.to.type}.`;
      case "pause": return "Paused.";
      case "resume": return "Resumed.";
      case "speed": return c.fast ? "Double speed." : "Normal speed.";
      case "build": case "upgrade": case "sell": return `Heading to ${this.padByName(c.pad)!.name} to ${c.kind}.`;
      default: return "";
    }
  }

  pick(mode: FocusMode, n?: number): Enemy | undefined {
    const id = engine().wk_pick(this.handle, MODES.indexOf(mode), n ?? 0);
    return id ? this.list.find((e) => e.id === id) : undefined;
  }

  step(dt: number) {
    for (const e of this.list) e.prev = e.pos;
    this.heroPrev = this.hero.pos;
    engine().wk_step(this.handle, dt);
    this.sync();
    this.take();
  }

  /** How well a pad covers the path: tiles of path within range, where along the path that is, and enemies in range now. */
  padStats(): PadStats[] {
    const data = read((ptr, len) => engine().wk_pad_stats(this.handle, ptr, len));
    return this.map.pads.map((p, i) => ({ name: p.name, where: p.where, level: data[i * 4], coverage: data[i * 4 + 1], progress: data[i * 4 + 2], threat: data[i * 4 + 3] }));
  }

  /** One option per pad for the defense (build if empty, upgrade if occupied) plus a sell option for each tower. */
  candidates(): Candidate[] {
    const out: Candidate[] = [];
    for (const s of this.padStats()) {
      const pad = this.padByName(s.name)!;
      const value = s.coverage + 4 * s.threat;
      const pressure = s.threat ? `, ${s.threat} enemies in range now` : "";
      const where = `${s.where}, ${progressWord(s.progress)}${pressure}`;
      const t = this.towerAt(s.name);
      if (!t) {
        out.push({ command: { kind: "build", pad: s.name }, label: `build a new tower at pad ${pad.number} ${s.name} (${where})`, score: value + 2, affordable: this.gold >= COSTS.build, stats: s });
        continue;
      }
      const cost = this.upgradeCost(t);
      out.push({
        command: { kind: "upgrade", pad: s.name },
        label: `upgrade tower ${t.id} at pad ${s.name}, level ${s.level}${cost === null ? ", already at maximum level" : ` to ${s.level + 1} for ${cost} gold`}, make it stronger (${where})`,
        score: cost === null ? -1 : (value * 0.8) / s.level,
        affordable: cost !== null && this.gold >= cost,
        stats: s,
      });
      out.push({
        command: { kind: "sell", pad: s.name },
        label: `sell (remove, delete) tower ${t.id} at pad ${s.name}, level ${s.level}, for ${this.sellValue(t)} gold (${where})`,
        score: -1,
        affordable: true,
        stats: s,
      });
    }
    return out;
  }

  /** The game's own pick for "you choose", steered by whatever area or goal the player hinted at. It never sells. */
  bestCandidate(hint: Hint = {}): Candidate | undefined {
    let pool = this.candidates().filter((c) => c.command.kind !== "sell" && c.score >= 0);
    if (hint.prefer) {
      const kind = pool.filter((c) => c.command.kind === hint.prefer);
      if (kind.length) pool = kind;
    }
    const ok = pool.filter((c) => c.affordable);
    if (ok.length) pool = ok;
    if (hint.area) {
      const inArea = pool.filter((c) => c.stats.where.includes(hint.area!));
      if (inArea.length) pool = inArea;
    }
    const bonus = (c: Candidate) =>
      (hint.near === "base" ? c.stats.progress * 60 : 0) + (hint.near === "spawn" ? (1 - c.stats.progress) * 60 : 0) + (hint.pressure ? c.stats.threat * 20 : 0);
    return pool.reduce<Candidate | undefined>((a, b) => (!a || b.score + bonus(b) > a.score + bonus(a) ? b : a), undefined);
  }

  /** Is this a sensible thing to do right now? Advice only; the player decides. */
  assess(c: Command): Assessment | null {
    const stats = this.padStats();
    const of = (pad: string) => stats.find((s) => s.name === pad);
    if (c.kind === "build") {
      const s = of(c.pad);
      if (!s || this.towerAt(c.pad)) return null;
      const best = Math.max(...stats.filter((x) => x.level === 0).map((x) => x.coverage));
      if (s.threat > 0) return { verdict: "good", note: `${s.threat} enemies are in range of ${c.pad} right now.` };
      if (s.coverage < 0.5 * best) return { verdict: "poor", note: `${c.pad} covers only ${s.coverage.toFixed(1)} tiles of path; the best free pad covers ${best.toFixed(1)}.` };
      return { verdict: "ok", note: `${c.pad} covers ${s.coverage.toFixed(1)} tiles of path.` };
    }
    if (c.kind === "upgrade") {
      const s = of(c.pad), t = this.towerAt(c.pad);
      if (!s || !t) return null;
      const busiest = Math.max(0, ...stats.filter((x) => x.level > 0).map((x) => x.threat));
      if (s.threat > 0) return { verdict: "good", note: `Tower ${t.id} is shooting at ${s.threat} enemies right now.` };
      if (busiest > 0) return { verdict: "poor", note: `Tower ${t.id} sees no enemies while another tower sees ${busiest}.` };
      return { verdict: "ok", note: "No enemies yet, so this is an investment." };
    }
    if (c.kind === "nextwave") {
      if (!this.towers.length) return { verdict: "poor", note: "You have no towers yet." };
      if (this.enemies.length) return { verdict: "poor", note: `${this.enemies.length} enemies are still on the field. Calling now pays ${this.callBonus} gold, but stacks two waves.` };
      return { verdict: "good", note: `The field is clear, so calling early earns ${this.callBonus} gold.` };
    }
    if (c.kind === "sell") {
      const s = of(c.pad), t = this.towerAt(c.pad);
      if (!s || !t) return null;
      if (this.towers.length === 1 && this.enemies.length) return { verdict: "poor", note: "That is your only tower and enemies are on the field." };
      if (s.threat > 0) return { verdict: "poor", note: `Tower ${t.id} is shooting at ${s.threat} enemies right now.` };
      if (s.coverage < 3) return { verdict: "good", note: `It covers only ${s.coverage.toFixed(1)} tiles of path, so the gold is better spent elsewhere.` };
      return { verdict: "ok", note: `You get back ${this.sellValue(t)} gold, 60% of what it cost.` };
    }
    return null;
  }

  summary(): string {
    const kinds = (["fast", "tank", "grunt", "swarm", "boss"] as const).map((k) => [k, this.enemies.filter((e) => e.kind === k).length] as const).filter(([, n]) => n);
    const enemies = this.enemies.length ? `${this.enemies.length} enemies (${kinds.map(([k, n]) => `${n} ${k}`).join(", ")})` : "no enemies right now";
    const towers = this.towers.length ? this.towers.map((t) => `#${t.id} ${t.pad}${t.kind === "arrow" ? "" : ` ${t.kind}`} L${t.level}`).join(", ") : "none";
    return `Wave ${this.wave}. Gold ${this.gold} (build ${COSTS.build}, upgrade ${COSTS.upgrade.join("/")}). Base health ${this.baseHp}. Towers: ${towers}. ${enemies}. Hero is ${this.orderText()}.${this.paused ? " The game is paused." : ""}${this.speed === 2 ? " Double speed." : ""}${this.offer ? " An upgrade is waiting to be chosen." : ""}${this.standing.length ? ` Waiting orders: ${this.standing.join("; ")}.` : ""}${this.last ? ` Last command: ${describeCommand(this.last)}.` : ""}`;
  }

  orderText(): string {
    const o = this.hero.order;
    if (o.type === "idle") return this.chosen ? `on its own, engaging enemy ${this.chosen.num}` : "idle";
    if (o.type === "attack") return o.mode === "number" ? `attacking enemy ${o.n}` : o.mode === "rank" ? `attacking the ${ordinal(o.n!)} enemy` : `attacking ${o.mode}`;
    if (o.type === "patrol") return "patrolling";
    return `moving to ${o.label}${o.then ? ` to ${o.then.kind}` : ""}`;
  }
}

export const progressWord = (p: number) => (p < 0.34 ? "near the spawn" : p > 0.66 ? "near the base" : "midway along the path");
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

/** How undo refers to an order it cancels. */
function orderName(c: Command): string {
  switch (c.kind) {
    case "hold": return "hold position";
    case "nudge": return `move ${c.dir}`;
    case "patrol": return "patrol";
    case "move": return `move to ${c.to.type === "pad" ? c.to.name : c.to.type === "point" ? "that spot" : c.to.type}`;
    case "build": case "upgrade": case "sell": return `${c.kind} at ${c.pad}`;
    default: return describeCommand(c);
  }
}

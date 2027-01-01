import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { LEVEL_TEXT } from "../src/game/levels";
import { finish, loadProgress } from "../src/game/progress";
import { Game, rules } from "../src/game/sim";
import { decideOrder } from "../src/voice/decide";
import { RuleDecider } from "../src/voice/rules";
import { splitCommands } from "../src/voice/verbs";

/** An order and the moment, in seconds of game time, it is typed. */
type Script = [at: number, order: string][];

const inOrder = (orders: string[]): Script => orders.map((order, i) => [i, order]);

/** Plays a level the way a player can: by typing, and nothing else. */
async function play(level: number, script: Script) {
  const g = Game.level(level);
  const decider = new RuleDecider();
  const refused: string[] = [];
  const type = async (order: string) => {
    const d = await decideOrder(decider, order, g);
    const out = d.status === "act" && d.command ? g.command(d.command) : { ok: false, message: d.note! };
    if (!out.ok) refused.push(`${order}: ${out.message}`);
  };
  const todo = [...script];
  for (let i = 0; i < 30 * 900 && g.state === "playing"; i++) {
    while (todo.length && todo[0][0] <= g.time) await type(todo.shift()![1]);
    if (g.offer) await type("choose the first");
    g.step(1 / 30);
  }
  return { g, refused };
}

/** One way through each level. */
const WINS: Script[] = [
  inOrder(["build a tower at Alpha", "build a tower at Charlie when you can", "upgrade tower 1 when you can", "build at Echo when you can"]),
  inOrder(["frost tower at Foxtrot", "build a cannon at Alpha", "build at Charlie when you can", "upgrade Alpha when you can", "build a cannon at Bravo when you can"]),
  [
    ...inOrder(["build a tower at Delta", "go to Delta", "upgrade Delta when you can", "build a cannon at Foxtrot when you can", "blast when 4 enemies are close", "rally when 4 enemies are close"]),
    [40, "upgrade Delta when you can"], [41, "upgrade Foxtrot when you can"], [80, "build at Bravo when you can"], [81, "upgrade Foxtrot when you can"],
    [120, "build a cannon at Charlie when you can"], [121, "upgrade Bravo when you can"],
  ],
  [
    ...inOrder(["build a cannon at Foxtrot", "build at Charlie when you can", "upgrade Foxtrot when you can", "go to Delta", "blast when 4 enemies are close", "rally when the boss appears", "upgrade Charlie when you can"]),
    [40, "build a frost tower at Delta when you can"], [60, "upgrade Foxtrot when you can"], [61, "upgrade Charlie when you can"],
    [120, "upgrade Delta when you can"], [150, "build at Bravo when you can"],
  ],
  [
    ...inOrder(["build at Foxtrot when you can", "build at Echo when you can", "upgrade Foxtrot when you can", "upgrade Echo when you can"]),
    [5, "upgrade Foxtrot when you can"], [6, "upgrade Echo when you can"], [9, "build at Delta when you can"],
    [60, "build at Charlie when you can"], [120, "build at Bravo when you can"],
  ],
];

describe("the levels", () => {
  it("has words for every level in the module", () => {
    expect(LEVEL_TEXT).toHaveLength(rules().levels);
  });

  it.each(WINS.map((script, i) => [i + 1, script] as const))("level %i can be won by typed orders alone", async (level, script) => {
    const { g, refused } = await play(level, script);
    expect(refused).toEqual([]);
    expect(g.state).toBe("won");
  });

  it.each([1, 2, 3, 4, 5])("level %i is lost without orders", async (level) => {
    expect((await play(level, [])).g.state).toBe("lost");
  });

  it.each([2, 3, 4, 5])("level %i is not won by building arrows wherever the alphabet leads", async (level) => {
    const pads = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"];
    const { g } = await play(level, inOrder(pads.map((p) => `build at ${p} when you can`)));
    expect(g.state).toBe("lost");
  });

  it("plays the same way twice", async () => {
    const a = await play(4, WINS[3]);
    const b = await play(4, WINS[3]);
    expect([b.g.score, b.g.time, b.g.log]).toEqual([a.g.score, a.g.time, a.g.log]);
  });
});

describe("orders that wait", () => {
  const order = async (g: Game, text: string) => {
    const d = await decideOrder(new RuleDecider(), text, g);
    return d.command ? g.command(d.command) : { ok: false, message: d.note! };
  };
  const run = (g: Game, seconds: number) => { for (let i = 0; i < seconds * 30; i++) g.step(1 / 30); };

  it("are kept until they can be carried out", async () => {
    const g = Game.level(1);
    g.gold = 0;
    expect((await order(g, "build at Alpha when you can")).ok).toBe(true);
    run(g, 3);
    expect(g.towers).toHaveLength(0);
    expect(g.standing).toEqual(["build tower at Alpha as soon as you can"]);
    g.gold = 50;
    run(g, 20);
    expect(g.towerAt("Alpha")).toBeTruthy();
    expect(g.standing).toEqual([]);
  });

  it("are forgotten on stop, and undo takes back the latest", async () => {
    const g = Game.level(1);
    await order(g, "blast when enemies are close");
    await order(g, "rally when the boss appears");
    await order(g, "undo");
    expect(g.standing).toEqual(["blast the enemies around the hero when 3 enemies are close"]);
    await order(g, "stop");
    expect(g.standing).toEqual([]);
  });

  it("keep their comma when a sentence is split", () => {
    expect(splitCommands("when 3 enemies are close, blast")).toHaveLength(1);
  });

  it("say what they can wait for when the condition is not understood", async () => {
    const out = await order(Game.level(1), "blast when the moon is full");
    expect(out.ok).toBe(false);
    expect(out.message).toContain("I can wait for");
  });
});

describe("the hero between orders", () => {
  it("goes after enemies near its post by itself, and stays put when told to hold", () => {
    const moved = (hold: boolean) => {
      const g = Game.level(1);
      if (hold) g.command({ kind: "hold" });
      const post = g.hero.pos;
      let far = 0;
      for (let i = 0; i < 30 * 60; i++) {
        g.step(1 / 30);
        far = Math.max(far, Math.hypot(g.hero.pos.x - post.x, g.hero.pos.y - post.y));
      }
      return far;
    };
    expect(moved(false)).toBeGreaterThan(0.5);
    expect(moved(false)).toBeLessThanOrEqual(2.01);
    expect(moved(true)).toBe(0);
  });
});

describe("no direct control of the hero", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");

  it("has no button that gives an order and nothing to click on the map", () => {
    expect(page).not.toContain("data-cmd");
    expect(main).not.toMatch(/canvas\.addEventListener|data-cmd/);
  });

  it("listens to no key but Escape, Space to talk and P to pause", () => {
    const keys = [...main.matchAll(/e\.(?:key(?:\.toLowerCase\(\))?|code) [!=]== "([^"]+)"/g)].map((m) => m[1]);
    expect([...new Set(keys)].sort()).toEqual(["Escape", "Space", "p"]);
    expect(main).not.toMatch(/gamepad|Arrow(Left|Right|Up|Down)/);
  });

  it("only ever runs pause and speed straight from a control", () => {
    for (const [, kind] of main.matchAll(/press\(\{ kind: ([^}]+)\}/g)) expect(kind).toMatch(/pause|speed/);
  });
});

describe("progress", () => {
  const store = () => {
    const kept = new Map<string, string>();
    return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  };

  it("opens the next level on a win only, and keeps the best score", () => {
    const s = store();
    let p = finish(loadProgress(s), 1, false, 300, s);
    expect(p.unlocked).toBe(1);
    p = finish(p, 1, true, 900, s);
    p = finish(p, 1, true, 500, s);
    expect(loadProgress(s)).toEqual({ unlocked: 2, best: { 1: 900 } });
  });

  it("starts over when the store holds nonsense", () => {
    expect(loadProgress({ getItem: () => "{" })).toEqual({ unlocked: 1, best: {} });
  });
});

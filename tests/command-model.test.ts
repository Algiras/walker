import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { generateMap } from "../src/game/map";
import { Game } from "../src/game/sim";
import { ModelDecider } from "../src/voice/command-model/decider";
import { loadModel } from "../src/voice/command-model/infer";
import { RuleDecider } from "../src/voice/rules";

const file = (f: string) => new Uint8Array(readFileSync(new URL(`../src/voice/command-model/${f}`, import.meta.url)));
let model: ModelDecider;
beforeAll(async () => { model = new ModelDecider(await loadModel(file("model.bin"), file("commands.wasm"))); });

describe("the order model", () => {
  const game = () => { const g = new Game(generateMap(7)); g.gold = 500; return g; };

  it("builds when told to put a tower up on an empty pad", async () => {
    expect((await model.decide("put up an archer tower on bravo", game())).command).toMatchObject({ kind: "build", pad: "Bravo" });
  });

  it("explains, and does not spend gold, when that pad is taken", async () => {
    const g = game();
    g.addTower("Bravo");
    const d = await model.decide("put up an archer tower on bravo", g);
    expect(d.command).toBeNull();
    expect(d.note).not.toContain("undefined");
  });

  it("does nothing for a sentence that is not an order, and neither do the keywords", async () => {
    for (const decider of [model, new RuleDecider()]) expect((await decider.decide("make me a sandwich", game())).command, decider.name).toBeNull();
  });
});

import { Command } from "../game/commands";
import { Game } from "../game/sim";
import { BUILD, normalize, UPGRADE } from "./verbs";

/**
 * Catches a decision that spends the player's gold on something other than what they literally said.
 * "build at Charlie" must not quietly become an upgrade, and "upgrade Charlie" must not quietly become a build.
 */
export function mismatch(text: string, c: Command | null, g: Game): string | null {
  if (!c) return null;
  const s = normalize(text);
  if (c.kind === "upgrade" && BUILD.test(s) && !UPGRADE.test(s)) {
const tower = g.towerAt(c.pad);
    return tower ? `Pad ${c.pad} already has tower ${tower.id}. Say "upgrade tower ${tower.id}" to upgrade it.` : `Say "build at ${c.pad}" to build a tower there.`;
  }
  if (c.kind === "build" && UPGRADE.test(s) && !BUILD.test(s)) {
    return `There is no tower at ${c.pad} yet. Say "build at ${c.pad}" to build one.`;
  }
  return null;
}

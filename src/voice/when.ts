import { Command, When } from "../game/commands";
import { CONDITIONAL, UPGRADE } from "./verbs";

const LEAD = "\\b(?:when(?:ever)?|once|if|as soon as|after)\\b";
const COUNT: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, "a few": 3, several: 4, many: 5 };

const CLAUSES: [When, RegExp][] = [
  ["near", new RegExp(`${LEAD} (?:(\\d+|${Object.keys(COUNT).join("|")}) )?(?:of )?(?:the )?(?:enemies|enemy|they|monsters?)(?: are| is| get| gets| come| comes|'re)? (?:close|near|in reach|in range|around(?: me| you| the hero)?)(?: by)?\\b`)],
  ["boss", new RegExp(`${LEAD} (?:the |a )?boss (?:comes|appears|shows up|arrives|is (?:here|out|on the field))\\b`)],
  ["clear", new RegExp(`${LEAD} (?:(?:the )?(?:field|path) is clear|it(?:'s| is) clear|(?:the |this )?wave is (?:over|done|cleared|dead)|they(?:'re| are) (?:all )?(?:dead|gone))\\b`)],
  ["able", new RegExp(`${LEAD} (?:(?:you|we|i) )?(?:can(?: afford(?: it| one| that)?)?|have (?:enough |the )?(?:gold|money)|there(?:'s| is) (?:enough )?gold|it(?:'s| is) (?:ready|possible|recharged|affordable)|ready|possible|able|affordable)\\b`)],
];

export interface Condition { when: When; count?: number; rest: string }

/** Splits "blast when three enemies are close" into its condition and what is to be done. */
export function condition(text: string): Condition | null {
  const s = text.toLowerCase().replace(/’/g, "'");
  for (const [when, re] of CLAUSES) {
    const m = s.match(re);
    if (!m) continue;
    const rest = s.replace(m[0], " ").replace(/^[\s,.]+|[\s,.!]+$/g, "").replace(/\s+/g, " ");
    return { when, count: when === "near" ? COUNT[m[1]] ?? (Number(m[1]) || 3) : undefined, rest };
  }
  return null;
}

export const CONDITION_HELP = "I can wait for: enough gold (“when you can”), enemies close, the boss, or a clear field.";

/** "Upgrade Bravo when you can" may be said before the tower exists, so it must not turn into building one. */
export function asUpgrade(c: Command | null, rest: string): Command | null {
  return c?.kind === "build" && UPGRADE.test(rest) ? { kind: "upgrade", pad: c.pad } : c;
}

export const isConditional = (text: string) => CONDITIONAL.test(text);

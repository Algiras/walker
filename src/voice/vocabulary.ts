/** The keyword parser only acts on a sentence made entirely of words an order is made of: "make me a sandwich" is not one. */
import { PAD_NAMES } from "../game/map";
import { mentions } from "./fuzzy";

const words = (list: string) => list.split(" ");

const KNOWN = new Set([
  // Verbs.
  ...words("go goto move walk head run retreat return fall back get come patrol patrolling sweep build place construct put create upgrade improve strengthen reinforce make add defend protect cover"),
  ...words("attack kill shoot fight target focus hit engage engaging stop end quit cancel abort hold stay wait halt freeze sell scrap demolish dismantle remove delete refund destroy tear take down knock pull bulldoze rid cell sale sail"),
  ...words("pause resume unpause continue faster speed slower slow undo revert rollback roll never mind nevermind oops again repeat redo blast airstrike strike nova rally overcharge battle war cry choose pick select preview scout intel call send reach"),
  // Things, places and which one.
  ...words("tower towers turret cannon cannons canon mortar splash frost ice icy cryo arrow arrows archer archers pad slot number enemy enemies monster monsters creep creeps target boss one ones guy tank"),
  ...words("base home spawn entrance start left right up north south east west top bottom middle center centre area side path road defense defence defenses defences gold game wave waves perk option"),
  ...words("nearest closest strongest strong big biggest tough heavy weakest weak small smallest low health first last rear slowest trailing lead leading front furthest second third fourth fifth sixth seventh eighth ninth tenth"),
  ...words("two three four five six seven eight nine ten eleven twelve won too for bounty shrapnel permafrost veteran tactician masons sharper"),
  // The words around them.
  ...words("a an the this that these those it its them they all of to too at on in off from into with near by and then now please thanks thank okay ok alright yes hey um uh er hero soldier can could would you your we our us i me my want need more another some something anything same time normal double stronger better most least"),
  ...words("where is are was be being am do does what s whats next coming over there here out new right just quickly quick bit little few steps tiles position back forth along early them before they reach under pressure let lets should when while"),
]);

const PERK_WORDS = /^(hero|arrows|bounty|shrapnel|permafrost|masons|tactician|veteran)$/;

export function isOrder(text: string): boolean {
  const said = text.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ");
  return said.every((w, i) => KNOWN.has(w) || PERK_WORDS.test(w) || /^\d+(st|nd|rd|th)?$/.test(w) || PAD_NAMES.some((p) => mentions(i ? [said[i - 1], w] : [w], p)));
}

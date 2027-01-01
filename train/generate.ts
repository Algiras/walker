/** Writes the training orders, made from rules with typos and mishearings added. Nothing from eval/ or train/dev.txt is ever written out. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mulberry32 } from "../src/game/rng";
import { PADS, read } from "../src/voice/command-model/text";

const SEED = 1234;
const PER_LABEL = 6000;
const r = mulberry32(SEED);
const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
const chance = (p: number) => r() < p;

const NUM = ["one", "two", "three", "four", "five", "six", "seven", "eight", "1", "2", "3", "4", "5", "6", "7", "8"];
const SLOTS: Record<string, () => string> = {
  P: () => { const p = pick(PADS); return chance(0.55) ? p : chance(0.5) ? `${pick(["tower", "pad", "tower number", "pad number", "slot", "number"])} ${pick(NUM)}` : chance(0.5) ? `the ${p} ${pick(["tower", "pad", "slot"])}` : `${pick(["pad", "the tower at", "tower at", "the one at"])} ${p}`; },
  N: () => pick(NUM),
  ORD: () => pick(["second", "third", "fourth", "fifth", "2nd", "3rd"]),
  IT: () => pick(["it", "that", "that one", "that tower", "this one", "the last one", "the last tower", "the same one"]),
  T: () => pick(["tower", "tower", "tower", "turret", "gun", "cannon", "frost tower", "cannon tower", "arrow tower"]),
  E: () => pick(["enemy", "enemy", "one", "monster", "creep", "guy", "target", "creature"]),
  ES: () => pick(["enemies", "monsters", "creeps", "guys", "them"]),
  AREA: () => pick(["left", "right", "top", "bottom", "middle", "center"]),
  PLACE: () => pick(["base", "spawn", "entrance", "the base", "the spawn"]),
  DIR: () => pick(["left", "right", "up", "down", "north", "south", "east", "west"]),
};

/** {a|b} picks one, {a|} is optional, <X> is a slot. */
function expand(t: string): string {
  let s = t;
  while (/\{[^{}]*\}/.test(s)) s = s.replace(/\{([^{}]*)\}/g, (_, body: string) => pick(body.split("|")));
  return s.replace(/<([A-Z]+)>/g, (_, k: string) => SLOTS[k]()).replace(/\s+/g, " ").trim();
}

const THE_E = "{the|that|} {enemy|one|monster|creep|guy}";
const GRAMMAR: Record<string, string[]> = {
  build: [
    "{build|place|construct|put|create|add|make|set|drop|deploy|position|start} {a|another|one|a new|} <T> {at|on|to|in|} <P>",
    "{build|place|construct|put|create} {at|on|} <P>", "{new|} <T> {at|on|} <P>", "<P> {needs|wants|should get|could use} {a|another} <T>",
    "{i want|i need|we need|give me|get me} a <T> {at|on} <P>", "<P> <T> {please|}", "{a|} <T> {for|goes on} <P>",
    "{build|put|place|add} {a|} <T> {near|by|close to|next to} <PLACE>", "{build|put|place|add|set} {a|} <T> {on|at|to} the <AREA> {side|area|}",
    "{put|build} {one|a <T>} where the <ES> are", "{fill|occupy} <P> with a <T>", "{cannon|frost|arrow} {at|on|} <P>", "<T> {on|at} <P>", "{build|put|place} {a <T>|one|} {there|over there}",
    "{can we|lets} have a <T> {at|on|over at} <P>", "{arrange|order|establish} a <T> {at|on} <P>",
  ],
  upgrade: [
    "{upgrade|improve|strengthen|reinforce|enhance|power up|update} <P>", "{upgrade|improve|strengthen|reinforce} {the|} <T> {at|on} <P>",
    "make <P> {stronger|better|more powerful|deadlier|shoot harder|do more damage}", "<P> {needs|should get|could use|wants} {an upgrade|upgrading|to be stronger|more power|more damage|more range}",
    "{upgrade|upgrading} <P> {please|now|again|}", "{give|add} <P> {an upgrade|a level|more power}", "{one more|another} level {on|for} <P>",
    "{i want|id like} <P> {stronger|upgraded|improved}", "{invest in|spend gold on|put money into} <P>", "{take|raise|bring} <P> up a level", "{power|tune} up <P>", "{upgrade|improve|strengthen|reinforce|enhance} <IT> {again|}", "make <IT> {stronger|better}",
  ],
  sell: [
    "{sell|scrap|demolish|dismantle|remove|delete|refund|destroy|bulldoze|recycle|dump|scrub} <P>", "{sell|remove|scrap|delete} {the|} <T> {at|on} <P>",
    "{get rid of|tear down|take down|knock down|pull down} <P>", "{i want|i need} <P> {gone|sold|removed}", "{sell|remove|scrap|delete|demolish} <IT>", "{get rid of|tear down} <IT>",
    "we dont need <P> {anymore|now|any longer}", "{give me|i want} {the|my} {gold|money} back {for|from} <P>", "{trade in|abandon|get money for|clear} <P>",
    "turn <P> {back into|into} {gold|money}", "<P> has to {go|be removed}", "i no longer {want|need} <P>",
  ],
  defend: [
    "{we need|i need|we could use|get|give me} more {defense|defence|towers|protection|firepower|cover}", "more {defense|defence|towers} {please|now|}",
    "{defend|protect|guard|cover|secure|fortify|shield|block|support|help} {the|our} {base|spawn|entrance|home|headquarters|<AREA> side}",
    "{strengthen|reinforce|boost|improve} {our|the} {defenses|defences|defense|towers}", "make {the|our} towers {stronger|better}",
    "{build|add|make} {another|a|} {tower|something|defence} {anywhere|somewhere|wherever|}", "{upgrade|improve} {a tower|something|anything}",
    "{you choose|your choice|you decide|pick a spot} {and|} {build|upgrade|for the next tower|}", "{we are|were} {losing|getting overrun|too weak|under pressure|in trouble} {help|do something|}",
    "{spend|use|invest} {the|our|some} {gold|money} {on|to} {towers|defense|defend}", "{stop|catch|slow down} them {early|at the spawn|before they reach the base|}", "{do something|help} about {the|our} {defense|defence}",
    "{they are|theyre} getting {through|past|close to the base}", "{we need|add} more {guns|turrets}", "{the towers|our towers|our defence} {are|is} {weak|thin|not enough}",
  ],
  move: [
    "{go|move|walk|head|run|travel|dash|hurry|march|proceed|advance|jog|sprint} {to|over to|towards|back to|} <P>", "{go|move|walk|head|run|return|retreat|fall back|come back|get back} {to|} <PLACE>",
    "{go|come|get} home", "{retreat|fall back|pull back|come back}", "{i want you|hero you should be|be} {at|near|by|next to} <P>", "{go and stand|stand|wait over|station yourself} {at|by|near} <P>",
    "{come|get over|get down} to <P>", "{meet me|join me} at {<P>|<PLACE>}", "to <P> {now|quickly|please|}", "{visit|approach|reach} <P>",
    "{go|walk} {where|to where} {the enemies|they|the monsters} {come from|appear|enter}", "{take|hold|man} {a|your} position {at|by|near} <P>", "{head|go|walk} {there|over there}",
  ],
  nudge: [
    "{go|move|walk|head|step|slide|drift|shift|inch|edge|hop} {a bit|a little|slightly|} {to the|} <DIR>", "<DIR> {a bit|a little|a few steps|a few tiles|}",
    "{go|move|walk} <DIR>{wards|} {a bit|some|}", "{a few|couple of} {steps|tiles} {to the|} <DIR>", "{further|more} <DIR> {please|}", "{go|move} a {bit|little} <DIR>",
  ],
  patrol: [
    "patrol {the|} {path|road|route|track|trail|line|}", "{start|begin|keep|go on|resume} {patrolling|patrol}", "{sweep|scout|watch|guard|cover} the {path|road|route|trail}",
    "{walk|march|go} {back and forth|to and fro|up and down|from one end to the other} {along the {path|road}|}", "{do|make|go on} {your|a} {patrol|rounds}",
    "{keep|continue} {walking|marching|moving} {along|up and down} the {path|road|route}", "{guard|watch} the {whole|entire} {path|route} {by walking it|}",
  ],
  attack_nearest: [
    "{attack|kill|shoot|fight|hit|target|engage|focus|focus on|strike|fire at|aim at|slay} {the|} {nearest|closest} {<E>|}", "{attack|fight|shoot|kill|engage} {the <ES>|<ES>|}",
    "{attack|kill|hit} {whoever|whatever|the one} {is|} {near|beside|next to|close to} you", "{start|begin} {attacking|fighting|shooting}", "{fight|charge|get them|get em|to battle|open fire}",
    "{shoot|hit} anything {near|close to} you", "{nearest|closest} <E> {first|now|please|}",
  ],
  attack_strongest: [
    "{attack|kill|shoot|target|engage|focus|focus on|hit|destroy|aim at|fire at|bring down|concentrate on} {the|} {strongest|biggest|toughest|largest|heaviest|hardest|healthiest} {<E>|}",
    "{attack|kill|shoot|target|focus|hit} the {tank|heavy|big one|strong one|big guy|brute|boss|giant}", "{the|} {strongest|biggest|toughest} {<E>|} {first|now|is your priority}",
    "{go for|handle} the {big|huge|armoured|armored|massive} <E>", "{attack|kill} {the one|whoever has} {with|} the most {health|hp|life}",
  ],
  attack_weakest: [
    "{attack|kill|shoot|target|engage|focus|focus on|hit|destroy|finish|clean up} {the|} {weakest|smallest|frailest} {<E>|}",
    "{attack|kill|shoot|finish|hit} the {weak|injured|hurt|wounded|damaged|almost dead|dying|low health} <E>", "{the|} weakest {<E>|} {first|now|}",
    "{attack|kill} {the one|whoever has} {with|} the {least|lowest} {health|hp|life}", "{finish|kill} {the one|whoever} {that|who} is {nearly|almost} {dead|down}",
  ],
  attack_first: [
    "{attack|kill|shoot|target|engage|focus|focus on|hit} {the|} {first|lead|leading|front|frontmost|foremost} {<E>|}",
    "{attack|kill|shoot|stop|hit} {the leader|the front one|the one in front|the one furthest ahead|whoever is leading}",
    "{attack|kill|stop|shoot} {the one|whoever is|the <E>} {closest to|nearest|nearest to|almost at|about to reach} {the|our} {base|gate|home}", "go for the {leader|front runner}",
  ],
  attack_last: [
    "{attack|kill|shoot|target|engage|focus|focus on|hit} {the|} {last|rear|trailing|hindmost|slowest} {<E>|}",
    "{attack|kill|shoot|hit|catch|get} the {one|<E>} {at the back|at the rear|in the back|behind|lagging|trailing behind|furthest back}", "{the|} last <E> {first|now|}", "{deal with|get|catch} the {slowpoke|laggard}",
  ],
  attack_pick: [
    "{attack|kill|shoot|target|engage|focus|focus on|hit|destroy|eliminate|aim at|fire at} {enemy|monster|creep|target|enemy number|number} <N>",
    "{enemy|monster|enemy number} <N> {first|now|is yours|has to die|}", "{go for|get|finish|remove} enemy <N>",
    "{attack|kill|shoot|target|hit|eliminate} the <ORD> {enemy|one|guy|monster}", "the <ORD> {enemy|one} {from the front|in line|}",
    "{i want|} {enemy|monster} <N> {dead|down|gone}",
  ],
  hold: [
    "{stop|halt|wait|hold|stay|freeze|cease}", "{stop|halt|stay|wait|hold|remain} {right|} {there|here|where you are|position|put|still|your ground}",
    "{stop|quit|cease|end|cancel|abort} {moving|walking|attacking|fighting|shooting|patrolling|the patrol|the attack|what you are doing}",
    "{dont|do not} {move|go anywhere|budge}", "{stand|sit} {still|tight|by|fast}", "{thats|that is} enough {stop|}", "{hold on|hang on} {hero|soldier}", "{relax|rest|chill|idle} {there|for now|}",
  ],
  undo: [
    "{undo|revert|rollback|roll back|reverse} {that|it|the last one|the last order|the last action|my last command|}", "{take|bring} that back",
    "cancel {that|it|the last one|the last order|my order}", "{never mind|nevermind|oops|my mistake} {undo|}", "that was {a mistake|wrong|an accident} {undo|reverse it|take it back|}",
    "{go|put it|put things} back {to how|to the way} {it was|they were} {before|}", "{forget|ignore} {that|my last order}", "i did not {want|mean} that", "restore the {previous|last} state",
  ],
  repeat: [
    "{repeat|redo|again|once more|one more time|same again}", "{do|run|perform|carry out} {that|it|the last order|the same} {again|once more|one more time|a second time|twice}",
    "{repeat|redo} {that|it|the last command|the last order}", "{same|the same} {as before|thing|order}", "{another|one more} {of those|of the same|go}", "once again {please|}",
  ],
  pause: [
    "pause {the|} {game|match|action|}", "{pause|stop|suspend|interrupt} the {game|match|action|clock} {for a moment|for a sec|please|}",
    "{i need|give me} a {break|pause|minute|moment} {from the game|}", "{time out|timeout|pause it|hold the game|stop time|stop the world}", "{can you|please} pause",
  ],
  resume: [
    "{resume|unpause|continue} {the|} {game|match|action|}", "{resume|continue|restart|start} {playing|the game again|the action}", "{back|return} to the {game|action|match|fight}",
    "{lets|we can} {continue|resume|go on|get going|play on} {now|again|}", "{start|run} the {game|clock} {up|} again", "{im|i am|we are} {back|ready to continue}",
  ],
  fast: [
    "speed {up|it up|the game up|things up}", "{faster|go faster|much faster|double speed|double time|fast mode|turbo|quicker}", "{accelerate|hurry up the game|quicken the pace|increase the speed}",
    "make {it|the game|time} {go|run|pass|move} {faster|quicker}", "{this|the game} is {too slow|sluggish|boring hurry it}", "{play|run} at {double|twice the} speed",
  ],
  slow: [
    "slow {down|it down|the game down|things down}", "{slower|go slower|normal speed|regular speed|single speed}", "{decelerate|reduce the speed|calm the pace}",
    "{back|return} to {normal|regular|usual} {speed|pace}", "{this|the game} is {too fast|too quick|too rapid}", "make {it|the game} {go|run} slower", "not so fast",
  ],
  nextwave: [
    "{next|new} wave {please|now|}", "{call|send|start|launch|summon|release|spawn|trigger} {the|in the|} {next|new} {wave|group|batch|round}",
    "{call|send} {the wave|a wave|wave|them} {early|now|in}", "{let|have} the {next|following} {wave|round} {come|begin|start}", "{bring on|give me} the next {wave|round}", "{i am|im|we are} ready {for the next wave|send them|}", "{start|begin} the next {round|wave}",
  ],
  preview: [
    "{preview|scout|show|check|reveal} {the|} {next|coming|upcoming|following} {wave|enemies|round}", "{whats|what is} {next|coming|coming next|after this|the next wave}", "{preview|scout ahead|scout}",
    "what {is in|does} the next wave {have|bring|}", "what should i expect {next|}", "{tell|show} me {whats|what is} coming", "which enemies are {next|coming}", "look ahead {at the next wave|}",
  ],
  blast: [
    "{blast|airstrike|air strike|bomb|nuke|explosion}", "{use|fire|launch|activate|trigger|do} {the|a|your} {blast|airstrike|air strike|bomb|special attack|shockwave}", "{strike|blast} {now|them|the enemies}",
    "{blow|bomb} them {up|}", "{drop|throw} a {bomb|grenade} {on them|}", "call {in|} {a|an|the} {strike|air strike|bombardment}",
  ],
  rally: [
    "rally {the towers|our towers|now|}", "overcharge {the towers|our towers|everything|}", "{battle|war} cry", "{use|activate|do|trigger} {the|your} {rally|battle cry|overcharge}",
    "{inspire|cheer up|motivate|energise|energize|pump up} the towers", "towers {fire|shoot} faster", "{give|grant} the towers a {surge|morale boost|speed boost}", "{everyone|all towers} {fire|shoot} {faster|rapidly} {now|}",
  ],
  choose: [
    "{choose|pick|take|select} {the|} {first|second|third} {one|option|perk|upgrade|card|}", "{choose|pick|take|select} {option|number|perk|} {one|two|three|1|2|3}",
    "{the|} {first|second|third} {option|perk|card|offer} {please|}", "i will take {the|} {first|second|third|number two|option three}", "option {one|two|three}",
    "{choose|pick|take|select|i want|give me} {the|} {bounty|shrapnel|permafrost|masons|tactician|sharper arrows|veteran hero}", "{bounty|shrapnel|permafrost|masons|tactician|sharper arrows|veteran hero} {please|}",
  ],
};

const OPENERS = ["", "", "", "", "", "please ", "can you ", "could you ", "okay ", "ok ", "so ", "um ", "uh ", "hey ", "hero ", "now ", "alright ", "right ", "lets ", "i want you to ", "you need to ", "go ahead and ", "would you ", "we should ", "yeah ", "well ", "hmm ", "just ", "quick ", "hey hero ", "do me a favour and ", "when you get a chance ", "first ", "soldier "];
const CLOSERS = ["", "", "", "", "", "", " please", " now", " quickly", " right now", " thanks", " hero", " for me", " okay", " man", " i think", " i guess"];

const CHATTER_BITS = {
  who: ["i", "we", "you", "my brother", "my boss", "she", "he", "they", "mum", "the kids", "the dog", "somebody", "nobody", "my friend", "the neighbour"],
  did: ["went to", "forgot about", "was talking about", "really liked", "cannot find", "broke", "bought", "sold", "built", "watched", "heard about", "is looking for", "complained about", "paid for", "cleaned", "ordered", "lost", "attacked", "moved", "paused", "stopped by"],
  what: ["the car", "a new house", "dinner", "that movie", "the meeting", "my phone", "the garden", "a tower in paris", "the history of defence", "some coffee", "the bus", "a birthday present", "the homework", "the bridge", "the report", "the football match", "the laundry", "a holiday", "the printer", "a pizza", "the enemy of progress"],
  when: ["", "yesterday", "this morning", "last week", "after lunch", "tomorrow", "on friday", "at noon", "again", "for hours"],
};
const TALK = [
  "{hello|hi|hey there|good morning|good evening|goodbye|bye|see you}", "{thank you|thanks|thanks a lot|thank you very much|thanks for watching|please subscribe}", "{um|uh|hmm|mm|mhm|ah|oh|huh|er}", "{okay|ok|yeah|yes|no|nope|sure|fine|right|wow|cool|nice|great|damn|oh no|oh my god}",
  "{what|how} a {nice|lovely|terrible|long|strange} {day|morning|evening|song|game}", "{this|that|the} {game|music|weather|food|soup|show} is {so|really|pretty|too} {good|bad|loud|funny|cold|hot|strong|weird}",
  "{can|do|did|will|would} you {hear me|see that|know|remember|think so|like it}", "{what|who|when|where|why|how} {is|was|are} {this|that|it|you|they}", "how much {is|does|are} {a|the} {tower|thing|game|ticket|coffee} {cost|}",
  "{i|we} {think|guess|suppose|hope|bet} {so|not|it will rain|that is right|she is late}", "{let me|i will|i should|i have to|i need to|dont forget to} {think|go|call|eat|sleep|leave|check my email|feed the cat|take out the trash|water the plants|finish work|answer the door}",
  "{have you|did you|can you} {seen|find|close|open|pass|bring} {the|my} {window|door|keys|glasses|remote|salt|charger|bag}", "{turn|switch} {on|off|up|down} the {light|tv|music|heating|radio}",
  "{i am|im|we are|she is|he is} {so|very|a bit|} {tired|hungry|bored|happy|busy|late|confused|not sure}", "{so anyway|you know|as i was saying|to be honest|by the way|i mean|like i said} {it was|he said|we were|the thing is|}",
  "{that|it} was {close|funny|amazing|awful|a great ending|not what i expected}", "{we are|im} {building|painting|selling|fixing} {a|the|our} {deck|house|fence|car|kitchen|shed} {at home|this summer|}", "{lets|we should} {go to|get|have|order} {lunch|dinner|coffee|a taxi|food|the cinema}",
  "{remind me to|i need to} {call|text|email|pick up} {mum|dad|john|the kids|the parcel} {later|at four|tomorrow|}", "{purple|green|lazy|noisy} {monkey|elephant|window|banana|keyboard} {dishwasher|umbrella|sandwich|volcano}", "{asdf|qwerty|blah|la|na|doo} {jkl|blah|la|da|doo} {something|}", "{subtitles|captions} by {the community|volunteers}",
  "{the one|that thing|the other one|the stuff} {over there|by the thing|from before|you know}", "{do|handle|fix|sort out} {the other|that|some} {stuff|thing|things}", "{the|a|} {tower|base|wave|gold|enemy|hero|path}", "{the|} {the|a|and|of|to} {the|a|and|of|to} {the|a|}", "{you|me|it|he|she|and|but|the}",
];

function chatter(vocab: string[], commands: () => string): string {
  const k = r();
  if (k < 0.34) return expand(pick(TALK));
  if (k < 0.55) { const b = CHATTER_BITS; return [pick(b.who), pick(b.did), pick(b.what), pick(b.when)].join(" ").trim(); }
  if (k < 0.7) return Array.from({ length: 1 + Math.floor(r() * 7) }, () => pick(vocab)).join(" ");
  // Orders that must not be carried out as spoken: they are forbidden, conditional, hypothetical or reported.
  const c = commands();
  if (k < 0.8) return `${pick(["dont", "do not", "please dont", "never", "you must not", "no need to", "do not ever", "whatever happens dont"])} ${c}`;
  if (k < 0.92) {
    const cond = `${pick(["when", "once", "if", "as soon as", "after", "before", "until", "unless"])} ${pick(["they get close", "they reach the base", "the wave is over", "we have enough gold", "you can afford it", "things get bad", "i say so", "the next wave starts", "it is safe", "the big one appears", "the gap is close", "the timer ends"])}`;
    return chance(0.5) ? `${c} ${cond}` : `${cond} ${c}`;
  }
  return `${pick(["he told me to", "should i", "what happens if i", "why would anyone", "i was going to", "she asked whether to", "how do i", "in the film they"])} ${c}`;
}

const NEIGHBOURS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
function typo(word: string): string {
  if (word.length < 3) return word;
  const i = Math.floor(r() * (word.length - 1));
  const k = r();
  if (k < 0.3) return word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2);
  if (k < 0.6) return word.slice(0, i) + word.slice(i + 1);
  if (k < 0.75) return word.slice(0, i) + word[i] + word.slice(i);
  const row = NEIGHBOURS.find((n) => n.includes(word[i]));
  return row ? word.slice(0, i) + row[Math.max(0, row.indexOf(word[i]) + (chance(0.5) ? 1 : -1))] + word.slice(i + 1) : word;
}

const MISHEARD: Record<string, string[]> = {
  attack: ["a tack", "a pack", "attacked"], build: ["bill", "built", "billed", "bilt"], sell: ["cell", "sail", "sale"], tower: ["towel", "tawer", "power"], patrol: ["petrol", "patrolled"],
  upgrade: ["up grade", "upgraded", "up great"], pause: ["paws", "pours", "pores"], wave: ["waive", "waif", "wafe"], next: ["nex", "text"], undo: ["on do", "and do", "un do"], weakest: ["we kissed", "weekest"],
  go: ["goal", "gold", "no go"], hold: ["whole", "old"], speed: ["speed of", "spit"], the: ["da", "teh"], to: ["too", "two"],
};

function noisy(s: string): string {
  let w = s.split(" ");
  if (chance(0.1)) w = w.map((x) => (MISHEARD[x] && chance(0.6) ? pick(MISHEARD[x]) : x));
  if (chance(0.22)) { const i = Math.floor(r() * w.length); w[i] = typo(w[i]); if (chance(0.25)) { const j = Math.floor(r() * w.length); w[j] = typo(w[j]); } }
  if (chance(0.04)) { const i = Math.floor(r() * w.length); w.splice(i, 0, chance(0.5) ? w[i] : pick(["um", "uh", "like", "a"])); }
  return w.join(" ");
}

const here = (p: string) => new URL(p, import.meta.url);
/** Every sentence of the evaluation and development sets, as the model would read it. */
const held = new Set<string>();
for (const [file, field] of [["../eval/cases.txt", 3], ["../eval/cases-spoken.txt", 3], ["../eval/cases-new.txt", 3], ["../eval/cases-nonsense.txt", 3], ["dev.txt", 1]] as const) {
  for (const line of readFileSync(here(file), "utf8").split("\n")) {
    if (line && !line.startsWith("#")) held.add(read(line.split("~")[field]).delex);
  }
}

// Common English words, from the vocabulary of minishlab/potion-base-8M (MIT).
const vocab = readFileSync(here("words.txt"), "utf8").split(/\s+/).filter(Boolean);
const labels = [...Object.keys(GRAMMAR), "none"];
const plain = (label: string) => expand(pick(GRAMMAR[label]));
const anyCommand = () => plain(pick(Object.keys(GRAMMAR)));
const seen = new Set<string>();
const out: string[] = [];
labels.forEach((label, y) => {
  const want = label === "none" ? PER_LABEL * 5 : PER_LABEL;
  let made = 0;
  for (let tries = 0; made < want && tries < want * 12; tries++) {
    const core = label === "none" ? chatter(vocab, anyCommand) : plain(label);
    const framed = label === "none" ? core : pick(OPENERS) + core + pick(CLOSERS);
    const { delex } = read(noisy(framed));
    if (!delex || held.has(delex) || seen.has(delex)) continue;
    seen.add(delex);
    out.push(`${y}\t${delex}`);
    made++;
  }
});
mkdirSync(here("data/"), { recursive: true });
writeFileSync(here("data/train.tsv"), out.join("\n"));
writeFileSync(here("data/labels.json"), JSON.stringify(labels));
// The evaluation and development sentences, only so that training can record what Python makes of each.
writeFileSync(here("data/check.txt"), [...held].join("\n"));
const dev = readFileSync(here("dev.txt"), "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("~"));
writeFileSync(here("data/dev.tsv"), dev.map(([label, text]) => {
  const y = labels.indexOf(label);
  if (y < 0) throw new Error(`unknown label ${label}`);
  return `${y}\t${read(text).delex}`;
}).join("\n"));
console.log(`${out.length} training orders, ${dev.length} development orders, ${held.size} sentences kept out`);

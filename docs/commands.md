# Actions the game accepts

A command is a small JSON object (`src/game/commands.ts`). **Orders come only from typed text and speech**;
there are no buttons or clicks that give one (pause and ×2 buttons are the only exception).
`game.refusal(command)` returns `null` when it is legal now, or the reason it is not.
Pads are `Alpha` to `Hotel`, numbered 1 to 8 (a map has 6 to 8). A tower has the number of its pad.

| Command | Parameters | Legal when | Example phrases |
| --- | --- | --- | --- |
| `{kind:"build", pad, tower?}` | `tower`: `"cannon"` or `"frost"`; left out means arrow | pad exists and is empty, gold covers it (arrow 50, cannon 70, frost 60) | "build a tower at Alpha", "cannon at Bravo", "put a frost tower near the base", "arrow tower two" |
| `{kind:"upgrade", pad}` | | pad has a tower below level 3, gold covers it | "upgrade tower 2", "reinforce Bravo" |
| `{kind:"sell", pad}` | | pad has a tower | "sell tower 3", "remove Charlie" |
| `{kind:"move", to}` | `to`: `{type:"pad",name}`, `{type:"base"}`, `{type:"spawn"}`, `{type:"point",x,y}` (unused since map clicks were removed) | game running | "go to Delta", "retreat to the base" |
| `{kind:"nudge", dir}` | `left`, `right`, `up`, `down` | game running | "go left", "move north" |
| `{kind:"patrol"}` | | game running | "patrol the path" |
| `{kind:"attack", mode, n?}` | `mode`: `nearest`, `strongest`, `weakest`, `first`, `last`, `number` (`n` = label), `rank` (`n` = place from the front) | enemies on the field, and enemy `n` exists | "attack the strongest", "attack enemy 3", "kill the second one" |
| `{kind:"hold"}` | | game running | "stop", "hold position" |
| `{kind:"blast"}` (new) | | not recharging and an enemy within 2.6 tiles of the hero | "blast", "airstrike", "strike now" |
| `{kind:"rally"}` (new) | | not recharging and a tower within 3.6 tiles of the hero | "rally", "overcharge the towers", "battle cry" |
| `{kind:"choose", slot}` (new) | `slot`: 0, 1 or 2 | an upgrade offer is open (after waves 3, 6, 9, 12) | "choose the first", "pick two", "take option three", "choose bounty" |
| `{kind:"preview"}` (new) | | a wave is still to come | "what's next", "preview", "scout the next wave" |
| `{kind:"nextwave"}` | | the current wave has finished arriving and waves remain | "next wave", "call the wave" |
| `{kind:"when", when, count?, then}` (new) | `when`: `able`, `near` (`count` enemies, default 3), `boss`, `clear`; `then`: any command above | game running and, for a pad, the pad exists | "build at Bravo when you can", "blast when 3 enemies are close", "rally when the boss appears", "call the next wave when the field is clear" |
| `{kind:"pause"}` / `{kind:"resume"}` | | not already paused / paused | "pause", "resume" |
| `{kind:"speed", fast}` | `true` or `false` | game running | "speed up", "normal speed" |
| `{kind:"undo"}` | | there is an order, build, upgrade or sale to take back. Abilities and choices cannot be undone | "undo", "take that back" |
| `{kind:"repeat"}` | | there was an earlier command | "do that again" |

A waiting order is read by keywords (`src/voice/when.ts`): the condition is cut out and the rest is parsed as a
normal order (keyword parser first, then the model). `near`/`boss`/`clear` orders run once their moment comes; a
waiting `blast` or `rally` stays and fires again; the others run once. "stop" forgets all waiting orders, "undo"
takes back the latest. Up to six are kept.

Between orders the hero decides for itself: it goes after enemies within 3.6 tiles of where it was last sent, no
further than 2 tiles from there. "stop" / "hold" turns that off until the next order.

After a win or a loss only pause and resume are accepted.

Upgrade offer perks (three of these at a time): `Sharper arrows`, `Shrapnel`, `Permafrost`, `Bounty`, `Veteran hero`, `Tactician`, `Masons` (repairs the base).

## Where a model plugs in

- `Decider` (`src/voice/decide.ts`): `decide(text, game)` returns a `Decision` with `command`, `confidence`,
  `status` and `ranked`, the legal actions it considered, best first, each with a confidence.
- `PickFn` (same file): `({utterance, context, options}) => probabilities`. `options` are the legal actions for this
  state and these words, each with a `key` and a description. A model that can score options only needs this.

The tower type (cannon, frost, arrow) is read from the words after the action is picked, so a model only has to
choose the pad: build options stay one per pad.

## World state given to the model

`context` is `game.summary()`: wave, gold and tower costs, base health, towers (number, pad, kind if not arrow,
level), enemy counts by kind (`grunt`, `fast`, `tank`, `swarm`, `boss`), what the hero is doing (including
"on its own, engaging enemy N"), paused, double speed, a waiting upgrade choice, waiting orders, and the last command.
Pad positions are in each option's description.

## Levels

Five levels (`blood/levels.blood`, words in `src/game/levels.ts`) and free play. The decision interface does not
depend on them.

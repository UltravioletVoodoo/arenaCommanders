# Design decisions

Living record of decisions that constrain the code. Each entry names the
decision, the reasoning, and what it implies. Rules questions still awaiting a
ruling are tracked in `rules-questions.md`.

## D1 — Board geometry (confirmed)

The arena is 24 flat-top hexes in five vertical columns (4/5/6/5/4). Every hex
prints its number twice, rotated 180°, so both generals can read it. Column C
sits half a hex higher than B and D; B and D sit half a hex higher than A and E.

```
col:    A    B    C    D    E
        21   16   10    5    1
        22   17   11    6    2
        23   18   12    7    3
        24   19   13    8    4
             20   14    9
                  15
```

Player 1 deploys on 5, 10, 11, 16. Player 2 deploys on 9, 14, 15, 20, which is
the 180° rotation of Player 1's zone (tile n maps to tile 25 − n).

**Implication:** tiles are addressed internally by doubled coordinates
(`col`, `level`) so every neighbour offset is an integer. Tile numbers survive
in the data model, the event log, and replays, but are hidden from players in
the default UI.

## D2 — Vision is a 120° cone centred on facing

An uninjured soldier sees the tile directly in front of them and one tile to
either side. Vision continues beyond those three tiles in a 120° cone whose
edge rays run through the two flanking tiles. A target on either edge ray is
visible; a tile beyond an edge ray is not. Blinded removes one outer sector,
clipping that side of the cone.

**Implication:** with a tile offset expressed as `u = (√3·dcol, dlevel)`, the
facing vector has length 2 and the target is in the cone iff the dot product
`dot = 3·dcol·fcol + dlevel·flevel` satisfies `dot ≥ 0` and
`dot² ≥ 3·dcol² + dlevel²`. This is exact integer arithmetic, not an angle
comparison, so there is no floating point drift. `sectorsBetween` still
reports both adjoining sectors for a tile on a boundary: internal boundaries
also need both sectors visible after Blinded, and the two sectors are the
"equally direct" lines a ranged attack can use (D75 chooses one at random).

## D3 — Reactions are declared blind

**Timing superseded by D56.** Dodge and Parry are now committed with the orders
at planning time; they are still declared blind to the attacker's d20 and to
whether an attack will come at all. The gamble is only larger.

Dodge and Parry are committed as soon as an attack is declared, before the
attacker's d20. The defender does not see the severity roll first.

**Implication:** reactions stay genuine gambles. Dodge is 75/50/25/0% by
encumbrance; Parry always works but costs item durability. The prompt graph
gets one clean "defender decides" step per attack rather than a roll-then-decide
branch.

## D4 — Information model: open book

Enemy armour, injuries, and held equipment are visible once deployed. The shop
is the only hidden information, and it stops being hidden at deployment.

**Implication:** commit–reveal only has to protect the two orders per soldier.
No fog-of-war UI. The enemy inspector can show live armour protection and
injury grids, which is what makes the degradation system legible.

## D5 — Execution presentation

Auto-play with pause/step. Orders resolve at a readable pace, pausing
automatically on decisions, not on notable events.

**Implication:** the engine's `advance()` boundary is also the animation
boundary. Notable events are highlighted in the event log and indicated by
animations rather than a separate popup; "notable" stays data on the event
log, not a view layer.

## D6 — Order entry

Click a soldier, pick two orders, click a hex for a move destination. Live
previews for range, path, vision cone, and predicted severity against the
target's armour.

**Implication:** the planning UI is board-centric. Every order can be previewed
before it is locked in. Undo/redo during planning is free because planning is
pure.

## D7 — Engine shape: prompt-driven state machine

The engine is not a plain reducer. Resolution stops mid-flow to ask a player a
question: which target, which facing, dodge or parry, which of two orders.

```ts
step(state): { state, events, pending?: Prompt }   // pending.chooser names the player
apply(state, decision): { state, events, pending? }
```

`advance()` runs atomically until it needs a human and emits an event log.
Decisions are validated against `pending`, so illegal actions are impossible by
construction.

**Implication:** the AI is a prompt-answerer, not a special case. The UI is a
renderer of events plus a presenter of prompts. Local vs AI and future online
play share one loop.

## D8 — Determinism and the per-round seed chain

The engine is pure: no `Math.random`, no `Date.now`, no wall-clock, no
floating-point state. All randomness comes from a seeded RNG with a cursor in
the state. The round's coin flips and dice derive from a seed chain
(`seedₙ₊₁ = hash(seedₙ)`), and `seedₙ` is revealed only after both plans are
locked.

**Implication:** replays, saves, reconnect, and shareable match links are all
the same mechanism: the action log. Neither player can predict the activation
order or the dice while writing orders, which preserves the physical game's
tension.

## D9 — Facing changes only as part of a Move order

**Superseded by D53 on when facing is chosen.** The final facing is now
committed with the Move order at planning time rather than picked on arrival.
The order still changes facing at the end of a Move order, and a Move to the
soldier's own tile still resolves as a pure rotation spending the order.

A soldier's orientation changes only at the end of a Move order, when the
soldier picks their final facing on arrival. This holds even when the
destination is the tile the soldier already occupies: a Move order to your own
tile is legal and resolves as a pure rotation, spending the order.

**Implication:** movement validation must accept `destination === origin` and
treat it as zero steps plus a facing choice. There is no free "turn in place"
action, and no rotation at the start or end of an activation. Facing is a
planning resource: to correct it you spend one of your two orders.

## D10 — Movement is a bounded walk, not a shortest path

**Superseded by D52.** Move paths are committed at planning time as the single
shortest path; there is no runtime path choice.

A Move order names a destination tile. At execution the soldier may walk **any
path of up to their movement speed**:

- every step enters an adjacent tile;
- no soldier may be moved through, ally or enemy — everyone blocks;
- a soldier may never end on an occupied tile;
- the path may be circuitous, including moving away from the destination and
  back, as long as the soldier still reaches the destination within their
  budget;
- if the destination is reachable, the soldier must end there; if it is not,
  the soldier must end on a reachable tile at minimum hex distance from the
  destination;
- the final facing is chosen on arrival, and only then.

The path is a **runtime decision** made by the acting player, not part of the
written order. It exists so a player can choose which enemies get an
Opportunity Attack, or thread a route that only one guard can punish.

**Implication:** movement is a bounded walk search over the board minus
occupied tiles, not a single shortest path. The UI needs waypoint-based path
drawing. The whole path is chosen up front (D48) but revealed step by step, so
the defender reacts to each step as it is walked rather than seeing the route
in advance.

## D11 — Armour and attack resolution

The resolution pipeline, in order:

1. d20: 1 miss; 2–7 minor; 8–13 major; 14–19 critical; 20 instant death.
2. A successful Dodge or Parry (declared blind, D3) avoids the blow entirely:
   no injury, no armour damage.
3. A natural 1 is a miss: no injury, no armour damage.
4. A natural 20 kills outright, regardless of armour. Armour does not soften
   it and takes no damage.
5. Deadly upgrades the injury one step against a target wearing no armour.
6. Protection of the matching type reduces severity, floored at none.
   Backstab ignores armour entirely for this step and the next.
7. If the hit type matches the outermost layer's vulnerability, that layer is
   damaged: every protection value −1. This still happens when the injury was
   reduced to none. The attacker may use primary or secondary damage for this
   check; the engine auto-picks whichever damages the armour, since damaging
   enemy armour is never worse.
8. A layer fails after a number of damage events equal to its grade
   (Gambeson 1, Chainmail 2, Full Plate 3) regardless of remaining protection
   values, falls away, stops counting toward weight, and exposes the next
   layer's vulnerability.
9. Brutal: armour or a parry that would have prevented all damage leaves a
   minor injury instead. A Dodge is not affected — it avoided the attack.

**Implication:** the armour table is authoritative wherever the rulebook's
worked examples disagree with it. The engine holds no "unarmored" special
case beyond an empty stack.

## D12 — Injuries

Injuries are a multiset of `(type, severity)` cards per soldier. Death at
**4 minor / 3 major / 2 critical**, checked on every new card. All penalties
are permanent until death except Dazed, which expires after one round and
stops counting toward the death total.

| Injury | Severity | Effect |
|---|---|---|
| Bleeding | minor slashing | starts a bleeding condition; at the end of each of the soldier's own activations (starting with the next one), add one Bleeding card total, until dead or Stop Bleeding |
| Flesh Wound | major slashing | attack miss threshold +7 (1 → 1–8 → 1–15; each stacks) |
| Severed Arm | critical slashing | lose an arm; drop what that arm holds |
| Impaled | minor piercing | encumbrance +1 |
| Blinded | major piercing | lose one outer vision sector at random at the time of injury |
| Punctured Organ | critical piercing | execute only one order per turn; the soldier chooses which at runtime |
| Dazed | minor bludgeoning | swaps the two orders of the soldier's next full activation; expires at the end of that round |
| Broken Leg | major bludgeoning | one leg halves speed (floor); two or more legs set speed to 0 |
| Concussed | critical bludgeoning | no reactions |

**Implication:** Bleeding is a one-card-per-turn clock, not a per-card
snowball: from healthy, four of the soldier's own activations untreated is
death. Stop Bleeding is a reaction and therefore competes with Dodge/Parry for
the one reaction per round. It clears the bleeding condition but the existing
Bleeding cards stay in the multiset and count toward death.

## D13 — Weapon length and reach

- **Lengths** — dagger 0; axe, longsword, warhammer,
  katana, longbow 1; spear 2. A soldier holding two weapons uses the longer.
  Unarmed counts as 0.
- **Reach** is the set of tiles a held melee weapon can attack. Normal melee
  weapons reach adjacent tiles (distance 1). The spear's Reaching property
  makes its reach **exactly 2 tiles** — it cannot attack adjacent targets and
  cannot Opportunity Attack or Pre-Emptive Strike an adjacent enemy.
- **Pre-Emptive Strike** triggers when an enemy moves into a tile in your
  held weapon's reach while your weapon is longer than theirs.
- **Opportunity Attack** triggers when an enemy moves from a tile in your
  reach to a tile outside it. For a spearman this includes an enemy closing
  from distance 2 to 1.

**Implication:** reach is per weapon, not per soldier, and the two reaction
triggers are evaluated per step of a move as the path is revealed.

## D14 — Hands and equipment slots

- **Two hands.** A one-handed weapon or tool uses one; a two-handed weapon
  uses both. Shields and bolas use one hand each. Armour and ammunition use
  none.
- **Carried:** up to 3 weapons/tools (in hand or stowed), up to 3 worn armour
  layers (one per type), and an ammunition pool.
- **Held:** up to two one-handed items. The soldier chooses which one to use
  for each attack or parry.
- **Stowed:** on the card, not in hand. Switch Equipment stows up to 1 held
  item and draws up to 1 stowed item; drawing a two-handed weapon requires
  both hands free after the stow.
- Unarmed is a legal state: weapon length 0. Since D58 an unarmed soldier can
  still make a natural Fist attack.

**Implication:** the soldier's inventory is `carried` (3 slots), `worn`
(armour stack), `ammo`, with `held` derived from the carried items that fit
in two hands. "In hand" is the filter for Parry, Pre-Emptive Strike, and
weapon attacks.

## D15 — Shop and ammunition

Each general starts with 50 coins and an identical, finite, secret shop:

| Item | Per player | Cost | Weight |
|---|---|---|---|
| Each weapon | 4 | as listed | as listed |
| Shield | 4 | 2 | 20 |
| Gambeson / Chainmail / Full Plate | 2 each | 5 / 10 / 20 | 20 / 50 / 100 |
| Bolas | 4 | 2 | 10 |
| Arrows | 20 (two bundles of 10) | 1 per bundle | 1 each |
| Bullets | 10 | free | 5 each |

No selling; unspent coins are lost. Purchases are secret until deployment
(D4).

**Implication:** bullets are free but heavy (10 bullets = 50 lb = encumbrance
1), while arrows are light and cheap. That asymmetry is intentional. The shop
is data-driven so stock limits can be tuned without touching the engine.

## D16 — Ranged attacks

Any distance attack — longbow (range 5), sling (range 3), a thrown weapon
(range 3), bolas (range 3) — follows this pipeline:

1. The target must be visible and **2 or more tiles away, within range**.
   Distance attacks cannot attack at melee range. **Amended by D75:** among
   equally direct lines the engine chooses one at random; the attacker no
   longer picks the line.
2. **Blocking:** any soldier other than the attacker and the intended target
   standing on the line blocks. Roll a d4: 1 = the first soldier on the line
   from the attacker, 2 = the second, and so on; a roll greater than the
   number of blockers means the intended target is hit. With four or more
   blockers the intended target cannot be hit. Any soldier blocks — ally or
   enemy — so friendly fire is real.
3. The chosen blocker becomes the real target and the attack resolves against
   them fully, including their reactions and armour.
4. A thrown weapon leaves the thrower and lands on the target's tile.

**Implication:** there is no in-melee d4 penalty. Distance targeting starts at
2 tiles (D59), so an adjacent target is not a legal option for a ranged,
thrown, or bolas attack. A weapon with a separate melee mode (the longbow's
improvised bash, a throwable weapon's melee profile) can still attack
adjacently with that mode; the sling and bolas cannot. Blocking remains a
pure d4 roll on the existing RNG cursor.

## D17 — Grapple, Break Free, and bolas

- Grapple is **automatic**: no attack roll, and the target cannot Dodge or
  Parry it.
- **Melee grapple:** requires one free hand and an adjacent target. It lasts
  until the start of the grappler's next turn, and ends early if the grappler
  dies or is no longer adjacent.
- **Ranged grapple (bolas):** requires a visible target within 3 tiles. It
  lasts until the victim executes Break Free. When Break Free ends it, the
  bolas drops onto the victim's tile as loose equipment.
- **Break Free:** an order. Frees the soldier immediately and costs one of
  their two orders. No roll.
- **Loot:** an order targeting the soldier's own tile (no vision check, D71),
  or an adjacent visible tile holding loose equipment. It retrieves one item,
  placed either stowed or drawn. Loose equipment includes what a soldier
  carried when they died; worn armour is **not** lootable (D38): it is
  unusable scrap and is discarded. Ammunition is described in D38.

**Implication:** a grapple is a status on the victim naming the grappler and
the kind; the start-of-next-turn expiry, adjacency check, and bolas drop are
checked by the engine. Loose items and ammunition piles on a tile are
recoverable, so thrown weapons, severed-arm drops, and the gear of dead
soldiers stay in the game.

## D18 — The battle ends only at the end of a round

Victory is checked **at the end of the round**, after every surviving soldier's
orders have resolved. A side with no living soldiers loses; if both sides have
no living soldiers, the battle is a draw.

This matters because a soldier who kills the last enemy is not instantly
victorious: their ally's remaining standing orders still resolve, and those
orders can include friendly fire that changes the final state. A draw that
would otherwise have been a victory is possible.

**Implication:** the engine must not short-circuit on the first army wipe.
Dead soldiers' unexecuted orders are skipped, but living soldiers keep
executing their programmed orders until the round ends. The victory check is a
single end-of-round transition, not a per-death transition.

## D19 — The Longbow's Improvised Weapon

The Longbow has the Improvised Weapon property; the Sling does not. The Longbow
may make a melee attack without consuming an arrow, using its normal profile
(two-handed, length 1, reach 1, normal d20 and armour rules) except that the
strike deals **bludgeoning** damage rather than piercing. Each improvised
attack damages the bow by 1 HP, exactly as if it had parried. The longbow has
no Cannot Parry property, so under D22 it can also be used to Parry.

**Implication:** the attack resolver needs a per-attack damage-type override
for the improvised case, and the equipment module needs a "damage item by 1"
path shared by parry and improvised attacks. A longbow at 0 HP is destroyed.

## D20 — Activation and order reveal

Execution is a sequence of activation cycles, not a simultaneous round:

1. Flip the Turn Indicator Coin. The winner chooses **one** unacted soldier
   and activates them. The same general may win several flips in a row; that is
   intended.
2. On activation, both of that soldier's orders are revealed together, then
   resolved back-to-back.
3. Repeat until every surviving soldier on both sides has acted once. That ends
   the round; planning starts again.

Orders stay secret until their soldier activates, so the general choosing the
next activation has not seen the enemy's unacted orders.

**Implication:** the engine's planning state stores two orders per soldier,
hidden from the opponent. Revealing them is an explicit event at activation.
The coin flip is per activation, not per round, and the seed chain must supply
one flip per cycle. The UI needs an activation chooser that lists only unacted
soldiers.

## D21 — Exhausted side skips the coin

When one side has no unacted soldiers left, stop flipping the coin. The other
general activates each remaining soldier in any order they choose. The round
ends when every survivor has acted.

**Implication:** activation choice is "any unacted soldier on the side that won
the flip", or "any unacted soldier" once only one side remains. No wasted flips,
so the seed chain advances only for real activation choices.

## D22 — Parry

A Parry may use any held weapon that does not have Cannot Parry, or a held
shield. The defender must not be grappled (D30). It is declared blind, before
the attacker's d20, and the item loses
1d4 HP regardless of the d20 result — even a natural 1. At 0 HP the item is
destroyed. A successful Parry avoids the attack completely, including a natural
20.

**Implication:** Parry eligibility is a property check on held items, not a
separate list. The 1d4 durability roll happens on declaration, before the
attack roll. Reaction resolution therefore has two RNG steps: parry durability,
then the attack d20.

## D23 — Reactions can answer reaction attacks

**Amended by D56:** the defender's committed defensive stance answers a
reaction attack automatically, with no prompt.

Dodge and Parry can answer an Opportunity Attack or Pre-Emptive Strike if the
defender can see the attacker and still has their reaction. The reaction attack
resolves at the step boundary — before the mover completes the step that
triggered it. If it kills the mover, the move stops there.

**Implication:** opportunity and pre-emptive attacks are ordinary attack
resolutions with their own reaction window. They are not a special
unanswerable class. A soldier who Dodges an Opportunity Attack has spent their
reaction and cannot Dodge the next one.

## D24 — Stop Bleeding (Halt removed by D57)

**Halt was removed by D57.** Only **Stop Bleeding** remains, and it is a
reaction that consumes the soldier's one reaction for the round.

- **Stop Bleeding** may be used at any point during the soldier's own
  activation while bleeding. It removes the **bleeding condition** — no further
  Bleeding cards accumulate — but the soldier keeps the minor injury cards
  already suffered. Those cards still count toward the 4-minor death threshold.

**Implication:** "bleeding" is an active condition separate from the Bleeding
injury cards. Stop Bleeding clears the condition, not the cards. A new Bleeding
injury later can restart the condition and the accumulation. Stop Bleeding is
the only reaction declared mid-activation.

## D25 — Dagger Flurry

Flurry makes two independent attacks with the dagger, each with its own d20 and
full resolution, including armour damage. Each resulting injury is downgraded
one step: critical becomes major, major becomes minor, and minor becomes no
injury. A natural 20 is also downgraded one step, becoming a critical injury
rather than instant death. The defender may react to either attack, but still
has only one reaction for the round.

**Implication:** Flurry is two attack resolutions, not one roll with two
injuries. Each attack resolves normally through armour and Brutal, then its
final injury severity is downgraded one step before the injury card is placed.
A natural 20 enters as the death severity and is downgraded to critical.

## D26 — Opportunity and Pre-Emptive trigger visibility

**Superseded by D56 on choosing among triggers and reactors:** an aggressive
soldier's preference list and fixed soldier order replace the prompt. The
visibility filter below still applies.

A soldier can only Opportunity Attack or Pre-Emptive Strike an enemy they can
see. If several enemies trigger at the same step, the reacting general chooses
the order and resolves them one at a time, seeing each result before deciding
whether to use the next.

**Implication:** both trigger checks filter by the reactor's vision cone (D2).
The prompt sequence is per reactor in the opponent's chosen order, and stops as
soon as the mover dies or the reactor's side runs out of eligible reactions.

## D27 — Dazed timing

Dazed swaps the two orders of the soldier's **next full activation**. If it is
inflicted mid-activation, it waits and swaps the next round's pair instead. The
card expires at the end of the round in which that swapped activation happens.
Two Dazed cards queue two separate future activations to swap, and both count
toward the death total until they expire.

**Implication:** Dazed is a queued pending effect keyed to the soldier's next
activation, with an expiry round. It is not a flat duration timer and not a
stat penalty. When a Dazed soldier's activation begins, the two orders are
swapped before the first is revealed and executed; the card is removed at the
end of that round.

## D28 — Impaled, Broken Leg, and speed

- **Encumbrance level** = weight-based level + number of Impaled cards, with no
  cap. Level 4+ gives speed 0 and Dodge always fails (d4 > level is
  impossible).
- **Broken Leg** modifies that speed: zero legs = encumbrance speed; one leg =
  `floor(speed / 2)`; two or more legs = 0 regardless of encumbrance.
- Speed 0 is not dead: the soldier can still rotate in place (Move to own tile)
  and attack, just not change tile.

**Implication:** speed is computed, never stored. Encumbrance is derived from
total carried weight (worn armour, held/stowed gear, ammunition) plus Impaled;
Broken Leg count then maps it to speed. Movement validation uses the resulting
speed; Dodge's success threshold uses the uncapped encumbrance level.

## D29 — Severed Arm

When Severed Arm is suffered, the **victim chooses** which arm is lost. If
they hold two one-handed items, the lost arm's item drops. If one hand is
empty, they can choose the empty arm and keep the item in the other hand. If
they hold a two-handed weapon, both hands are on it, so it drops whichever arm
is chosen. Dropped items land on the soldier's tile as loose equipment. With
one arm left the soldier has one hand: they can use one 1H weapon, shield, or
bolas, but cannot use two-handed weapons or dual-wield.

**Implication:** arms are modeled as two left/right hands; losing one records
its side and reduces the hand capacity to one. A canonical arm layout assigns
one-handed items to their usual sides first and fills empty arms with grapples.
The prompt always asks which arm is lost: with two 1H items each choice drops
its item, with one 1H item the empty arm keeps it, with a 2H item both choices
drop the weapon, and losing a grappling arm releases that victim. The lost
side drives the severed-body artwork and the detached-arm animation; the drop
uses the same ground-item path as thrown weapons.

## D30 — Grapple limits and restrictions

A soldier can be under only one grapple at a time; a new grapple cannot target
an already grappled soldier. Break Free ends the grapple; if it was a bolas
grapple, the bolas drops on the victim's tile.

A grappled soldier:

- cannot change tiles and **cannot rotate in place** while the grapple is
  active — no Move order moves or turns them;
- cannot Dodge or Parry;
- can still Attack, use other reactions, and execute non-Move orders
  (including Break Free).

**Implication:** a grappled soldier's Move order resolves as a no-op with no
facing change unless a first Break Free order has already ended the grapple;
after Break Free the remaining order may be a Move or rotation. Planning allows
that second-slot Move/rotation (at most one Move order, since Break Free spent
the first) and blocks Move planning while the grapple would still be active.
Dodge and Parry are filtered out of the reaction list and are never legal
planned defenses; other reactions remain available unless another condition
(Concussed) removes them.

## D31 — Bolas use the distance-attack rules

Throwing bolas is resolved like a distance attack: it needs a visible,
ungrappled target 2–3 tiles away (never an adjacent target), and intervening
soldiers can block it. If a blocker intercepts, the blocker becomes the
grappled victim. Otherwise the intended target is grappled. The bolas stays
on the victim until Break Free, then drops on the victim's tile.

**Implication:** the bolas path shares the ranged targeting/blocking pipeline
with ordinary attacks, but the "hit" effect is applying a grapple rather than
dealing an injury. There is no in-melee throw and no throw-at-adjacent drop.

## D32 — Where a thrown weapon lands

A thrown weapon always leaves the thrower's inventory. If a blocker
intercepts, it resolves against the blocker and lands on the blocker's tile.
Otherwise it lands on the intended target's tile, whether it hits or misses.

**Implication:** the weapon's landing tile follows the selected target. A
thrown weapon cannot target an adjacent enemy (D59); the thrower must use its
melee mode instead. Dropped weapons become loose equipment on that tile.

## D33 — Thrown daggers

A thrown dagger always deals piercing damage. Neither Flurry nor Backstab
applies to a throw; both are melee-only properties.

**Implication:** the Attack order's weapon-mode choice distinguishes melee
(where the dagger may pick slashing or piercing and may Flurry/Backstab) from
thrown (fixed piercing, no special properties).

## D34 — Flurry declares both targets up front

When the Attack order executes with Flurry, both attacks' targets are declared
together before the first attack rolls. Each attack may name a different enemy
within the dagger's reach.

**Implication:** Flurry's prompt asks for two targets at once. If one declared
target dies before its attack resolves, that attack has no valid target and is
wasted; it does not retarget.

## D35 — Ranged resolution order

The exact order for a distance attack or bolas throw is:

1. Blocking d4, if any soldier other than attacker and intended target is on
   the chosen line. This selects the actual target.
2. Only the actual target may Dodge or Parry, and only if they can see the
   attacker.
3. The attack d20 resolves against the actual target.

**Implication:** target eligibility already excludes melee range (D59).
Reactions never precede target selection. A blocker who ends up targeted gets
their own reaction window; the intended target does not react if the attack is
redirected away from them.

## D36 — Carrying capacity is unlimited

The three weapon/tool slots on the management card are only the starting
layout. In play a soldier may carry any number of weapons/tools, limited only
by the resulting encumbrance. Ammunition is a separate count pool per soldier.
Worn armour is limited to one layer per type.

**Implication:** Loot and Give never fail for lack of a slot. The weight
calculation includes every carried item (held and stowed), worn armour, and
ammunition.

## D37 — Give

Give transfers from the giver to an adjacent, visible allied soldier:

- any one held or stowed weapon or tool; or
- any whole number of arrows or bullets up to the giver's count.

Armour cannot be given. The receiver chooses whether to stow the item or draw
it; drawing is legal only if hand capacity allows (a 2H item needs both hands
free, a 1H item needs one free hand), otherwise they must stow it. Ammunition
simply adds to the receiver's pool.

**Implication:** Give is one order with a runtime prompt to the receiver
(if the receiver is a different player, this crosses the table). A given
two-handed weapon cannot be drawn while the receiver holds anything.

## D38 — Loot details: ammunition and armour

Loot takes **all ammunition of one type** from the chosen ground tile in a
single order. Worn armour cannot be looted at all: when a soldier dies their
armour is unusable scrap, like failed armour, and is discarded.

**Implication:** ammo is lootable as a type-count transfer (all arrows or all
bullets), not one projectile at a time. Worn armour never enters the lootable
item list.

## D39 — Switch Equipment covers held items only; armour is locked

Switch Equipment stows up to one held item and draws up to one stowed item
(weapon, shield, or bolas). Worn armour can never be removed in battle, and
looted armour can never be worn. Stowed weapons and tools can only be brought
back to hand through this order.

**Implication:** the "equipped" armour stack is fixed from deployment except
that layers can fail from damage. Looted armour is not lootable per D38, so no
inert armour enters inventory. Drawing a two-handed weapon still requires both
hands free after the stow.

## D40 — Ammunition is per soldier and weighs

Every soldier has their own arrow and bullet counts, assigned during equipping
from the general's purchased stock. Only that soldier can spend them, or
transfer them with Give/Loot. All ammunition carried counts toward that
soldier's encumbrance (arrow 1 lb, bullet 5 lb).

**Implication:** ammo is part of the soldier's carried weight, and spending it
can reduce encumbrance. There is no army-wide ammo pool in the engine.

## D41 — Dead soldiers drop their gear; there are no corpses

Loose items and ammunition piles do not block movement or occupation. Living
soldiers can enter and stand on a tile containing them, and multiple items or
ammo piles can share a tile. Only living soldiers block movement and
occupation.

When a soldier dies, their held and stowed weapons and tools and all remaining
ammunition become loose equipment on that tile. Their worn armour is discarded
as unusable scrap. The dead soldier has no board token, no corpse marker, and
cannot be looted as an entity; the roster still records them as a casualty for
state and history.

**Implication:** the occupancy and marker layers expose only living soldiers
and loose ground items. `GameState` tracks `groundItems` and `groundAmmo`;
there are no corpse marker kinds or corpse Loot sources. The board hover
callout lists a tile's loose equipment and ammunition whether or not a living
soldier shares the tile.

## D42 — Dual-wielding gives no extra attack

Each Attack order makes one attack with one chosen held weapon. Holding two
one-handed weapons only gives flexibility — pick the better weapon per target
and per parry. Shields and bolas cannot be used to attack; Flurry is the only
multi-attack.

**Implication:** the Attack order prompt lists held weapons, not a main/off-hand
pair. There is no bonus-action concept.

## D43 — Longsword Versatile is automatic; Flurry is chosen per attack

- **Longsword:** no mode choice. Each attack resolves against its actual target's
  current outermost worn armour layer: piercing (with no secondary) if that
  layer is vulnerable to piercing, otherwise slashing (with bludgeoning
  secondary available for the armour-damage check), including against an
  unarmoured target. The mode is re-evaluated after each armour layer fails.
- **Dagger melee:** choose slashing — which automatically makes the attack a
  Flurry of two downgraded attacks — or piercing, a single attack that may
  Backstab.

**Implication:** the longsword exposes one attack option per target, carrying
the resolved damage type for that target; reaction preferences store one
longsword entry with a null (automatic) damage type. Weapon mode is still part
of the attack-resolution input, not stored on the item. A slashing dagger attack
always invokes the two-target Flurry prompt.

## D44 — Order arguments

Only **Move** (destination tile and final facing; D53) and **Switch Equipment**
(which equipped item to stow, which stowed item to draw) specify details when
orders are written. Attack, Grapple, Loot, and Give choose targets, modes, and
items at runtime from whatever is legal at that moment; if nothing legal
exists, the order is wasted. Break Free takes no arguments.

**Implication:** the planning state for Attack/Grapple/Loot/Give is just the
order kind. The runtime prompt supplies the choice set. Move and Switch carry
their arguments (including the Move's committed facing) in the hidden plan and
are revealed on activation. Attack is the default order: a wasted attack has
no downside compared with doing nothing, and it may help if a target is legal.

## D45 — Punctured Organ

On each activation the soldier's controller chooses which one of the two orders
to execute; the other is skipped. Dazed still swaps the pair, and the soldier
then picks one of the swapped two.

**Amended:** Punctured Organ never heals, so supplying two actions in later
planning phases is moot. During planning, a soldier with a Punctured Organ is
offered only one order slot, counts as ready after that single order, and can
only plan a one-Move route. The stored plan carries one order, which the engine
mirrors into the unused slot so its activation executes it directly without a
choice prompt. A two-order pair written before the injury (or supplied by a
legacy plan) still prompts for which one to execute.

**Implication:** Punctured Organ is now a planning restriction as well as an
activation one; the choose-order prompt only appears when two distinct orders
actually exist.

## D46 — The longbow can make reaction attacks

The longbow counts as a melee-capable weapon through Improvised Weapon. It can
make Opportunity Attacks and Pre-Emptive Strikes using its bludgeoning bash,
reach 1, length 1, and each such attack costs the bow 1 HP like any other
improvised melee attack. The sling cannot make reaction attacks.

**Implication:** reaction reach and length derive from all held items that can
make melee attacks, including an improvised longbow.

## D47 — Bleeding starts on the soldier's next activation

Bleeding ticks at the end of the soldier's own activation, but only beginning
with the soldier's **next** activation after the condition begins. If a soldier
acquires Bleeding during their own activation (for example from an Opportunity
Attack), the first extra card waits until the end of their next activation.
Stop Bleeding before that tick prevents the extra card entirely.

**Implication:** each Bleeding condition carries an "armed" or "started"
marker: it does not tick in the activation in which it was acquired, but ticks
at the end of every later activation while active. The tick adds one Bleeding
card total, which itself counts toward death immediately.

## D48 — The whole path is committed up front

**Superseded by D52 and D53.** The path and final facing are now part of the
Move order written during planning, not chosen when the order executes.

When a Move order executes, the moving player chooses the complete path before
the first step. Triggered reactions then resolve as the soldier walks that
fixed route, even if the route becomes suicidal after the first hit. The path is
revealed to the opponent step by step, so reactions still respond to each step
rather than to the route in advance.

A legal path uses at most the soldier's current speed, enters only unoccupied
tiles (everyone living blocks), and ends on the destination if it is reachable
within speed; otherwise it ends on a reachable tile at minimum hex distance
from the destination. A zero-step path is legal (Move to own tile, or already
as close as possible). On completing the path, the soldier chooses their final
facing unless they are grappled (D30). A grappled soldier executes a Move as a
no-op with no facing change.

**Implication:** movement is a single "choose path" prompt, followed by
per-step resolution events and reaction prompts. If a reaction kills the mover,
the remaining steps are discarded. Facing is a separate final choice after the
last step, not part of the path prompt.

## D49 — Blinded chooses among remaining outer sectors

Each Blinded injury removes one currently visible outer sector, chosen at
random: 50/50 left or right when both remain. If only one outer sector remains,
that one is removed. A living soldier can never have both outer sectors already
gone and still be alive to receive another Blinded: three Blinded cards would
be three major injuries, which is death.

**Implication:** the RNG advances only when both outer sectors are present. If
one remains, no coin flip is needed — the choice is deterministic. The death
check on the third major injury happens before any vision update.

## D50 — Weapon properties apply fully to reaction attacks

An Opportunity Attack or Pre-Emptive Strike uses the weapon's full profile and
properties, just like an Attack order. A slashing dagger reaction attack is a
Flurry (both attacks declared against the triggering enemy); a piercing dagger
can Backstab if that enemy cannot see the reactor; the longsword resolves its
mode automatically against the triggering enemy's outermost armour; Brutal,
Deadly, and Improvised all apply.

**Implication:** order attacks and reaction attacks share one attack-action
builder and one attack-resolution pipeline. The only difference is how targets
are chosen (runtime prompt vs the triggering enemy).

## D51 — A melee grapple occupies a hand

A melee grapple occupies the free hand that started it until the grapple ends.
While grappling, that hand cannot hold an item, so a soldier grappling with one
hand can hold at most one one-handed item in the other and cannot use
two-handed weapons. A soldier with two free hands may start a second melee
grapple with the other hand, against a different adjacent enemy. Each victim
still has at most one grapple.

**Implication:** effective hand capacity for holding items = 2 − arms lost −
number of melee grapples currently sourced by that soldier. Starting a melee
grapple consumes a free hand; ending it (Break Free, start of the grappler's
next activation, death, or loss of adjacency) frees the hand.

## D52 — Move paths are fixed at planning time (supersedes D10, D48)

A Move order is `{ kind: 'move', tile, path? }`. The path is part of the order
written during planning and is executed exactly as written; it is not chosen at
runtime. When orders are written, a missing path is resolved immediately and
stored on the order, so orders are self-contained and replay deterministically.

The planned path is the **single deterministic shortest path** from the
soldier's tile to the destination within one Move's speed. It is found by BFS
across the board ignoring other soldiers: a living soldier does not prevent
planning a path through or onto their tile because they may move before the
order is realized. Fixed neighbour ordering breaks ties. If the destination is
unreachable within the budget, the path ends on the reachable tile at minimum
hex distance from the destination, with fewest steps breaking ties. No
alternative routes are generated or offered in planning, AI, or UI; the
planning view displays only this shortest route.

Temporary occupancy is resolved at execution: if a soldier has moved into the
way (or never left), the walk stops on the previous tile with `moveBlocked`.
Conversely, a previously blocked planned move becomes executable if the tile is
clear by the time the mover reaches it.

During execution the soldier walks the committed steps one by one, with
reaction windows evaluated for each step while the mover is still on the
previous tile. If the board has changed and the next step is now occupied or no
longer adjacent, the soldier stops on their current tile, emits `moveBlocked`,
and does not reroute. Reaching the destination or being blocked both apply
the facing committed with the Move order (unless grappled, D30; D53). Reactions
still resolve as the path is walked, and a reaction that kills the mover
discards the remaining steps.

**Implication:** movement has no runtime path prompt or path decision. The
engine exposes `shortestPath` for planning, the planning UI renders one
non-interactive route, and the AI writes explicit paths into its Move orders.
Board changes stop a committed walk rather than redirecting it.

## D53 — Final facing is committed at order time (supersedes D9, D44, D48 and D52 on facing)

A Move order is `{ kind: 'move', tile, path?, facing? }`. The final facing is
chosen when orders are written, alongside the destination and path, not at
runtime. When orders are stored, a missing facing is resolved immediately to
the soldier's planning-time facing and stored on the order; an explicit facing
is validated as one of the six directions. No runtime facing prompt or decision
exists.

A zero-step Move to the soldier's own tile still spends that Move order and
resolves as a pure rotation. Rotating together with a move is part of the same
single Move order. A grappled soldier still cannot rotate or change facing
(D30): a Move order is a no-op with no facing change unless a first Break Free
has ended the grapple, in which case the second-slot Move/rotation applies
normally. If a reaction kills the mover before the step completes, the
committed facing is not applied.

On completing the path or stopping at `moveBlocked`, the engine applies the
committed facing and emits `facingSet`. Planning reflects the same order: every
planned Move of the viewing player shows a facing wedge at its final
destination, like the always-visible planned path; the selected soldier also
shows a wedge on their own tile before any Move. Only the selected soldier's
wedge has clockwise/counterclockwise board controls and panel buttons that
update the final Move order's facing; other wedges are display-only and never
block selecting their tile. Turning with no Move written creates a zero-step
Move in an empty order slot (or the first slot if both are used); when the
first slot holds a lone Attack, the turn takes the first slot and the Attack
moves to the second so turning in place aims that Attack. The AI
commits a facing on every Move using a visibility and threat heuristic at the
destination. Clockwise means `facing + 1 mod 6` in both board viewpoints.

**Implication:** facing is deterministic and self-contained in the plan, so
replays need no runtime facing decision. The planning UI treats rotation as
part of Move planning rather than as a separate order kind or a runtime choice.

## D54 — Attack targeting resolves automatically or on the board

**Amended by D55:** auto-resolution applies only when there is a single legal
attack option (or a single choice after deduplicating outcome-identical
options). A single target with several weapon modes, weapons or Flurry pairs is
still a real decision and is prompted, with the UI offering the options against
that target. **Amended by D75:** equally-direct blocker lines are no longer a
player decision.

An Attack order with no legal target resolves automatically as a wasted order,
and one with a single legal option resolves automatically by taking it. No
prompt is shown.

When several enemy soldiers can be attacked, the Attack prompt is answered on
the board instead of a modal decision card: every available target soldier's
tile is highlighted, and left-clicking a highlighted soldier declares the
attack aimed at that soldier; if several options hit that soldier the player
then picks the option.

**Implication:** the attack prompt never uses the generic decision card for
target selection; the board exposes an attack-target highlight overlay, and
target selection is driven by left-click. Right-click is reserved for opening
the inspector at all times. Mode/weapon choices use the board choice menu.

## D55 — Only meaningful decisions are prompted

Decision points that cannot change the game state, or whose only alternative
is strictly dominated, are removed or auto-resolved. Option lists are
deduplicated by outcome so identical items do not create illusory choices.

- **No-op orders are not prompts.** A zero-step Move that keeps the current
  facing, a grappled Move, a bare Switch, Break Free when not grappled, and
  Attack/Grapple/Loot/Give with no legal options execute and log their usual
  no-op event without asking. A Punctured Organ choice between two orders
  with the same outcome (including two no-ops) is also skipped.
- **Stop Bleeding** is offered only at the end of the soldier's activation.
  Declaring it before an order is dominated by waiting: both spend the same
  reaction, but waiting preserves the reaction for Parry/Dodge during the
  orders.
- **Single-option prompts auto-resolve:** activation when only one soldier is
  eligible, Severed Arm when only one arm outcome exists, Punctured Organ when
  both orders have the same effect (or are both no-ops), and Loot/Grapple/Give
  when only one outcome exists. Give ammunition is one quantity choice
  (1..max) rather than one button per amount.
- **Dominated options are hidden:** Dodge is not offered at encumbrance 4+,
  where no d4 can exceed the level (resolving Q2). Identical parry items,
  identical attack profiles/weapons, identical Loot sources and identical Give
  items collapse to one option per outcome; held and stowed copies of the same
  item remain distinct because hand state differs.
- **Bare Switch is illegal:** Switch Equipment must stow or draw at least one
  item. A zero-step Move that keeps the current facing is stored as the default
  Attack order so it cannot masquerade as a rotation order.

**Implication:** a hidden `isNoOpOrder`/`ordersEquivalentForActivation` check
lives in `selectors.ts`; the engine emits fewer prompts and every remaining
prompt (except single-option safety collapses) has at least two materially
different outcomes.

## D56 — Reaction stance is committed with the orders

Every soldier's plan carries a **stance**, chosen at order time and kept secret
with the two orders. The default is defensive: a soldier holding a shield
defaults to Parry with that shield first, then Dodge, because a shield Parry
dominates Dodge; everyone else defaults to Dodge as the only preference. If a
soldier draws or picks up a shield during play, parrying with that shield is
moved to the top of their defensive preferences immediately, keeping the rest
as fallbacks. A soldier's stance is **sticky** between rounds: it carries over
until changed in a later planning phase, and preferences naming gear no longer
carried are silently dropped at the start of planning.

- **Aggressive.** The reaction is never used to Dodge or Parry. At the first
  step of the round that triggers an Opportunity Attack or Pre-Emptive Strike
  for this soldier, the first preference in the ordered `reactions` list that
  triggered is used. Preferences name an item, mode and damage type (for
  example dagger piercing, longbow improvised bash); the longsword uses one
  automatic entry whose damage type is null and is resolved from the mover's
  outermost armour when it triggers. If several soldiers can react to the same
  step, they act in fixed soldier order; the window re-opens after each reaction
  and stops if the mover dies.
- **Defensive.** The reaction is never used for Opportunity Attacks or
  Pre-Emptive Strikes. When an attack lands on the soldier (after blocking
  rolls, before the d20), the first preference in the ordered
  `defenses` list that is legal at that moment is used: Dodge (requires not
  grappled and encumbrance below 4) or Parry with a named item (requires not
  grappled, that item still be held and able to parry). If no preference is
  legal, the
  soldier takes the hit and keeps the reaction unspent. A stowed item may be
  listed as a preference; it only works if it has been drawn by then.
- **Reveal.** Stances are not announced in `ordersRevealed`; they are revealed
  logically when the reaction is consumed.
- **No runtime prompts.** The `defense` and `reaction` prompts and their
  decision handlers are gone. A once-per-round reaction spent on Stop Bleeding
  therefore also removes any later stance reaction.

**Implication:** `SoldierState.stance` holds the sticky posture and
`SoldierPlan` carries the stance written with the orders; omitted stances keep
the existing posture. Planning validation rejects preferences naming uncarried
or unusable items. The AI chooses a stance in `planOrders` instead of
answering reaction prompts, and encumbrance-4 Dodge or unusable preferences
simply fall through to the next entry (or to taking the hit). Stances may also
be set during muster (D73); the initial stance is stored in the setup and still
updates during the match with the planning controls.

## D57 — Halt is removed (supersedes the Halt half of D24)

**Halt is no longer a reaction.** A soldier's orders execute in sequence with no
before-order decision: the `beforeOrder` prompt and decision, the `halt` and
`orderSkipped` events, and the `beforeOrder` activation stage are gone. An order
that has become suicidal or undesirable after earlier resolutions executes
anyway unless it is a legal no-op. Stop Bleeding (D24, D55) remains the only
reaction declared mid-activation, and spending it still consumes the soldier's
reaction for the round (D56).

**Implication:** reaction choices are fully covered at planning time by the
committed stance (D56); execution has one fewer decision point and no
`beforeOrder` prompt. Orders are binding once revealed, aside from Punctured
Organ's choose-order prompt (D45) and no-op auto-resolution (D55). The AI never
used Halt, so AI behaviour is unchanged.

## D58 — Unarmed Fist attacks

A soldier with no held item capable of a melee attack (empty hands, a shield or
bolas only, or a sling) is **unarmed** and always has a natural **Fist** attack
profile: melee mode, reach 1, bludgeoning damage, no weapon properties, and
unlimited durability. It is offered as an Attack option against visible
adjacent enemies, can make an Opportunity Attack when a visible adjacent enemy
leaves reach, and can be named in an aggressive stance's reaction preferences
(`weaponUid: 'fist'`). Because unarmed length is 0, a Fist never triggers a
Pre-Emptive Strike.

When a Fist attack roll hits — after a natural 1 or Flesh Wound miss check, and
including a rolled hit that is then parried or reduced to no injury by armour —
the attacker also suffers a minor bludgeoning injury (Dazed), even if the
defender's blow was parried. A successful Dodge or a missed attack avoids the
recoil. The recoil goes through the normal injury pipeline, so it counts toward
the death threshold and can kill the attacker; the attack outcome against the
defender still resolves first. Unarmed attacks are meant to stop equipment-based
stalemates such as shield-only survivors or disarmed soldiers.

**Implication:** `AttackProfile.unarmed` marks the synthetic `fist` profile
(`FIST_PROFILE` in `inventory.ts`); attack, reaction, and stance selection all
treat it as a legal melee profile. The attack resolver schedules a minor
bludgeoning `InjuryTask` on the attacker whenever a Fist hits or is parried.
Unarmed soldier state is derived from held items (`isUnarmed`), so losing a
weapon or failing to draw one exposes the Fist fallback automatically.

## D59 — Distance attacks cannot attack at melee range

Distance attacks (ranged weapons, thrown weapons, and bolas) cannot target an
adjacent enemy (distance 1). Their legal target range starts at 2 tiles. The
old firing-into-melee d4 roll is removed entirely: being adjacent to any enemy
no longer penalises a legal distance attack.

This applies per attack mode. A longbow can still make its D19 improvised
bludgeoning bash against an adjacent target, and throwable weapons can still
use their ordinary melee profile against an adjacent target. The sling and
bolas cannot attack an adjacent target; a sling-only soldier retains the D58
Fist fallback because they are unarmed.

**Implication:** `attackOptionsForAction` and `grappleOptionsFor` omit adjacent
targets for ranged/thrown/bolas modes, and the engine has no `inMelee` task
stage or `inMeleeRoll` event. A weapon's ranged/thrown mode is also omitted
against any target its own melee profile can already reach (e.g. a spear does
not offer a throw at a target exactly 2 tiles away, where its melee reach
applies). Planning reach overlays and the AI likewise exclude adjacent tiles
from distance-attack coverage and plan movement so ranged-only soldiers can
reach a legal firing tile.

## D60 — Muster phase before deployment (confirmed)

Every single-player match starts with a muster screen between the menu and the
battle. The human's roster defaults to **four blank soldiers**; they may load
any built-in preset as a starting point or clear back to blank, rename any
soldier, and edit every slot after loading a preset. Soldier names are carried
into the engine through an optional `SoldierSetup.name`; blank or omitted names
fall back to `P<seat> Soldier <n>`, while built-in presets (including the AI
general's army) use the roster's default names: four for Player 1 (Beowulf,
Odysseus, Achilles, Leonidas) and four for Player 2 (Gilgamesh, Hector,
Wukong, Perseus), so unchanged rosters on opposite sides never collide.

The draft uses the general's own copy of the finite shop (D15): 50 coins, at
most 4 of each weapon/tool type, 2 of each armour layer, 4 shields/bolas,
2 arrow bundles and 1 bullet bundle. Arrows (1 coin) and bullets (free) are
issued only in whole bundles of 10; removing an item or bundle before
deployment refunds its cost and stock. A soldier carries at most 3
weapons/tools across hands and pack, wears at most one layer of each armour
type, and holds at most 2 hands of gear (D14). Removing a worn layer refunds it.

The UI is the "Muster Board": a 2×2 grid of soldier cards with a plain
front-facing mannequin and explicit **In hand / Pack / Armour / bundle ammo**
controls, beside an armory rail. Gear is placed by selecting an armory item and
clicking a highlighted slot, by dragging it onto a soldier, or with the 1–4
keys; gear already carried can be dragged or toggled between hands and pack.
Worn armour layers and held weapons/tools are drawn on the mannequin. Each card shows its coin cost,
carried weight, encumbrance-derived speed and Dodge chance, and the armory
shows remaining stock and a plain-language description of the selected item.
The layout collapses to a single column on narrow screens.

"Ready for battle" is always available for a structurally legal roster and
deploys immediately; soft warnings — unspent coins, empty hands, missing or
surplus ammunition, blank or duplicate names — do not interrupt with a
confirmation dialog. Deployment trims names, applies default names for
blanks, builds the engine `PlayerSetup` and starts the match. The AI picks a
random built-in preset independently when mustering opens. The choice is
derived from the battle seed, so a fixed seed is repeatable and a random seed
varies it; it never depends on the human's roster.

This iteration is **Player vs AI only**; the 2P menu entry is a placeholder
for future online play. The muster state is a pure web-layer draft
(`src/muster/roster.ts`); the engine still receives only validated setups, so
online commit-reveal can wrap the same draft later.

**Implication:** `MatchConfig` now carries the human's `MusterRoster` and a
resolved random AI preset rather than two preset ids. The menu asks only for an
optional seed. Default rosters are blank rather than preset-backed. The muster
screen must preserve the shop, hand, armour, package and ammunition constraints
before handing a setup to `createGame`; names are drawn on the battle tokens and
appear in every event log entry together with the owning general, such as
`Player 1 Beowulf activates`.

**Superseded by D72:** "Ready for battle" is now a mandatory deployment stage.
Every soldier chooses a starting tile after shopping; the old card-order mapping
is only the quick-start/AI default.

## D61 — Online peer-to-peer play (confirmed)

Online 2P has no game server, account or permanent host. A host creates a room
secret (20 Crockford-style base32 characters, 100 bits) and shares a `#room=`
link or the grouped code. Trystero uses its public Nostr relays and BitTorrent
WebSocket trackers only for signaling; the two browsers exchange signed records
directly over WebRTC. Both public networks run in parallel and duplicate
records are ignored by author sequence. No TURN relay is included: some
restrictive networks cannot connect, and the UI reports that rather than
falling back to a server.

Both rosters and every round's orders use commit-reveal. A player commits a
salted SHA-256 digest, then reveals only after both commitments exist. Reveals
follow seat order (seat 0, then seat 1) so neither player's reveal can depend on
the other's payload. The reveal must match the commitment and pass the shared
setup/order validation; a mismatch blocks the match instead of substituting a
default. The same menu applies to the private musters and to each planning
round. Concessions are signed records.

Both clients run the deterministic engine from the same descriptor (seed, rules
version, protocol version, player keys) and the same verified log. Each decision
references its zero-based index and the digest of the state before it was
applied; only the seat named by the prompt may sign it. Peers compare state
digests while advancing and when repairing a log. A mismatch or invalid record
stops play with an explanation. The signed log is the source of truth; a state
snapshot is never trusted without its log.

**Trust boundary:** this is for honest clients. Once revealed, both browsers
need the orders to run the engine, so a modified client can inspect them and
the UI merely hides them. A modified client can also refuse to reveal or sign,
which stalls the match; without a referee this is not treated as a loss.
No anti-cheat, spectator mode, matchmaking or chat is promised.

**Resume:** the room secret, seat key (non-extractable Ed25519 private key),
descriptor, signed log, unrevealed local choices and muster draft live in this
browser's IndexedDB. Refresh or reconnect rebuilds state by verified replay,
resends a pending reveal/decision and exchanges missing records with the other
peer. Either peer can reconnect without the room creator being online. Clearing
site data or moving to another browser cannot reclaim a seat.

**Layout:** `@arena/net` owns canonical encoding, commitments, signatures,
`OnlineMatch` replay and frame capture, with no DOM or transport dependency.
`apps/web/src/online` owns Trystero, room admission, IndexedDB and the online
presenter. Shared muster legality lives in the engine (`validateMusterRoster`,
`musterRosterToSetup`) and is enforced on every online reveal; the Muster
Board performs the same checks for immediate UI feedback. The online presenter
uses a UI-only match id that cannot collide with the local presenter's draft
key. The local seat may be engine seat 0 or 1; the board is oriented with the
local player at the bottom and the inspector viewer follows that seat.

**Implication:** this supersedes D60's "Player vs AI only" statement for the
2P menu entry. Keep `@arena/net` free of DOM/timer/transport dependencies so
replay, tamper checks and full AI-vs-AI matches remain unit-testable. Bump the
protocol/rules version when a change would make old logs decode or replay
differently; mismatched clients refuse the match. Adding optional TURN would
extend the transport without changing the protocol.

## D62 — Persistent game-state ribbon (confirmed)

A persistent state ribbon sits in the lower-right of the stage, in the bottom
action lane directly above the Lock Orders dock during planning (or at that
dock's spot when it is hidden) with any decision card stacked directly above
it, so the player looks to the same place for the situation, their own actions
and decision points. It states
the phase, whose move it is and what is expected, with a semantic tone and a
badge that distinguish acting ("Your move") from waiting, resolving, pausing
and the finished battle. The state series is: planning (orders needed or
ready), your decision (one message per prompt kind), resolving (orders play
out), waiting for the opponent's plan or decision (online), paused (a blocked
match), and battle over. Hover and selection details stay in the bottom status
line; the prompt card, command dock, event log and online connection banner
keep their existing jobs.

While an online opponent is planning, the ribbon names that wait. While an
opponent is answering a prompt, the wait is deliberately generic ("Waiting for
Player 2 to make a decision"): the pending prompt is not shown early, so the
ribbon's view model carries only a wait reason (`MatchView.waitKind`), not the
opponent's prompt. Tones are semantic (act, wait, watch, paused, over) rather
than player colours, and every tone is paired with an icon, badge text and
wording. The live region announces state changes only, not planning progress
counts; player-authored soldier names are rendered as text.

**Implication:** `apps/web/src/match/gameStatus.ts` owns the pure state
derivation (`gameStatusFor`), `gameStateRibbon.ts` renders it, and planning
progress comes from the existing web draft validation. No engine, AI or
network protocol change is involved.

## D63 — One planned Move destination per tile per side

Within a player's plan, no two soldiers may end on the same tile as their
final Move destination. A two-Move route passes through its intermediate
destination, and that waypoint may be another soldier's final destination;
only the soldier's last Move order determines their planned destination. A
zero-step rotation in place ends on the soldier's own tile and counts as a
destination. The two sides may target the same tile as each other because
plans are written in secret and only revealed after both are locked.

**Implication:** `validateDistinctMoveDestinations` in the engine rejects a
duplicate final destination in `setOrders` and `lockPlan`; the web draft
validation, pre-flight plan validation and AI planner enforce the same rule.
During a board drag the pointer may pass over another soldier's destination;
the dragged route previews freely and the drop is rejected only if it ends on
another soldier's planned destination. Facing rotations that would claim such
a tile are refused. The rule keeps planned destinations unambiguous, so each
destination tile has at most one ghost token to click. The rules version is
bumped to 2 because older logs with duplicate destinations are no longer legal
plans.

## D64 — Planned destination ghosts are selectable

During planning, clicking a soldier's destination ghost selects that soldier
exactly as clicking their current token does, so a general can open the order
ring and change or add orders at the destination. The destination tile is
selected and the ghost anchors the order ring, reaction control and hover
details. Ghosts capture clicks and context menus above the tile beneath them,
so an occupied destination tile still selects the moving soldier rather than
its current occupant.

**Implication:** preview-token anchors in the board view accept pointer events
despite the preview layer remaining non-interactive, and the web planner maps
preview destination tiles to their moving soldiers when resolving board
selection and hover.

## D65 — Both hands full blocks planning melee Grapple, not bolas

A soldier whose held equipment occupies both hands cannot plan a melee grapple,
so a Grapple order is rejected during planning while both hands are full. One
exception is an order pair where the first order can free a hand: Attack may
throw a held weapon, and Switch Equipment may stow one. Grapple is therefore
offered in the second slot when the first slot is Attack or a Switch Equipment
order with a stow; without another exception it is never offered in the first
slot or after any other first order.

A held bolas is the other exception: throwing it needs no free hand, so a
soldier holding a bolas may plan Grapple in either slot even when both hands
are full. At execution, the Grapple prompt offers the normal ranged bolas
options from `grappleOptionsFor`.

**Implication:** `validateOrder`/`validateOrders`, the web draft validation and
the order ring all share the listing rule (`canPlanGrapple`); the qualifier only
matters at planning time because the existing hand-capacity checks still govern
melee execution. The AI planner also permits Grapple with both hands full when
the soldier holds a bolas.

## D66 - Combat audio from presented events

Local and online matches play short client-local combat sounds from the six
clash and eight grunt recordings bundled with the web app. Every resolved
attack except a successful dodge plays one clash at its impact time (parries,
armour-only hits and unharmed landed attacks included). An injury event plays
one grunt whether or not an attack caused it; an outright slaying attack plays
one grunt on its death event. A lethal injury emits `injury` immediately
followed by `death` and is one hurt event: only the injury plays a grunt.
Misses, dodges and attacks that cause no injury never play a grunt.

**Implication:** `apps/web/src/audio/cues.ts` holds the pure event-to-sound
policy; `player.ts` selects a variant locally (presentation randomness, never
engine RNG) and scales cue delays by playback speed; the Web Audio backend
starts only after a user gesture and drops sounds that are not yet decoded or
failed rather than delaying frames. Both match presenters offer every
presented frame, including cue-less injury frames, and cancel pending/active
sound on reset or disposal. Reduced-motion jumps skip audio as they skip frame
presentation. The top-bar Sound button is a persisted client preference.
Online clients hear their own locally chosen variants of the same verified
events; no engine, network protocol or saved-match state changes.

The supplied MP3 recordings carried substantial leading and trailing silence.
Repository copies are decoded once to 44.1 kHz mono 16-bit PCM WAV and trimmed:
onset is found at -50 dB relative to the clip's peak with an 8 ms pre-roll, the
tail runs through -60 dB plus a 30 ms post-roll, and 4 ms edge fades prevent
clicks. No audio codec delay remains. `test/soundAssets.test.ts` reads every
WAV and rejects more than 15 ms of lead-in or 40 ms of trailing silence. The
source files remain untouched; audio processing tools are not build or runtime
dependencies.

## D67 - Board-targeted decisions and dominated attack options

Decision popups are reserved for the three non-spatial prompts whose
alternatives are abstract or body-specific: Punctured Organ's choose-order,
Severed Arm, and Stop Bleeding. All other execution decisions are answered from
the board:

- Attack and Grapple highlight legal target soldiers; left-clicking a
  highlighted target commits its single legal option, or opens a compact
  token-anchored option menu when that target still has multiple meaningful
  options (weapon/mode, melee vs bolas). Equal blocker lines are chosen at
  random by the engine (D75), not offered as options. Right-click never selects
  a target or consumes a prompt; it always inspects the clicked soldier.
- Loot highlights lootable tiles (the soldier's own tile and adjacent visible
  tiles) and opens a tile-anchored item menu.
- Give highlights adjacent allied receivers and opens a receiver-anchored
  item/amount menu.
- Receive Give opens a token-anchored Draw/Stow menu on the receiver.

Before an Attack prompt is created, options that are strictly worse for the same
weapon, target(s) and blockers are pruned using expected injury severity plus
armour durability removed over d20 outcomes. This collapses e.g. dagger piercing
against chainmail (vulnerable to piercing), Backstab against an armoured unseen
target, and Flurry against an unarmoured target (including when Backstab would
apply).

Bolas are ranged grapples and can never grapple a target in melee range. A
blocking roll that redirects the throw onto an adjacent blocker drops the bolas
harmlessly on that tile rather than grappling them.

**Implication:** `promptCard` only docks chooseOrder, severedArm and
stopBleeding; `boardChoiceMenu` plus the target-grouping modules handle the
anchored secondary choices, while the existing attack/activation target
highlights drive board selection. `pruneDominatedAttackOptions` runs inside
`attackOptionsForAction`, so the AI and web UI see the same reduced option set.
`stepBolasThrow` guards adjacency after blocker redirection as well as option
generation checking it. The rules version is bumped to 3 because pruned attack
options and the bolas blocker drop change decisions/replays from older logs.

## D68 - Presentation pacing: drawn poses, holds and instant-death camera

Animation rhythm is data on the cue plan, not a sleep between engine frames:

- `attackDeclared` plays a draw-and-hold windup; the drawn pose is held to the
  end of the frame. `attackResolved` restarts in that drawn pose, holds a short
  lead, then releases (melee lunge or projectile loose). Impact offsets
  (`meleeImpactDelay`, `rangedImpactDelay`) are still derived from
  `CUE_TIMING` and shared with the combat sound cues. A miss no longer
  replays a windup: it is the release and its consequence.
- The committed Dodge or Parry decision shows a tell immediately (evasive coil
  or raised guard) before the strike resolves. The outcome still plays on
  `attackResolved`.
- Wounds escalate. Minor hits keep the brisk reaction with no pause; major and
  critical hits hold the victim at contact (hit-stop) and use longer
  reactions; death and a severed arm get their own beat. Each `CuePlan` carries
  a `hold` in milliseconds: both presenters commit the frame's state, publish
  it, wait the hold, and only then start the next frame. Speed divides the
  hold like any other wait.
- An outright kill (`instantDeath`, cause `attack`) is the rarest and loudest
  moment: the longest reaction, the largest hold, a "Instant Death" label in
  its own larger style, and a camera push. Zoom tweens the board `viewBox`
  toward the midpoint between attacker and victim (clamped to the board) and
  returns within the reaction; `cancel()` restores the full view. Reduced
  motion bypasses presentation entirely, so neither camera nor holds apply.
- Floating combat text outlives its animation: it stays up for
  `max(1800 ms, 4 x effect duration)` and fades late, and labels spawned at the
  same tile stack instead of overlapping. Labels live in the effect layer, so
  committing the next frame's state does not erase them.

**Implication:** this refines D5. Auto-play still pauses for decisions only,
but notable events now hold for a beat after their state is committed, and
"notable" remains event data rather than a popup. Pacing stays deterministic
from the event stream (no wall-clock or randomness), so both online peers play
the same show; only the engine state machine is untouched.

## D69 - Expanded combat sound palette

D66's six clashes stay in play and its eight grunts are replaced by dedicated
sets: five death, eight dodge, nine footstep, one extended instant-death, eight
item-break, four whoosh, four light-wound, six medium-wound and four
critical-wound recordings. The supplied footstep numbering has no `7`; the nine
that exist keep their source names.

- **Attack outcome at impact.** `attackResolved` plays clash at impact except
  on a successful dodge, which plays the dodge set at impact. Ranged and thrown
  strikes also play a whoosh from frame start so it spans the missile's travel
  to the impact delay; ranged and thrown misses play the whoosh without a hit.
  Wounds play at impact on `attackResolved` by severity (1 light, 2 medium,
  3+ critical); the immediately paired `injury` frame for the same soldier is
  suppressed so the old post-reaction grunt lag cannot return. Injuries outside
  attacks (bleeding ticks, Fist recoil) voice on their own `injury` event.
- **Deaths.** A `death` event plays the death set unless its cause is `attack`
  (the instant-death mechanic). An outright instant death instead plays its
  exclusive sound at impact on `attackResolved` and keeps the clash. The engine
  marks a lethal `injury` event with `lethal: true`; that wound set is
  suppressed so bleeding-out is voiced only by the death event (an attack
  lethal hit still plays its critical wound at impact, then death as the
  soldier falls).
- **Breaks.** An item break is voiced at impact from `attackResolved` when it
  carries `armorFailed` or `parryBroken`. The paired `itemDestroyed` after a
  parry does not double it; an orphan `itemDestroyed` (an improvised weapon
  wearing out) plays on its own event.
- **Movement.** Every `moveStep` plays one randomly bagged footstep, so steps
  never repeat a clip back-to-back and multi-tile moves chain footfalls at the
  existing 150 ms step cadence. Footsteps use a deliberately low kind gain
  (`SOUND_GAIN.footstep`) for later balance tuning.
- **Instant-death beat.** `INSTANT_DEATH_AUDIO_MS` matches the
  `instant-death.wav` duration (4455 ms). `CUE_TIMING.instantDeath` is one
  second shorter: the hit reaction hands over to the death fall 1000 ms before
  the clip ends, so the soldier collapses on the clip's final grunt instead of
  waiting out the whole sound. The camera push and the larger "Instant Death"
  label still span the full audio length, with the label kept a further short
  tail before fading; the camera eases back as the fall completes.

**Implication:** `apps/web/src/audio/cues.ts` owns the policy and
`manifest.ts` the ten sound kinds, their variants and per-kind gains.
New WAVs are 44.1 kHz mono 16-bit PCM, trimmed with ffmpeg (`silenceremove`,
peak detection) relative to each source's peak: -30 dB for transients and voices
(-35 dB for the dodge and whoosh swells so their fade-in survives) with 4 ms
pre-roll, and -45 dB at the tail with 20 ms post-roll, then 3 ms fade-in and
4 ms fade-out. Clips are RMS-normalised to -22 dBFS with a -1 dBFS peak
ceiling; `test/soundAssets.test.ts` enforces the shape, tighter lead/tail
bounds and the instant-death duration match. `MAX_VOICES` rises so long death and instant-death
tails survive busy frames. No rules or online protocol changes beyond the
derived `lethal` event flag.

## D70 - In-memory post-match replay

The post-match card offers Replay when the completed match was captured from
its opening position in this page session. Replay is a movie, not another
interactive match: it plays the recorded presentation frames through the same
cue plans, animator, holds and sound policy, then shows a replay-complete card
with the recorded result, Replay again and Main menu.

- **Recorded frames, not re-simulation.** Both presenters append the immutable
  presentation frames they already receive (including the opening log and
  states) to a bounded in-memory timeline. Replay never re-runs the engine, AI
  or online protocol, so human decisions, reaction choices, AI moves, seeded
  randomness and concessions match exactly what was presented.
- **Shared playback rhythm.** The frame loop of the local and online presenters
  lives in `animation/playback.ts`; the replay presenter uses that same loop.
  Local and online presenters keep their own queue and view policies.
- **Read-only.** During replay the board is locked and planning, prompts,
  orders and Concede are unavailable; stale match actions are ignored. The top
  bar offers Exit replay to return to the main menu. Match timing, labels,
  camera pushes and combat audio follow the existing cue plans and honour mute.
- **Bounded and non-persistent.** The archive is dropped on reset, leaving to
  the menu, refresh or closure; there is no replay browser, storage, seeking,
  pause/step control or sharing. A frame budget drops the archive rather than
  growing without bound, and reduced-motion sessions do not offer Replay.
  Online matches restored after a refresh are replayable only if this tab has
  since observed every frame from the opening; otherwise the button is absent.
  Replay is local to each peer and sends no network records. A concession plays
  the frames that occurred and ends on the recorded result.

## D71 - Looting one's own tile

A soldier may Loot their own tile as well as adjacent visible tiles (resolving
Q5 and extending D17). The soldier's own tile needs no vision check: its
occupant always sees the tile they stand on, regardless of facing or blindness.
Loose equipment and ammunition piles on the soldier's tile offer the same Loot
options as on an adjacent visible tile (D38, D41), so a soldier can pick them up
without moving first.

**Implication:** `lootOptionsFor` in `packages/engine/src/selectors.ts` includes
`soldier.tile` unconditionally (listed before adjacent tiles) and keeps the
`seesTile` check for adjacent tiles only. Because legal Loot prompts and
decisions change, the rules version is bumped from 3 to 4.

## D72 - Explicit deployment: every soldier is placed on a starting tile

The rulebook's deployment step is a real choice, not an implicit card order.
Every player must place all four soldiers on their own starting tiles before the
battle begins. The interactive muster flow ends with a dedicated deploy stage:
the real arena board is shown oriented for the local seat with that seat's four
starting tiles highlighted, and the four soldiers wait in a list beside it.
Players drag soldiers from the list onto tiles, drag placed tokens between tiles,
or select a soldier and then a tile. Dropping an unplaced soldier onto an
occupied tile bumps that occupant back to the tray; dragging a placed soldier
onto an occupied tile swaps the two. A placed soldier can be recalled to the
tray. Placement never changes a soldier's name, kit, armour, ammunition or
facing; facing is fixed toward the opponent.

The deploy stage lives inside the web muster flow, not the engine game phase
machine. A `tile: TileId | null` on each web roster soldier records placement
and is included in the draft; blank rosters and presets loaded in the muster
screen start with all tiles empty so every player places their own soldiers.
The AI and quick-start helpers use the conventional card-order deployment
(`defaultDeployment`). `toPlayerSetup` and `musterRosterToSetup` use the chosen
tiles instead of an index-to-`START_TILES` mapping, and both the web deployment
check and shared `validateMusterRoster(roster, player)` enforce that the four
tiles are a bijection onto that seat's zone.

Online, placement is private and travels inside the existing committed roster;
it is revealed with the roster only after both players have committed. A player
who finishes deploying sees the existing waiting screen while the opponent
still shops or places soldiers. No new online phase or record type is added.
Because old clients would ignore the tile field, the rules version is bumped
from 4 to 5 (`NET_PROTOCOL_VERSION` is unchanged). Restored drafts with missing
or duplicate tiles normalize unplaced soldiers back to the tray.

## D73 - Stances can be set during muster

Each soldier card in the muster screen includes a reaction-stance editor
beneath the Armour section, reusing the battle screen reaction card's shared
markup and styling rather than a separate compact widget: mode capsule with
icons, ranked preference rows with equipment glyphs and move-up/move-down/remove
controls, and an add dropdown for every legal reaction option. Generals usually
set a stance once, so setting it during muster avoids repeating it in round one.
The in-match stance controls remain available for later changes.

The muster roster stores an optional `stance` using gear references
(`kind`/`id` plus the natural Fist) instead of runtime item uids. When a soldier
has no explicit stance the default is derived from current gear (held shield
Parry first, then Dodge, with all melee reaction profiles queued). Editing a
stance stores it explicitly; later gear edits prune preferences for removed
gear and promote a newly held shield to the top of the defensive priority,
just as in battle. `SoldierSetup` and `musterRosterToSetup` / `toPlayerSetup`
carry the stance into `createGame`, which resolves gear references to runtime
item uids and validates the resulting stance.

Online, the optional stance travels inside the existing committed roster data.
Because old clients would ignore it and could start a different battle, the
rules version is bumped from 5 to 6 (`NET_PROTOCOL_VERSION` is unchanged).
Restored drafts without a stance keep their derived default or sanitize
preferences whose gear no longer exists.

## D74 - Grapple orders share the planning reach preview

Planned Grapple orders show the same reach envelope as planned Attacks, anchored
at the execution tile and facing after any earlier Move (and like Attacks, a
grappled soldier's Move stays a no-op before a first Break Free). Melee
coverage is the adjacent visible cone when the soldier has a free hand; a held
bolas adds ranged coverage from 2 tiles up to its `rangedGrapple` limit (3),
matching `grappleOptionsFor`. A soldier holding only bolas therefore previews
both layers; one whose hands are full with a bolas previews only the ranged
layer. Already-grappled enemies are not marked as possible Grapple targets.

**Implication:** `plannedGrappleGroups` in
`apps/web/src/match/plannedAttacks.ts` uses the shared reach-band builder and
grapple-specific modes, `attackReachOverlaysFor` combines Attack and Grapple
overlays, and the board stamps Grapple zones with a `GRP` mark alongside `ATK`
(staggered when both land on the same tile).

## D75 - Equal-distance firing lines are chosen at random

When two or more equally direct lines run from an attacker to a target (the
hex-edge tie case), the player no longer chooses between them. Attack and bolas
Grapple options collapse to one option per target/profile and carry every
distinct blocker sequence as `blockerVariants`. Executing that option picks one
variant uniformly with the seeded engine RNG; a single available line consumes
no RNG draw. The chosen line's blockers then feed the existing d4 blocking roll.

**Implication:** `pickBlockerVariant` in `packages/engine/src/runtime.ts` performs
the draw, so local play, online peers and replays select the same line. Attack
option labels keep `(N on line)` for a single line with blockers and show
`(random line)` when the option is a tie. The AI averages attack and grapple
scores over the equally likely variants. Because tie-breaking changes legal
options and execution RNG consumption, the rules version is bumped from 6 to 7
(`NET_PROTOCOL_VERSION` is unchanged).

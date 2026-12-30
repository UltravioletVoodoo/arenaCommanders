# Arena Commanders Rulebook

## Welcome to Arena Commanders

Arena Commanders is a 1v1 turn-based tactical battle management game that takes inspiration
from Chess and Dungeons and Dragons. It focuses on realism and the chaos and simultaneity of
events on the battlefield. You will take the role of a general commanding your army against
enemy forces, but your orders are not issued in real time, and your soldiers are 100% loyal to
follow your orders to the letter, even at the cost of their lives. Will your orders be
invalidated by clever moves from your opponent? Will your soldiers hesitate in their execution,
only to be cut down or riddled with arrows? Or will you rise to the occasion, devise cunning
strategies executed to perfection, and dominate your opponent's army, conquering all? There is
only one way to find out. Welcome to Arena Commanders, general. Good luck.

## How to Play

Arena Commanders is played in a cycle of mustering and deployment, then rounds of secret
planning and alternating execution. Each general commands four soldiers. The game ends when one
side has no surviving soldiers. The following sections cover the game from muster and
deployment through combat and the win condition. For details on specific rules, mechanics, and
equipment, see the **Rules** section.

## Muster

Each general begins with 50 coins and their own identical, finite shop. A general may spend
their coins on equipment for their four soldiers. Purchases are private and remain secret from
the other general until deployment. Unspent coins are lost, and equipment cannot be sold back.

Each general's shop contains:

| Item | Stock per general | Cost |
|---|---|---|
| Each weapon | 4 | See the Weapon List |
| Shield | 4 | 2 |
| Bolas | 4 | 2 |
| Each armour layer | 2 | See the Armour table |
| Arrows | 20 (two bundles of 10) | 1 per bundle |
| Bullets | 10 (one bundle of 10) | Free |

Equip each soldier from your purchases:

- A soldier may carry at most 3 weapons and tools, split between their hands and their pack.
- A soldier may wear at most one layer of each armour type.
- Every soldier has two hands. A one-handed weapon or tool uses one hand; a two-handed weapon
  uses both; a shield or bolas uses one; armour and ammunition use none. A soldier can hold up
  to two one-handed items, or one two-handed item. Other carried weapons and tools are stowed.
- Arrows and bullets are issued in whole bundles of 10 and belong to the individual soldier
  carrying them. Each soldier tracks their own arrow and bullet counts.
- Unarmed is a valid choice: a soldier with no melee-capable weapon can still fight with
  their Fist (see **Unarmed**).
- Each soldier's reaction stance and ordered preference list can be set during muster. A stance
  set at muster carries into the battle and can still be changed during any planning phase.

## Deployment

Each general places their four soldiers on the board in any order they wish. General 1 deploys
on tiles 5, 10, 11, and 16; General 2 deploys on tiles 9, 14, 15, and 20. Soldiers begin facing
their opponent.

Once both armies are deployed, all armour, injuries, equipment, and ammunition are open
information. Only each general's purchases were secret, and that secrecy ends at deployment.

## Combat

Combat follows a cyclical pattern of two phases: **Planning** and **Execution**.

### Planning

In the planning phase, each general secretly writes 2 orders for each of their soldiers from
the list of available orders in the **Orders** section below. A general also chooses each
soldier's reaction stance (see **Reactions**). Plans are written in secret and are not revealed
to the opponent until the soldier activates.

Only two orders require details to be written during planning:

- **Move** records the path and the final facing.
- **Switch Equipment** records which held item to stow and which stowed item to draw.

Attack, Grapple, Loot, and Give choose their targets, modes, and items at runtime from whatever
is legal at that moment. If an order has no legal option when it executes, it is wasted.

**Move paths.** A Move order commits to an explicit path written by the general from the
soldier's current tile, within the soldier's movement speed. Other soldiers are ignored when
the path is written, since they may move before the order executes. The final facing is also
chosen when the order is written. A zero-step path rotates the soldier in place, spending the
order.

Within one general's plan, no two soldiers may have the same final Move destination. A
multi-Move route may pass through another soldier's final destination as an intermediate
waypoint, but the soldier's last Move order determines their destination. A zero-step rotation
counts as ending on the soldier's own tile. The two sides may target the same tiles as each
other because plans are written in secret.

### Execution

Execution alternates single-soldier activations until every surviving soldier on both sides has
acted once. That ends the round, and a new planning phase begins.

At the start of each activation:

1. If both sides have unacted soldiers, flip the Turn Indicator Coin. The general it indicates
   chooses one of their unacted soldiers to activate.
2. If only one side has any unacted soldiers, do not flip the coin. That general activates each
   of their remaining soldiers in any order they choose.

The same general may win several flips in a row; that is intended.

When a soldier activates, both of their orders are revealed together and resolved back-to-back.
Orders are binding: a soldier follows the revealed orders as written and cannot skip or replace
them. The soldier's reaction stance remains hidden until a reaction is actually used.

When a soldier executes a Move, they walk their committed path one step at a time. Reaction
windows are evaluated at each step before the mover leaves the current tile. If the next step
is occupied when the soldier reaches it, or is no longer adjacent, the walk stops on the
current tile; the soldier does not reroute. The committed final facing is applied when the
soldier reaches the end of the path or stops blocked. If a reaction kills the soldier before the
step completes, the remaining steps and the committed facing are discarded.

A grappled soldier cannot move or change facing. A Move order does nothing while grappled,
unless a first Break Free order has already ended the grapple, in which case a second-slot Move
(including a rotation) works normally.

### How to Win

The battle is checked **at the end of the round**, after every surviving soldier's orders have
resolved. A side with no living soldiers loses. If both sides have no living soldiers, the
battle is a draw.

A soldier who kills the last enemy does not end the battle immediately. Dead soldiers' remaining
orders are skipped, but living soldiers still execute their programmed orders until the round
ends. Those orders can include friendly fire that changes the final result, or creates a draw
that would otherwise have been a victory.

A general may concede at any time, ending the battle as an immediate defeat.

There is no round limit and no stalemate rule. A position in which neither side can hurt the
other simply continues until one side has no survivors, both sides have no survivors, or a
general concedes.

## Rules

### Injuries

When a soldier is damaged, they accrue injuries. The type and severity of an injury depend on
the attack, the roll of the d20, and the target's armour.

#### Injury Types

There are 3 injury types, corresponding to the damage type taken by the soldier: slashing,
piercing, and bludgeoning.

#### Injury Severities

The severity of an injury is determined by 2 factors: a dice roll and armour.

**Dice Roll.** When a soldier is hit by an attack, the attacker rolls a 20-sided die (d20). This
sets the baseline severity:

| Roll | Result |
|---|---|
| 1 | The attack misses. No injury and no armour damage. |
| 2-7 | Minor injury |
| 8-13 | Major injury |
| 14-19 | Critical injury |
| 20 | Instant death |

A natural 20 kills outright regardless of armour.

#### Attack Resolution Order

When an attack resolves, apply these steps in order:

1. Before the d20 is rolled, the actual target may use their committed defensive stance to
   Dodge or Parry. A successful Dodge avoids the blow entirely: no injury and no armour damage.
   A Parry avoids the blow entirely but costs the parrying item 1d4 HP regardless of the d20
   result, even a natural 1; at 0 HP the item is destroyed. Neither causes armour damage. Brutal
   can still leave a minor injury through a Parry; see step 7.
2. If the attack was not avoided, roll the d20. A natural 1 is a miss: no injury and no armour
   damage. A natural 20 is instant death, regardless of armour.
   Otherwise the roll sets the baseline severity: 2-7 minor, 8-13 major, 14-19 critical.
3. **Deadly** upgrades the injury one step against a target wearing no armour: minor becomes
   major, major becomes critical, and critical becomes instant death.
4. **Protection** from worn armour of the matching type reduces the injury severity by that
   amount, to a minimum of no injury.
5. If the attack's damage type matches the vulnerability of the outermost worn armour layer,
   that layer is damaged: every protection value on that layer is reduced by 1. This still
   happens when the injury is reduced to none. If the attack has a secondary damage type, use
   whichever of the primary or secondary damage type matches the vulnerability; this choice is
   automatic and the attacker does not choose between them.
6. An armour layer fails after a number of damage events equal to its grade (Gambeson 1,
   Chainmail 2, Full Plate 3), regardless of its remaining protection values. It falls away and
   stops counting toward weight, and the next layer becomes the outermost layer.
7. **Brutal**: armour or a Parry that would have prevented all damage leaves a minor injury of
   the attack's damage type instead. A Dodge is not affected; it avoids the attack entirely.

#### Armour and its Effect on Injuries

Armour serves to reduce the severity of injuries from their baseline. Armour provides
protection against damage types in tiers, with each tier reducing the injury severity by 1 to a
minimum of 0 (no injury). Examples:

1. A soldier wearing a Gambeson is hit with a Major Slashing injury.
   - Gambeson offers tier 1 slashing protection.
   - The injury is reduced by 1 severity.
   - The soldier receives a Minor Slashing injury.
2. A soldier wearing a Gambeson is hit with a Major Bludgeoning injury.
   - Gambeson offers tier 2 bludgeoning protection.
   - The injury is reduced by 2 severity.
   - The soldier receives no injury.
3. A soldier wearing Full Plate and a Gambeson is hit with a Critical Slashing injury.
   - Gambeson offers tier 1 slashing protection.
   - Full Plate offers tier 3 slashing protection.
   - The soldier has a combined total of tier 4 slashing protection.
   - The injury is reduced by 4 severity.
   - The soldier receives no injury.
4. A soldier wearing no armour is hit with a Critical Slashing injury.
   - The soldier has no protection.
   - The soldier receives a Critical Slashing injury.

#### Injury List

There are a total of 9 ways that a soldier can be wounded on the battlefield. Injuries stack, so
a soldier with a Minor Slashing injury and a Minor Piercing injury suffers the penalties from
both injuries.

**Slashing Injuries**

| Severity | Injury | Effect |
|---|---|---|
| Minor | Bleeding | Starts a bleeding condition. At the end of each of the soldier's own activations, beginning with the soldier's next activation after bleeding starts, add one Bleeding injury to their total until they die or use Stop Bleeding. Stop Bleeding removes the condition but not the Bleeding injuries already suffered. |
| Major | Flesh Wound | Add an additional 7 to your miss chance. Normally a miss is 1; with one Flesh Wound it is 1-8; with two it is 1-15. |
| Critical | Severed Arm | You lose one arm, chosen by the victim. Anything held in that arm is dropped on the soldier's tile. If one hand is empty, choosing the empty arm keeps the item in the other hand. If both hands hold items, choosing either arm drops that arm's item. If holding a two-handed weapon, either choice drops it. With one arm remaining, the soldier has one hand: they can use one one-handed item but cannot use two-handed weapons or dual-wield. |

**Piercing Injuries**

| Severity | Injury | Effect |
|---|---|---|
| Minor | Impaled | Encumbrance goes up by 1 per Impaled injury, with no cap. |
| Major | Blinded | Lose one remaining outer sector of your vision cone at random. If only one outer sector remains, that one is lost. That side of the vision cone is clipped. |
| Critical | Punctured Organ | You plan only 1 order per activation instead of 2. If you are injured while a two-order plan is already written, you choose which one of those two orders to execute when you activate. |

**Bludgeoning Injuries**

| Severity | Injury | Effect |
|---|---|---|
| Minor | Dazed | Swap the two orders of the soldier's next full activation. If suffered partway through the soldier's own activation, the swap waits for their next activation. The injury expires at the end of the round in which that swapped activation happens, and stops counting toward the death total when it expires. |
| Major | Broken Leg | Movement speed is reduced to half of normal (rounded down) with one Broken Leg. Two or more Broken Legs set movement speed to 0. |
| Critical | Concussed | You can no longer take reactions. |

#### Soldier Death

Soldiers die and are no longer able to fight when they have sustained too many injuries. Each
injury category has a maximum threshold; if the soldier reaches that threshold, they die:

| Injury severity | Death threshold |
|---|---|
| Minor | 4 |
| Major | 3 |
| Critical | 2 |

As represented in the table above, if a soldier reaches 4 minor, 3 major, or 2 critical
injuries, they die. Death is checked whenever a new injury is added, including during an
activation. This means the maximum number of injuries a surviving soldier can have is 6: 3
minor, 2 major, and 1 critical, all just below the threshold for death. Although such a soldier
would have a very difficult time accomplishing any goals with so many penalties.

Alternatively, as expressed in the Dice Roll section above, if the attacker rolls a 20 on their
attack roll, the target soldier dies instantly regardless of their current injuries or armour.

When a soldier dies, they are removed from the battlefield. Their held and stowed weapons and
tools, and all remaining ammunition they carried, become loose equipment on the tile where they
died. Worn armour is unusable scrap and is discarded rather than becoming lootable equipment.

### Orientation

Soldiers can only see what is in front of them. Specifically, uninjured soldiers can see the
tile directly in front of them, as well as one to either side. They cannot see any of the 3
tiles behind them. Soldiers can also see any tiles beyond those in a 120-degree cone extending
to the edges of the board; the cone's edge rays pass through the two flanking tiles, and a
target on either edge ray is visible. A tile beyond an edge ray is not visible.

Orientation is a critical mechanic in Arena Commanders. Soldiers can only interact with things
they can see. Many actions, reactions, and equipment mention that the soldier must be able to
see the target for the ability to function.

### Actions

There are 2 types of actions that a soldier can take on the battlefield: **Orders** and
**Reactions**.

#### Orders

Orders are written by generals and given to soldiers at the top of each round, during planning.
Each soldier is given exactly 2 orders every round by their general, unless an injury restricts
them to 1. On a soldier's activation, their orders are revealed and carried out in sequence.

Soldiers must follow the instructions of their orders as written and cannot deviate from them.
However, some orders involve decisions the soldier makes on the fly, as long as those decisions
do not conflict with the order. These personal decisions are called **Runtime Decisions**. They
are listed alongside each order below.

| Order | Soldier Action | Runtime Decisions |
|---|---|---|
| Move \<Path\> \<Facing\> | The soldier walks their specified path, stopping if the path is blocked. A zero-step path rotates the soldier in place. | None. The path and final facing are committed when the order is written. |
| Attack | The soldier attacks an enemy they can see within reach or range. | Choose the target and the weapon and mode used, if multiple legal options exist. If the attack is a Flurry, both targets are declared up front. If there is no legal target, the order is wasted. |
| Grapple | The soldier grapples a visible enemy: a melee grapple requires an adjacent target and one free hand; a ranged grapple with bolas requires a visible, ungrappled target 2-3 tiles away and follows the distance-attack rules. | Choose the target and whether this is a melee grapple or a bolas throw. A bolas throw follows the chosen line and blocking rules. |
| Break Free | The soldier immediately frees themself from a grapple. If the grapple was a bolas grapple, the bolas falls onto the soldier's tile as loose equipment. | None. |
| Switch Equipment \<Stow\> \<Draw\> | The soldier stows up to 1 held item and draws up to 1 stowed item. At least one item must be stowed or drawn. Worn armour cannot be removed. | None. The items to stow and draw are chosen when the order is written. |
| Loot | The soldier loots their own tile, or an adjacent visible tile holding loose equipment, and collects 1 item. They may instead take all ammunition of one type from that tile. Loose equipment includes what a soldier carried when they died; worn armour is unusable scrap and cannot be looted. | Choose the source, the specific item or ammunition type to take, and whether to stow or draw the item. |
| Give | The soldier gives a visible adjacent allied soldier one held or stowed weapon or tool, or any whole number of arrows or bullets up to their own count. Armour cannot be given. | The giver chooses the target, item, or ammunition amount. The receiver chooses to stow or draw the item, if their hands allow. Ammunition simply adds to the receiver's pool. |
| Do nothing | The soldier does nothing. | None. |

**Grapple details**

- A grapple is automatic: no attack roll is made, and the target cannot Dodge or Parry it.
- A melee grapple requires a free hand and an adjacent target. It occupies that hand until the
  grapple ends. A soldier with both hands free may maintain two melee grapples, one per hand,
  against two different enemies. A melee grapple lasts until the start of the grappler's next
  turn, and ends early if the grappler dies or is no longer adjacent to the victim.
- A ranged grapple uses bolas. It requires a visible, ungrappled target 2-3 tiles away and uses
  the distance-attack blocking rules. If a blocker intercepts the throw, the blocker becomes
  the grappled victim. The bolas lasts until the victim executes Break Free, then drops onto
  the victim's tile. A bolas cannot grapple an adjacent target; if a blocking roll redirects
  the throw onto an adjacent blocker, or onto a target that is already grappled, the bolas
  drops harmlessly on that tile instead.
- A soldier can be under only one grapple at a time, and a new grapple cannot target an already
  grappled soldier.
- A grappled soldier cannot change tiles or rotate in place, cannot Dodge or Parry, and cannot
  use a Move order while the grapple is active. They can still Attack, use other reactions, and
  execute non-Move orders, including Break Free.
- A soldier with both hands full cannot plan a Grapple order unless their first order can free
  a hand (an Attack that throws a held weapon, or a Switch Equipment order that stows an item).
  In that case Grapple may be planned as the second order.

#### Reactions

Every soldier can take up to **one reaction per round**. Reactions exist outside of orders and
can occur at any time, even during another soldier's activation. A reaction attack is a normal
attack, and can itself be answered by the target's remaining reaction if they can see the
attacker.

**Reaction stance.** Each soldier chooses a reaction stance during muster, and can change it
during any planning phase. The stance is kept secret with their orders, is revealed only when a
reaction is used, and is sticky between rounds until changed. The default is Defensive with
Dodge, except
that a soldier holding a shield defaults to Parry with that shield first, with Dodge as the
fallback. Drawing or picking up a shield during play immediately moves Parry with that shield
to the top of the defensive priority. There are two stances:

- **Aggressive** — The soldier never uses their reaction to Dodge or Parry. When an Opportunity
  Attack or Pre-Emptive Strike triggers for them, they use their reaction on the first
  preference in their listed order that is legal at that moment. If several soldiers can react
  to the same step, resolve them one at a time in fixed soldier order, stopping if the mover
  dies.
- **Defensive** — The soldier never uses their reaction for Opportunity Attacks or Pre-Emptive
  Strikes. When an attack lands on them (after any blocking roll, before the d20 is rolled),
  they use the first legal preference in their listed order: Dodge or Parry with a named held
  item. If no preference is legal, they take the hit and keep the reaction unspent.

Reactions are committed blind: a stance is chosen before the dice are rolled and before the
soldier knows whether an attack will come at all.

| Reaction | Trigger | Effect |
|---|---|---|
| Dodge | A soldier that you can see attacks you. | Defensive stance. Roll 1d4; if the result is higher than your encumbrance level, you completely avoid the attack. Unavailable while grappled. Dodge is not offered at encumbrance level 4 or higher, where no d4 can exceed your level. |
| Parry | A soldier that you can see attacks you. | Defensive stance. Sacrifice a held weapon without Cannot Parry, or a held shield, to completely avoid the attack. The item loses 1d4 HP regardless of the attack roll, even on a natural 1. At 0 HP the item is destroyed. Unavailable while grappled. |
| Opportunity Attack | An enemy leaves your reach while you have a melee weapon in your hands, or are unarmed with your Fist. | Aggressive stance. You must be able to see the enemy. Attack the enemy, resolving as normal. A spear's reach is exactly 2 tiles, so an enemy closing from 2 tiles to 1 leaves its reach. A longbow can make this attack using its Improvised Weapon bash; a Fist can make one. |
| Pre-Emptive Strike | An enemy enters your reach while you hold a melee weapon longer than theirs. | Aggressive stance. You must be able to see the enemy. Compare each soldier's longest held melee weapon length (unarmed counts as 0). If yours is longer, you may attack the enemy as normal. Reach comes from the weapon used. A Fist (length 0) never triggers a Pre-Emptive Strike. |
| Stop Bleeding | While bleeding, at the end of your own activation. | Spend your reaction to stop the bleeding condition. Bleeding injuries already suffered remain and still count toward death. This is the only reaction chosen during an activation rather than from the committed stance. |

Reaction attacks use the weapon's full profile and properties, just like an Attack order: a
slashing dagger reaction is a Flurry, a piercing dagger can Backstab if the target cannot see
the reactor, a longsword resolves its mode automatically against the target's outermost armour,
and Brutal, Deadly, Improvised Weapon, and Reaching all apply.

### Equipment

**Hands, carrying, and stowing.** Every soldier has two hands. A one-handed weapon or tool uses
one hand; a two-handed weapon uses both; a shield or bolas uses one hand; armour and ammunition
use none. A soldier can hold up to two one-handed items, or one two-handed item. Items not
held are stowed in the soldier's pack. Only held items can be used for attacks, parries, and
reactions; stowed items must be drawn with Switch Equipment.

At deployment a soldier carries at most 3 weapons and tools across hands and pack. In battle
there is no fixed limit on carried weapons and tools beyond what the soldier can bear: any
number may be carried, limited only by encumbrance. Worn armour is limited to one layer per
type and can never be removed in battle; looted armour cannot be worn. Ammunition is a
separate count per soldier.

Drawing a one-handed item requires one free hand; drawing a two-handed weapon requires both
hands free after any stow. A Switch Equipment order must stow or draw at least one item.

Loose equipment does not block movement or occupancy. Multiple items and ammunition piles may
share a tile, and living soldiers can enter and stand on a tile containing them. Only living
soldiers block movement and tile occupancy.

#### Encumbrance

Encumbrance is a measure of how much weight a soldier is carrying. It has 4 breakpoints which
affect a soldier's ability to dodge and overall movement speed:

| Encumbrance Level | Weight | Base Movement Speed |
|---|---|---|
| 0 | Less than 20 pounds | 4 |
| 1 | At least 20 pounds, but less than 60 pounds | 3 |
| 2 | At least 60 pounds, but less than 120 pounds | 2 |
| 3 | At least 120 pounds | 1 |

Every Impaled injury increases the soldier's encumbrance level by 1, with no cap. At
encumbrance level 4 or higher, base movement speed is 0 and Dodge is impossible. All carried
gear counts toward weight: held and stowed weapons and tools, worn armour, and all arrows and
bullets the soldier carries. Failed armour no longer contributes weight.

**Broken Leg:** With one Broken Leg, movement speed becomes half the normal encumbrance speed
(rounded down). With two or more Broken Legs, movement speed becomes 0. Speed 0 is not death:
the soldier can still rotate in place with a Move to their own tile and can still attack.

#### Armour

Armour provides protection to soldiers on the battlefield. It reduces the severity of injuries.
A table of all available armour and its metadata follows:

| Armour Name | Shop Cost | Weight | Protection | Vulnerability |
|---|---|---|---|---|
| Unarmoured | 0 | 0 | None | None |
| Gambeson | 5 | 20 | Slashing 1, Bludgeoning 2 | Slashing |
| Chainmail | 10 | 50 | Slashing 2, Piercing 2 | Piercing |
| Full Plate | 20 | 100 | Slashing 3, Piercing 2, Bludgeoning 2 | Bludgeoning |

**Armour Stacking.** Armour cannot be stacked with armour of the same type. However, armour of
different types can be stacked. Worn layers are ordered lightest to heaviest; the heaviest worn
layer is the outermost layer.

Permitted:

- Gambeson
- Gambeson + Chainmail
- Gambeson + Full Plate
- Gambeson + Chainmail + Full Plate
- Chainmail
- Chainmail + Full Plate
- Full Plate

Not permitted:

- Gambeson + Gambeson
- Chainmail + Chainmail
- Full Plate + Full Plate

**Protection.** Armour provides protection equal to the combined protection of all worn layers
against the relevant damage type. For example, a soldier about to receive a Critical Slashing
injury while wearing Chainmail receives only a Minor Slashing injury: Chainmail's slashing
protection is 2, reducing the severity from critical to major to minor.

Examples of stacking protection:

- Gambeson: Slashing 1, Bludgeoning 2.
- Chainmail: Slashing 2, Piercing 2.
- Gambeson + Chainmail: Slashing 3, Piercing 2, Bludgeoning 2.
- Gambeson + Chainmail + Full Plate: Slashing 6, Piercing 4, Bludgeoning 4.

**Vulnerability.** Every armour layer is vulnerable to a damage type. If an attack's damage
type matches the vulnerability of the outermost worn layer, that layer is damaged and every
protection value it provides is reduced by 1. The armour is damaged even when the injury is
reduced to severity 0. A successful Dodge or Parry avoids the attack entirely, including any
armour damage; otherwise, your armour protects you and may be damaged. If an attack has a
secondary damage type, the primary or secondary damage type that matches the vulnerability is
used for this check automatically; the attacker does not choose between them.

Example: a soldier wearing Full Plate is vulnerable to bludgeoning damage. A slashing or
piercing strike leaves the armour unaffected, but a bludgeoning strike damages it. After one
bludgeoning hit, Full Plate's protection changes from Slashing 3, Piercing 2, Bludgeoning 2 to
Slashing 2, Piercing 1, Bludgeoning 1.

**Destruction of Armour.** Each armour layer has a grade equal to the number of damage events
it can suffer before failing:

| Armour Name | Times Damaged to Fail |
|---|---|
| Gambeson | 1 |
| Chainmail | 2 |
| Full Plate | 3 |

Each time a layer is damaged, its protection values each decrease by 1. When the number of
damage events reaches its grade, the layer fails: it falls away, is discarded as unusable
scrap, and no longer contributes protection or weight. The next remaining layer becomes the
outermost layer and determines the soldier's new vulnerability. If no layers remain, the
soldier is unarmoured.

**Vulnerability when Stacking Armour.** When stacking armour, the outermost layer determines
vulnerability, and only the outermost layer is damaged by attacks. As layers fail, the next
layer becomes outermost and changes the vulnerability.

Example: a soldier wearing a Gambeson, Chainmail, and Full Plate has:

- Slashing protection 6 (1 + 2 + 3)
- Piercing protection 4 (0 + 2 + 2)
- Bludgeoning protection 4 (2 + 0 + 2)
- Vulnerability to bludgeoning damage, determined by the outermost layer, Full Plate.

After 3 bludgeoning damage events, Full Plate fails and falls away. The soldier's remaining
protection is Slashing 3, Piercing 2, Bludgeoning 2, and their vulnerability is now piercing,
determined by the Chainmail. After 2 piercing damage events, the Chainmail fails and falls
away. The soldier's remaining protection is Slashing 1, Bludgeoning 2, and their vulnerability
is slashing, determined by the Gambeson. After 1 slashing damage event, the Gambeson fails and
the soldier no longer gains any benefit from armour.

#### Weapons

Weapons are used by soldiers to inflict injuries, devastate opponents, and conquer the
battlefield. All weapons can be used with the Attack order or as a reaction attack. Each Attack
order makes one attack with one chosen held weapon; holding two one-handed weapons gives no
extra attack and only lets the soldier choose the better weapon for each target and Parry.
Shields and bolas cannot be used to make attacks; Flurry is the only multi-attack. A weapon's
**length** is used to determine Pre-Emptive Strikes; its **reach** determines which tiles it can
attack in melee.

- Lengths: Dagger 0; Axe, Longsword, Warhammer, Katana, Longbow 1; Spear 2; unarmed 0. A
  soldier holding two weapons uses the longer one.
- Normal melee weapons have reach 1: they can attack adjacent tiles. The Spear's Reaching
  property makes its reach exactly 2: it cannot attack adjacent targets, and cannot make
  Opportunity Attacks or Pre-Emptive Strikes against adjacent enemies.
- A longbow's Improvised Weapon bash has reach 1 and length 1. A Fist has reach 1 and length 0.

##### Attacking at a Distance

Some weapons and tools can attack their foes at a distance. A distance attack requires a
visible target **2 or more tiles away and within range**. Distance attacks cannot target an
adjacent enemy. A weapon with a separate melee profile can still attack adjacently with that
profile; a sling and bolas cannot attack adjacent targets at all. A weapon cannot use its ranged
or thrown mode against a target its own melee profile can already reach; use the melee attack
instead. When there are multiple equally direct lines from the attacker to the target, the
game chooses one of them at random (using its seeded random roll); this is not a player choice.

If there are soldiers between the attacker and the intended target, the attack may hit an
unintended target instead. Any soldier other than the attacker and intended target standing on
the chosen line blocks, whether ally or enemy. Roll 1d4 and count the soldiers on the line
starting from the attacker:

- 1 hits the first blocking soldier.
- 2 hits the second blocking soldier.
- And so on.
- If the roll is greater than the number of blocking soldiers, the intended target is hit.

With 4 or more blocking soldiers, the intended target cannot be hit: the d4 always selects one
of the blockers. The selected blocker becomes the actual target of the attack and resolves
fully against them, including their reactions and armour. Only the actual target may Dodge or
Parry, and only if they can see the attacker. If the attack is avoided or misses, the intended
target is unaffected.

Examples:

- A ranged attack is fired at a soldier with no one between the attacker and target: the
  intended target is hit.
- A ranged attack is fired with one blocker between attacker and target: roll 1d4. On a 1 the
  blocker is hit; on 2, 3, or 4 the intended target is hit.
- A ranged attack is fired with two blockers between attacker and target: roll 1d4. On a 1 the
  first blocker is hit; on a 2 the second blocker is hit; on 3 or 4 the intended target is hit.

A thrown weapon always leaves the thrower's inventory. If it hits, misses, or is intercepted
by a blocker, it lands on the actual target's tile as loose equipment.

##### Weapon Properties

There are a variety of special properties that can be associated with weapons:

| Property | Effect |
|---|---|
| Primary Damage | The damage type used to determine injuries given to the target of an attack, and to determine if armour is damaged. |
| Secondary Damage | This can be used instead of Primary Damage to determine if armour is damaged. |
| 1 Handed | This weapon only requires 1 hand to use. |
| 2 Handed | This weapon requires 2 hands to use. |
| Ranged \<distance\> | This weapon can be used to make attacks at a distance up to the listed number of tiles. Distance attacks must target 2 or more tiles away. |
| Throwable | This weapon can be thrown up to 3 tiles away, using the distance-attack rules. The attack removes the weapon from the soldier's inventory; the weapon lands on the actual target's tile. A thrown weapon cannot target an adjacent enemy. A thrown dagger always deals piercing damage; Flurry and Backstab do not apply to a throw. |
| Requires Ammunition | This weapon can only be used while matching ammunition is available. Each ranged attack consumes one unit of ammunition. |
| Cannot Parry | This weapon cannot be used to take the Parry reaction. |
| Versatile | On each attack, the weapon automatically uses piercing damage (with no secondary damage type) when the target's outermost worn armour layer is vulnerable to piercing. Otherwise it uses slashing damage with bludgeoning secondary damage. An unarmoured target is hit for slashing damage. The attacker does not choose a mode. |
| Brutal | When an opponent's armour or Parry would have prevented all damage, they instead take a minor injury of the attack's damage type. A successful Dodge is not affected. |
| Deadly | When attacking an opponent wearing no armour, injuries are upgraded one step: Minor becomes Major, Major becomes Critical, and Critical results in instant death. |
| Reaching | This weapon can only attack targets that are exactly 2 tiles away. It cannot attack adjacent targets and cannot make Opportunity Attacks or Pre-Emptive Strikes against adjacent enemies. |
| Flurry | When making a slashing melee attack with this weapon, attack twice, with each attack's resulting injury downgraded by one severity level: Critical to Major, Major to Minor, and Minor to No Injury. Each attack is a complete attack resolution with its own d20 and armour check, and each natural 20 is downgraded to a Critical injury rather than instant death. Both targets are declared together before the first attack rolls; they may be the same or different enemies within reach. If a declared target dies before its attack resolves, that attack is wasted. The defender may react to each attack, but still has only one reaction per round. |
| Backstab | When making piercing attacks from outside the target's vision cone, ignore the target's armour: it provides no protection and is not damaged. A thrown dagger cannot Backstab. |
| Improvised Weapon | This weapon can make a melee attack without consuming ammunition. The Longbow's improvised attack is a two-handed, length 1, reach 1 attack that deals bludgeoning damage, using normal d20 and armour rules. Each improvised attack damages the bow by 1 HP, exactly as if it had parried. A longbow with 0 HP is destroyed. A longbow can also make Opportunity Attacks and Pre-Emptive Strikes with this attack, and can still be used to Parry. |

##### Weapon List

| Name | Cost | Weight | HP | Primary | Secondary | Length | Properties |
|---|---|---|---|---|---|---|---|
| Longsword | 10 | 20 | 4 | Slashing | Bludgeoning | 1 | 1 Handed, Versatile |
| Axe | 2 | 10 | 2 | Bludgeoning | Slashing | 1 | 1 Handed, Throwable |
| Warhammer | 3 | 30 | 2 | Bludgeoning | None | 1 | 2 Handed, Brutal |
| Katana | 3 | 10 | 1 | Slashing | None | 1 | 2 Handed, Deadly |
| Spear | 1 | 10 | 2 | Piercing | None | 2 | 2 Handed, Throwable, Reaching |
| Dagger | 1 | 5 | 1 | Slashing or Piercing | None | 0 | 1 Handed, Throwable, Flurry, Backstab |
| Longbow | 5 | 10 | 2 | Piercing | None | 1 | 2 Handed, Ranged 5, Requires Ammunition, Improvised Weapon |
| Sling | 1 | 5 | None | Bludgeoning | None | 0 | 1 Handed, Ranged 3, Requires Ammunition, Cannot Parry |

**Dagger modes.** A melee dagger attack chooses slashing or piercing damage per attack. A
slashing melee attack automatically becomes a Flurry of two attacks. A piercing melee attack is
a single attack and may Backstab. A thrown dagger always deals piercing damage, cannot Flurry,
and cannot Backstab.

**Longsword modes.** A longsword chooses its mode automatically for each attack. If the
target's current outermost worn armour layer is vulnerable to piercing, the attack deals
piercing damage with no secondary damage type. Otherwise it deals slashing damage with
bludgeoning secondary damage, including against an unarmoured target. With stacked armour, only
the current outermost layer matters; the automatic mode changes after that layer fails. The
same rule applies to reaction attacks, resolved against the reacting soldier's target.

**Longbow and Sling ammunition.** A longbow requires arrows and has range 5; a sling requires
bullets and has range 3. Each ranged attack consumes one matching ammunition unit. If a soldier
has no ammunition, the weapon cannot make ranged attacks. A sling cannot be used to Parry; a
longbow can.

##### Unarmed

A soldier holding no item capable of a melee attack is **unarmed** and fights with their Fist:
a melee attack with reach 1, length 0, bludgeoning damage, no properties, and unlimited
durability. The Fist can be chosen for an Attack order or an Opportunity Attack and can be
named in an aggressive stance. Because a Fist has length 0, it never triggers a Pre-Emptive
Strike.

A Fist attack that hits — including one that is then parried or reduced to no injury by armour
— also causes the attacker to suffer a minor bludgeoning injury (Dazed) after the defender's
outcome resolves. A missed Fist attack or an attack avoided by Dodge does not cause this
recoil. The recoil goes through the normal injury pipeline, counts toward death, and can kill
the attacker.

#### Tools

Tools are equipment used by soldiers that fill miscellaneous goals rather than dealing direct
damage. Tools cannot be used to Parry, unless otherwise specified.

**Tool Properties**

| Property | Effect |
|---|---|
| Can Parry | This tool can be used to parry attacks the same as a weapon. |
| Ranged Grapple | This tool can be thrown at any visible, ungrappled enemy soldier 2-3 tiles away. It uses the distance-attack rules and grapples the target until they execute Break Free. |
| Ammunition \<Weapon Name\> | This tool serves as ammunition for the specified weapon. It is consumed when the weapon makes ranged attacks. |
| Bundled | This tool is sold in bundles of 10 for the price listed in this table. It cannot be purchased outside of a bundle. |

**Tool List**

| Tool | Cost | Weight | Durability | Properties |
|---|---|---|---|---|
| Shield | 2 | 20 | 5 | Can Parry |
| Bolas | 2 | 10 | None | Ranged Grapple |
| Arrow | 1 | 1 | None | Ammunition Longbow, Bundled (10 per bundle) |
| Bullet | 0 | 5 | None | Ammunition Sling, Bundled (10 per bundle) |

Bolas are thrown using the distance-attack rules: a visible, ungrappled target 2-3 tiles away,
blocking rolls from intervening soldiers, and a blocker becoming the grappled victim if
intercepted. Bolas cannot target an adjacent enemy. If a bolas throw is redirected onto an
adjacent blocker or a blocker who is already grappled, the bolas drops harmlessly on that tile.
When a bolas grapple ends, the bolas falls onto the victim's tile as loose equipment.

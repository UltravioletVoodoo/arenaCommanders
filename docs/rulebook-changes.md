# Changes from the Original Rulebook

This page summarizes the key differences between the live Arena Commanders rulebook and the
original tabletop rulebook preserved in the archive tab. It is a guide to the rule changes,
not a line-by-line diff.

## Presentation and Setup

- Physical components, cards, tokens, pencils, and the tabletop setup procedure are no longer
  part of the rulebook.
- Muster replaces tabletop shopping and equipping: each general has 50 coins and an identical
  finite shop, with stock and ammunition bundle limits spelled out.
- Purchases are secret until deployment; once both armies are deployed, all armour, injuries,
  equipment, and ammunition are open information.
- Ammunition is tracked per soldier, is bought in bundles of 10, and counts toward carried
  weight.

## Planning and Order Execution

- A **Move** order records the explicit path and final facing during planning. The original let
  the player choose the path and final orientation at runtime.
- The general writes the path directly, up to movement speed. Other soldiers are ignored while
  planning the path; if the board changes before execution, a blocked walk stops on the
  previous tile without rerouting.
- A zero-step Move to the soldier's own tile is a rotation in place and spends the order.
- No two soldiers on the same side may have the same final Move destination, though intermediate
  waypoints may overlap another soldier's destination. Opposite sides may still share
  destinations because plans are secret.
- Only Move and Switch Equipment carry their details in the written order. Attack, Grapple,
  Loot, and Give choose targets, modes, and items at runtime.
- **Halt is removed.** Once orders are revealed, they are binding and execute in sequence.
- **Punctured Organ** now restricts planning to one order slot instead of letting a soldier pick
  one of two pre-written orders at runtime. If the injury arrives after a two-order plan was
  written, the soldier still chooses one of those two orders when activating.
- A grappled soldier cannot move or rotate until a Break Free order ends the grapple; a second
  order can then be a Move or rotation.

## Reactions

- Reactions are no longer chosen at will during execution. Each soldier commits to a reaction
  **stance** during planning: Aggressive uses Opportunity Attacks and Pre-Emptive Strikes;
  Defensive uses Dodge and Parry. The stance can also be set during muster, is sticky between
  rounds until changed, stays hidden until a reaction is used, and follows a preference order
  written with the plan.
  A held shield defaults to Parry with that shield first, then Dodge; otherwise Dodge is the
  default. Drawing or picking up a shield during play immediately puts Parry with that shield
  first.
- Every soldier still has only one reaction per round, and a reaction attack can be answered by
  the target's own remaining reaction.
- **Stop Bleeding** is now used at the end of the bleeding soldier's own activation. It removes
  the bleeding condition, but does not remove Bleeding injuries already suffered; those still
  count toward death.
- Dodge is no longer offered at encumbrance level 4 or higher, where no d4 can exceed the level.
- Opportunity Attacks and Pre-Emptive Strikes are filtered by visibility, use the weapon's full
  properties, and are resolved per movement step before the mover completes that step.
- A longbow can make reaction attacks with its Improvised Weapon bash; a Fist can make
  Opportunity Attacks; a spear's exact reach of 2 means closing from 2 tiles to 1 provokes an
  Opportunity Attack.

## Combat, Injuries, and Armour

- The attack resolution order is spelled out explicitly: reaction timing, natural 1 and natural
  20 results, Deadly, armour protection, armour damage, layer failure, and Brutal.
- **Brutal** still leaves a minor injury through armour or a Parry, but not through a Dodge.
- **Backstab** ignores armour completely, for both protection and armour damage.
- Armour vulnerability uses the outermost worn layer only; damaging it reduces every protection
  value on that layer by 1 even when the injury is reduced to zero. Primary or secondary damage
  may be used for the check.
- The original worked armour-stacking examples had arithmetic errors. The live rulebook uses the
  armour table totals and shows the corrected stacking examples.
- **Bleeding** starts its recurring injury at the end of the soldier's next activation after the
  condition begins.
- **Dazed** swaps the orders of the soldier's next full activation and expires at the end of the
  round in which that activation happens; if suffered mid-activation it waits for the next full
  activation.
- **Severed Arm** lets the victim choose which arm is lost and specifies which held item drops.
- **Broken Leg** halves speed with one leg and sets speed to 0 with two or more legs. Speed 0
  still allows rotating in place and attacking.
- **Impaled** raises encumbrance without a cap; encumbrance level 4 or higher gives speed 0 and
  prevents Dodge.
- **Blinded** removes one remaining outer vision sector at random; if only one remains, that
  one is lost.
- **Unarmed Fist attacks** are added. A soldier with no melee-capable held item has a Fist
  profile, can make Opportunity Attacks, never triggers a Pre-Emptive Strike, and suffers a
  minor bludgeoning injury when a Fist attack hits.
- **Dead soldiers leave no corpse.** Their held/stowed weapons and tools and all remaining
  ammunition become loose equipment on their tile; worn armour is discarded as unusable scrap.
  Their board token and marker disappear, while the roster still records the casualty.

## Weapons, Distance Attacks, and Equipment

- Distance attacks can no longer target an adjacent enemy. The original rulebook's ranged-in-
  melee d4 penalty is removed; distance attacks require a target 2 or more tiles away, and a
  weapon cannot use its ranged or thrown mode against a target its melee profile can already
  reach.
- Distance blocking is clarified: intervening soldiers block, the actual target becomes the
  selected blocker, only the actual target may react, and 4 or more blockers make the intended
  target impossible to hit.
- When multiple equally direct lines exist between an attacker and target, the game chooses one
  at random with the seeded roll instead of letting the attacker choose; bolas follow the same
  rule.
- Thrown weapons always leave the thrower's inventory and land on the actual target's tile as
  loose equipment. A thrown dagger always deals piercing damage and cannot Flurry or Backstab.
- Weapon lengths are listed explicitly. The spear's Reaching property gives it exact reach 2:
  it cannot attack adjacent targets or make Opportunity Attacks or Pre-Emptive Strikes against
  adjacent enemies.
- **Flurry** is clarified as two independent attacks with separate d20 rolls, with both targets
  declared up front and each injury downgraded one step. A natural 20 becomes a Critical injury
  rather than instant death. The defender may react to either attack but still has one reaction
  per round.
- A longsword's Versatile mode is automatic and target-dependent: piercing when the target's
  outermost armour layer is vulnerable to piercing, otherwise slashing with a bludgeoning
  secondary, including against unarmoured targets. Reaction preferences use one automatic
  longsword entry. A dagger chooses slashing (Flurry) or piercing (single attack, may Backstab)
  per melee attack.
- A longbow's Improvised Weapon bash is spelled out: two-handed, length 1, reach 1, bludgeoning,
  damages the bow by 1 HP, and can be used for reaction attacks. A longbow can still Parry; a
  sling cannot.
- Equipment rules now cover two hands, holding and stowing, the starting three weapon/tool
  limit, unlimited carrying in battle subject to encumbrance, locked worn armour, and separate
  per-soldier ammunition.
- **Switch Equipment** must stow or draw at least one item, affects held weapons/tools only, and
  cannot remove worn armour.
- **Loot** now includes the soldier's own tile, allows looting loose equipment from a tile, takes
  all ammunition of one type in one order, and excludes worn armour (which is discarded rather
  than left as loot).
- **Give** can transfer weapons/tools or whole-number ammunition counts, but not armour; the
  receiver chooses stow or draw subject to hand capacity.
- **Grapple** is automatic and cannot be Dodged or Parried. Melee grapples occupy a hand and last
  until the grappler's next turn or until adjacency/dying ends them. A soldier can be under only
  one grapple at a time.
- **Bolas** are distance grapples using the ranged blocking rules: they need an ungrappled visible
  target 2-3 tiles away, can be intercepted by a blocker, drop harmlessly on an adjacent or
  already-grappled blocker, and fall off onto the victim's tile when Break Free ends the grapple.
- Shields and bolas cannot make attacks. Holding two one-handed weapons gives no extra attack.
- Loose equipment no longer blocks movement or tile occupancy; only living soldiers do.

## Winning and Stalemates

- Victory is checked only at the end of the round after every surviving soldier has acted. A
  soldier who kills the last enemy does not immediately end the battle; living soldiers still
  finish their programmed orders, which can change the outcome or create a draw.
- If both sides have no living soldiers, the battle is a draw.
- There is no round limit and no stalemate rule; a position where neither side can hurt the
  other simply continues until one side is wiped out, both sides are wiped out, or a general
  concedes.
- Concession ends the battle immediately as a defeat.

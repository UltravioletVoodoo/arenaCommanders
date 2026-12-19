# Rules questions and recorded assumptions

Open questions about the physical rulebook that the engine had to answer one
way or another. Each entry states the question, what the engine currently
does, and where that behaviour lives. Once a question is settled by the
designer or a closer reading of the rulebook, move the ruling into
`decisions.md` and trim the entry here.

The canonical rules record is `decisions.md` (D1–D51). This file only lists
cases that are *not* covered explicitly there.

## Q1 — Bolas against a blocker who is already grappled

**Question.** A thrown bolas is intercepted by (or aimed at) a soldier who is
already the victim of a grapple. D30 forbids targeting an already-grappled
soldier with a new grapple. Does the bolas drop, bounce, or do nothing?

**Engine behaviour.** The bolas lands as loose equipment on that soldier's
tile (emitting `bolasDropped`); the existing grapple is left untouched and no
second grapple is started.

**Where.** `packages/engine/src/movement.ts` (`stepBolasThrow`), covered by
"bolas fall harmlessly on a blocker who is already grappled" in
`test/engine-combat.test.ts`.

## Q2 — Dodge at encumbrance 4+

**Question.** At encumbrance 4 or more the Dodge formula can never succeed
(D28). Should Dodge still be offered as a reaction (a player might want to
burn the reaction or does not know the formula), or should the option be
hidden?

**Engine behaviour.** The option is still listed; the d4 is rolled and
always fails because the roll cannot exceed the encumbrance level. Other
Dodge restrictions (grappled, Concussed, reaction spent) do hide it.

**Where.** `packages/engine/src/selectors.ts` (`defenseOptionsFor`) and
`packages/engine/src/soldier.ts` (`dodgeSucceeds`). Covered by "Dodge is
still offered at encumbrance 4 but can never succeed".

## Q3 — Pre-Emptive Strike with mixed-length held weapons

**Question.** D13 says Pre-Emptive Strike triggers when a mover enters reach
and the reactor holds a longer weapon; "a soldier holding two weapons uses the
longer". Does that mean the *soldier's* longest held melee weapon decides
whether a trigger exists, or is each held weapon compared separately (so a
dagger could make a Pre-Emptive Strike against a knife-fighter's dagger-length
weapon even while the reactor also carries a longsword)?

**Engine behaviour.** The trigger uses the soldier's effective (longest)
melee length. If that is longer than the mover's effective length, every
eligible held melee weapon profile is offered in the reaction prompt. Reach
still comes from the chosen weapon (except that a soldier holding a longer
weapon is treated as using the longer length for the trigger test).

**Where.** `packages/engine/src/soldier.ts` (`effectiveMeleeLength`) and
`packages/engine/src/movement.ts` (trigger window construction). Covered by
"a longer weapon triggers a Pre-Emptive Strike when the mover enters its
reach".

## Q4 — Thrown weapon whose target is already dead when the attack resolves

**Question.** Flurry declares both targets up front (D34) and a target that is
already dead wastes that attack. A thrown weapon always leaves the thrower's
hand (D32) and normally lands on the target's tile. If such a wasted attack
ever carries a thrown item (currently thrown weapons cannot Flurry, so this
is only reachable through a future multi-target thrown profile or an
interrupted declaration), where should the weapon land and should it emit
`weaponLanded`?

**Engine behaviour.** The item is placed on the dead target's tile as loose
equipment without a `weaponLanded` event.

**Where.** `packages/engine/src/attacks.ts` (`stepAttackAction`, `ready`
stage, `attackWasted` branch).

## Q5 — Looting one's own tile

**Question.** D17 lets a soldier Loot an adjacent visible corpse or loose
equipment tile. May a soldier also Loot items or corpses on their own tile?

**Engine behaviour.** No. Loot options are generated only for adjacent
tiles, so a soldier standing on loose equipment or on top of a corpse (D41
allows several markers per tile) cannot pick it up without moving.

**Where.** `packages/engine/src/selectors.ts` (`lootOptionsFor`).

## Q6 — Dazed inflicted during the victim's own activation

**Question.** D27 says a soldier who becomes Dazed has their next full
activation swapped and the card expires at the end of the round in which the
swapped activation happens. If Dazed is inflicted partway through the
victim's current activation, does the current activation continue normally
and only the next one get swapped? What if the card is inflicted after the
victim has already activated this round?

**Engine behaviour.** The current activation always finishes normally; a
Dazed card created while the victim is acting is queued for the next
activation in a later round. Expiry is tied to the activation that consumes
the card (`expiresRound` is set when the swap happens) and expired cards are
removed at round end before the victory check. This relies on the natural
task ordering (the injury is added after the activation's initial steps)
rather than an explicit "mid-activation" flag.

**Where.** `packages/engine/src/attacks.ts` (`applyInjuryEffects`, `dazed`
case) and `packages/engine/src/engine.ts` (activation start and round end).

## Q7 — Positions nobody can win (stalemate)

**Question.** There is no unarmed attack and no move limit in the rules. A
position can therefore arise where neither side can ever hurt the other (for
example, a shield-only survivor facing a soldier who has lost every weapon, or
an unarmed soldier facing a Blind attacker who cannot see them). Does a game in
such a position end in a draw, or simply continue until a side is wiped out?

**Engine behaviour.** The engine applies D18 literally: victory is checked only
at the end of a round and only when one side is empty (or both are, for a
draw). There is no stalemate/repetition rule, so an unresolvable position
simply continues round after round with `phase: 'planning'` and no winner.

**AI and tests.** The AI is a deterministic heuristic; self-play tests cap at
60 rounds and accept a bounded stalemate as a legitimate outcome for rosters
that can end up unable to hurt each other (archers who broke every bow,
shield-only survivors). Rosters where the AI is expected to force a result
(knights, berserkers vs heavies, katana vs longsword) must finish inside the
cap. The AI plans a zero-step Move to rotate on the spot (D9/D48) when an enemy
is already in reach or range but outside the soldier's current field of view
(for example after Blinded).

**Where.** `packages/engine/src/engine.ts` (round-end victory check),
`packages/ai/test/ai.test.ts` (`playGame` round cap),
`packages/ai/src/planner.ts` (`planForSoldier`).

# Arena Commanders

Digital adaptation of the Arena Commanders board game: a 1v1 turn-based
tactical battle game of secretly programmed orders, simultaneous resolution,
and injury/armour bookkeeping that a computer should be doing for you.

Target: browser-first, two players, no server to maintain. Local vs AI and
peer-to-peer online play are available.

Play online at [arenacommanders.jonbezeau.dev](https://arenacommanders.jonbezeau.dev).

## Status

The rules engine and the AI are complete and tested. The web app plays a
single human against the AI locally, or two humans directly over WebRTC with a
shared room code/link. Online play is built for honest clients: both browsers
verify a signed, commit-revealed action log, but a modified client is not
prevented from inspecting its own memory.

| Part | State |
| --- | --- |
| `@arena/engine` | Complete: full rules for all recorded decisions (D1–D60) |
| `@arena/ai` | Complete: deterministic prompt-answerer and order planner, 65 tests |
| `@arena/net` | Online protocol: commitments, signatures, replay, state verification, 22 tests |
| `apps/web` | Board, tokens, inspector, muster/shop draft, local vs AI, P2P lobby and online match, combat audio, in-memory match replay, 482 tests |
| P2P online layer | Available: room code/link, private muster, commit-reveal, resume, concession |

### What the engine covers

- 24-hex board, vision half-planes, ranged lines of sight (`board.ts`).
- Weapons, armour, tools, injuries, encumbrance, hands and equipment swaps
  (`data/`, `inventory.ts`, `injuries.ts`, `soldier.ts`).
- Full attack resolution: d20 severity, armour layers and durability, Brutal,
  Deadly, Backstab, Flurry, improvised longbow bashes, Dodge/Parry reactions,
  Opportunity and Pre-Emptive attacks (`combat/`, `attacks.ts`).
- Movement with committed paths, reactions during a move, grappling and bolas,
  Loot, Give (`movement.ts`, `ordersExec.ts`).
- Prompt-driven state machine (`engine.ts`, `runtime.ts`): `createGame` →
  planning (`setOrders` / `lockPlan` / `submitPlan`) → `run` / `decide` over
  `pending` prompts → round-end victory check. Every meaningful event goes to
  an event log.
- Pure and deterministic: no DOM, no network, no `Math.random`, no `Date.now`.
  Randomness is a seeded counter RNG with the cursor in state (D8), so the same
  setups, seed and decisions always replay identically.

### What the AI covers

`@arena/ai` answers any engine prompt for a seat (`answerPrompt`), scores
attacks, defenses, reactions, grapple/loot/give choices with simple
expected-value heuristics, and plans two orders per soldier (`planOrders`),
including committed shortest paths and final facings for Move orders. It is
deterministic and side-effect free. AI-vs-AI games are
tested across rosters, seeds and round caps; positions where neither side can
still hurt the other (no unarmed attack, no move limit) are documented as
stalemates in `docs/rules-questions.md` (Q7).

## Layout

```
docs/
  decisions.md        canonical decision record D1-D71
  rules-questions.md  recorded assumptions / open rules questions Q1, Q3–Q7
  rulebook.md         living rulebook for the digital game
  rulebook-changes.md key changes from the original tabletop rulebook
packages/
  engine/             pure TypeScript rules engine (@arena/engine)
  ai/                 deterministic AI prompt-answerer + planner (@arena/ai)
  net/                serverless online protocol and replay (@arena/net)
apps/
  web/                Vite + TypeScript browser app (@arena/web)
    src/board/        board geometry + SVG renderer
    src/tokens/       layered soldier art, appearance rules, badges, equipment glyphs
    src/soldiers/     shared status, condition and wound derivation
    src/inspector/    soldier inspector rail, view model, hover peek
    src/muster/       pre-battle shop draft: roster rules, mannequin cards, armory
    src/animation/    declarative cue plans + SVG board animator
    src/audio/        combat sound policy, Web Audio player, asset manifest
    src/menu/         main menu and seed picker
    src/online/       room/lobby, Trystero transport, online presenter, resume storage
    src/rulebook/     living rulebook viewer and original PDF page archive
Official Rulebook.pdf original tabletop rulebook (historical archive)
```

The engine depends on nothing. The AI and online protocol depend only on the
engine. Everything else depends on the engine (and optionally the AI/net).

## Development

Built and tested with Node 24 and npm 11.

```sh
npm install
npm test                          # all workspaces
npm run test:coverage             # all workspaces, V8 coverage, 80% thresholds
npm run typecheck                 # all workspaces
npm run dev                       # board preview at http://localhost:5173
```

Per package:

```sh
npm test --workspace @arena/engine
npm test --workspace @arena/ai
npm test --workspace @arena/net
npm run test:coverage --workspace @arena/engine
npm run typecheck --workspace @arena/engine
npm run typecheck --workspace @arena/ai
npm run typecheck --workspace @arena/net
```

Single test file or watch mode (engine):

```sh
npm test --workspace @arena/engine -- test/engine-combat.test.ts
npm run test:watch --workspace @arena/engine
```

Expected green baseline:

- `@arena/engine`: 19 files, 341 tests
- `@arena/ai`: 3 files, 65 tests
- `@arena/net`: 2 files, 22 tests
- `@arena/web`: 56 files, 482 tests
- `tsc --noEmit` clean for all packages

## Next steps (in brief)

1. **`apps/web` UI** — Vite + TypeScript browser app using the engine directly:
   - board renderer (done): porcelain slab, 24 debossed hexes, a single engraved
     tile number revealed on hover/focus (D1 — an occupied tile moves it to a
     corner badge), deployment-zone inlays, hover/select/keyboard navigation;
     the human always sits at the bottom of the board;
   - soldier tokens (done): transparent soldier artwork assembled from the
     live armour layers and held items. The base is followed by worn armour
     lightest to heaviest, then hands and equipment; thrown items and broken
     armour disappear on the next frame. A cool Player 2 treatment, owner ring,
     upright letter chip, condition badges and selection rings keep both sides
     readable while the artwork turns with facing and board orientation;
   - computed soldier inspector (in review): selection-driven inspector rail
     with roster strip, active conditions, wound tracks, derived stats,
     equipment/armour/ammunition breakdown and viewer-gated private orders
     (tile numbers hidden, D1), plus on-token condition badges and a compact
     hover peek backed by a shared status layer on a staged demo state; no
     management cards;
   - menu and muster phase (done): the 1P menu asks only for an optional seed,
     then opens a blank four-soldier roster. The general can load a preset or
     clear back to blank, rename soldiers, and spend 50 coins from their own
     finite shop (D4, D15, D60). Each soldier card shows the same layered
     artwork wearing its armour and holding its weapons and tools, plus
     explicit hands / pack / armour / bundle-ammo controls and a reaction-stance
     editor beneath the armour slots with live weight, speed and Dodge; gear
     can be clicked into a highlighted slot, dragged onto
     a soldier, or placed with the 1–4 keys. Ready warns about unspent coins,
     unarmed soldiers and missing ammo before deploying. The AI picks a random
     built-in preset (derived from the battle seed) independently and never
     reveals it until deployment. The same Muster Board is reused for online
     private drafts;
   - order planning with select soldier → pick 2 orders (1 for a Punctured Organ soldier) → click board for Move
     destinations, with live previews (D6);
   - execution presenter: auto-play with pause/step, notable events highlighted
     in the event log (D5), and a prompt presenter for every engine prompt;
   - post-match replay (done): a finished local or online match can be watched
     again as a non-interactive movie from recorded frames (D70). It is
     in-memory only, preserves the decisions and results that were actually
     presented, reuses the normal animations and sounds, and ends on a replay
     card with Replay again or Main menu; no replay library or persistence;
   - combat audio (done): landed attacks play a clash at impact; actual injuries
     and deaths play one grunt per hurt event. Misses, dodges and injury-free
     attacks produce no grunt. Sounds are derived locally from every presented
     frame in both local and online matches, and the top bar has a persistent
     mute control (D66);
   - local vs AI match: the human always plays Player 1; the AI (Player 2) is
     driven by `answerPrompt` and `planOrders` from `@arena/ai` without a pass
     screen, pausing only for human prompts and victory.
2. **Online P2P** (done for honest play) — no self-hosted server. A host
   creates a 100-bit room code and shareable link; Trystero's public Nostr and
   BitTorrent-tracker networks introduce the browsers and WebRTC carries signed
   records directly. Both rosters and every round's orders are committed before
   being revealed. Both clients replay the deterministic engine and compare
   state, and prompts are answered only by the choosing seat. Muster and order
   state, the log, and unrevealed secrets persist in IndexedDB for same-browser
   refresh/reconnect. Either player can concede.
   Limits: no TURN relay (some restrictive networks cannot connect), honest
   clients are assumed (a modified client can read revealed orders), a player
   who refuses to reveal can stall the match, and resume does not move between
   browsers. See D61.
3. **Playtesting** against the physical game, folding any new rulings into
   `docs/decisions.md` and `docs/rules-questions.md`.

## Docs

- `docs/decisions.md` - living canonical record of every design and rules
  decision (D1-D71). Read the relevant entries before changing engine behavior.
- `docs/rules-questions.md` — assumptions made where the rulebook is silent
  (Q1, Q3–Q7), each with what the code does and where it lives.
- `docs/rulebook.md` — the living rulebook for the current game, rendered in the
  web app under **Rulebook**. `docs/rulebook-changes.md` summarizes the key
  changes from the original tabletop rulebook in the **What Changed** tab, and
  `Official Rulebook.pdf` is preserved unchanged as the original tabletop
  rulebook archive.

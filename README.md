# Arena Commanders

Digital adaptation of the Arena Commanders board game: a 1v1 turn-based
tactical battle game of secretly programmed orders, simultaneous resolution,
and injury/armour bookkeeping that a computer should be doing for you.

Target: browser-first, two players, no server to maintain. Hotseat, local vs
AI, and peer-to-peer online.

## Layout

```
docs/          rules, decisions, open questions
packages/
  engine/      pure TypeScript rules engine — no DOM, no network, no RNG
```

The engine depends on nothing. Everything else depends on the engine.

## Development

```sh
npm install
npm test                    # all workspaces
npm test --workspace @arena/engine
npm run typecheck
```

## Status

Early. Board geometry, adjacency, hex distance, vision cones, and ranged lines
of sight are implemented and tested. The rules engine itself is next.

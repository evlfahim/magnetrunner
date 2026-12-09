# MagnetRunner

A browser endless runner where you have almost no jump control — instead you hold to
charge a polarity flip and get slung through the level by attracting or repelling from
steel and magnet tiles mid-air.

## Repo layout

```
packages/core   DOM-free deterministic simulation core (@magnetrunner/core)
apps/web        Vite + Canvas2D adapter shell (@magnetrunner/web)
```

The core exports `createGame()` and must never import browser globals; the web app is
only an adapter that reads core state and forwards input.

## Getting started

```sh
npm install
npm run dev      # start the Vite dev server (apps/web)
npm test         # run the Vitest suite (core + web)
npm run build    # type-check + build core (tsc) and web (vite)
```

## Scripts

| Script             | What it does                                            |
| ------------------ | ------------------------------------------------------- |
| `npm run dev`      | Vite dev server for the web shell                       |
| `npm test`         | Vitest across `packages/*/test` and `apps/*/test`       |
| `npm run build`    | Builds `packages/core` then `apps/web`                  |
| `npm run typecheck`| `tsc -b` across both packages                           |

## Status

Step 6 of the plan: core types, a seeded mulberry32 RNG (`createRng(seed)`), a
fixed-timestep loop (`createFixedTimestep`), seeded world generation
(`packages/core/src/worldgen.ts`), the charge-to-flip polarity mechanic, the
inverse-square force field (`packages/core/src/forcefield.ts`), and player
physics integration (`packages/core/src/physics.ts`).
The generator emits a stream of segments — tile runs (2–5 tiles sharing one
polarity sign), gaps (always shorter than the baseline jump reach), and
polarity-locked gates (every world contains at least one) — deterministically
from the seed. `validateWorld()` checks the fairness invariants.

Charge-to-flip: holding the switch (`input('flip', true)`) accumulates flux
0→1 over `chargeTime` (250ms); only a release at full charge flips polarity,
and a partial charge is rejected and resets the meter — a single 1-frame tap
can never flip. `packages/core/test/chargeFlip.test.ts` verifies this across
5 seeds plus monotonic accumulation, rejection, and chained flips.

Force field: every tile applies F = k·q₁·q₂/d² (k = `fieldConstant`, clamped
by `activeRadius`) to the player. Steel attracts the opposite polarity and
repels the matching one; magnets invert that mapping; gates never apply
force. `packages/core/test/forcefield.test.ts` asserts the magnitude inside
the active zone exceeds half of gravity and decays monotonically with
distance.

Physics integration (`stepPhysics`): each fixed tick applies the net tile
force to velocity, ground friction relaxes horizontal speed toward
`runSpeed` while grounded, gravity acts only airborne, negative horizontal
velocity bounces off walls with `wallBounceRestitution`, and a
`minRunSpeed` floor prevents stalling. `baselineJumpHeight()` gives the
analytic free-jump apex (v²/2g); `packages/core/test/physics.test.ts`
verifies a fully charged repel from a steel wall lifts the player measurably
higher than that baseline, plus friction, bounce, floor, and determinism.
Scoring, tile interactions, and the renderer land in later steps.
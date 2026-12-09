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
| `npm run sim`      | Headless CLI bot: `npm run sim -- --seed 42 --ticks 3000 [--daily]` |

## Status

Step 13 of the plan: core types, a seeded mulberry32 RNG (`createRng(seed)`), a
fixed-timestep loop (`createFixedTimestep`), seeded world generation
(`packages/core/src/worldgen.ts`), the charge-to-flip polarity mechanic, the
inverse-square force field (`packages/core/src/forcefield.ts`), player
physics integration (`packages/core/src/physics.ts`), tile interactions with
force-coupled scoring (`packages/core/src/interactions.ts`), and the flux
budget + run lifecycle with a storage adapter (`packages/core/src/storage.ts`).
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

Tile interactions (step 7/8): steel shatters under the opposite polarity,
magnets are collected under the matching one, and polarity-locked gates
score on a pass and cost health on a fail. Score and combo only move when
force was actually applied AND the tile was consumed — enforced
structurally in `resolveTileInteractions` and covered by
`packages/core/test/interactions.test.ts` and
`packages/core/test/tileInteractions.unit.test.ts`.

Flux budget and run lifecycle (step 10): holding the switch charges flux at
a net rate of `1/chargeTime - fluxDrainRate` per second, so spamming the
switch burns budget instead of refilling the meter; releasing drains at
`fluxDecayRate` per second. `createGame({ seed, config, storage })` accepts
a `StorageAdapter` (`get`/`set`) for best-score persistence — the core never
touches localStorage directly. Death persists the best score (emitting
`bestScoreUpdated`), and `game.restart(seed?)` resets the run while carrying
the best score over. `packages/core/test/fluxLifecycle.test.ts` verifies the
budget (spam can never refill the meter) and the full lifecycle with an
in-memory adapter.

Web adapter (step 11): `apps/web/src/renderer.ts` draws a `RunState`
snapshot with Canvas2D — polarity-tinted player disc with a flux charge
ring, per-kind tile palette, ground line, HUD (score/combo/best/health/
seed/distance), and a death overlay. It imports only *types* from the core
and never mutates the state it renders. `apps/web/src/input.ts` maps
keyboard/pointer events to `game.input('flip', held)` (deduped per
physical press) and a restart key gated by the host's run status.
`apps/web/src/main.ts` is the thin host loop: `tick(realDt)` →
`renderFrame(...)` → `requestAnimationFrame`, with best-score persistence
through a localStorage-backed `StorageAdapter`. `apps/web/test/renderer.test.ts`
asserts (a) a static import scan proves the renderer/input modules import
no core mutators, (b) a stubbed render pass against a recording Canvas2D
stub leaves the `RunState` deeply unchanged, and (c) the input adapter
forwards press/release correctly.

Juice layer (step 12): `apps/web/src/juice.ts` is DOM-free presentation
state driven only by state snapshots and the event queue:
- `createTrail()` — bounded polarity-tinted trail buffer (each point
  records the polarity active when it was sampled; `renderTrail` draws
  per-segment polarity colors).
- `createShake()` — force-scaled screen shake: amplitude grows with the
  net field force magnitude (`netForceMagnitude` from the core's pure
  helpers), decays exponentially, caps at `maxAmplitude`, and the offset
  is deterministic per frame counter.
- `createParticles()` — particle bursts; `consumeEvents` spawns exactly
  one burst per tileShattered/tileCollected/gatePassed/gateFailed event.
- `createSfx()` — WebAudio oscillator SFX (frequency sweeps + gain
  envelopes, no asset files) behind a structural `AudioContextLike`
  interface; the context is created lazily, so headless tests inject a
  recording stub and never touch WebAudio.

`apps/web/test/juice.test.ts` verifies all four headlessly, including
event-count assertions: a real 600-tick run produces exactly one burst
per consumed tile, and every mapped event plays exactly one oscillator
blip.

Difficulty ramp and daily seed (step 13): `packages/core/src/difficulty.ts`
exposes `difficultyAtDistance(distance, config)` — a pure, clamped ramp
over distance travelled. As distance grows, `gapWidthScale` and
`gateChance` rise (harder layout) while `runSpeedScale` and
`gapFloorDrop` fall (less slack), saturating at
`difficultyRampDistance` (12,000 units). The world generator consumes a
`DifficultyProfile` at generation time (the sim passes the profile for the
generation frontier), and gap widths are computed against the
difficulty-scaled jump reach so fairness invariants survive at full
difficulty. `packages/core/src/daily.ts` adds daily-seed mode:
`dailySeed(year, month, day)` is a pure FNV-1a hash of the UTC calendar
date (validated, leap-year aware) and `dailySeedForDate(date)` reads a
`Date`'s UTC components — so every player gets the same world on the same
day, fully deterministically. `packages/core/test/difficultyDaily.test.ts`
asserts monotonicity across distance for 20 seeds (plus a dense sweep and
saturation check), that ramped worlds stay fair, and the daily-seed
hashing rules.

Headless CLI bot (step 14): `packages/core/src/bot.ts` implements a
deterministic pull-policy autoplayer (`createBotPolicy` / `runBot`) that
reads only the public `GameHandle` surface — it matches gate polarity by
charging a flip as soon as a gate enters its look-ahead window, and
otherwise holds the polarity that attracts the nearest steel tile.
`packages/core/src/cli.ts` exposes it as `npm run sim -- --seed <N>
--ticks <N> [--daily]`, printing score, best combo, distance, and survival
status; it doubles as the level-fairness regression harness. Gate
reachability is now a worldgen invariant: gates sit in a ground-reach lane
(`gateBand`, within `CONTACT_RADIUS` of `config.groundY`) so a
ground-running player can always contact them, consecutive gates are
spaced at least `GATE_MIN_SPACING` apart (a full charge cycle plus the
contact window), and `validateWorld` rejects any gate outside ground
contact reach. A failed gate damages exactly once (the tile is marked
`failed`, never consumed), so one mismatched pass-through costs one
health point instead of one per contact tick.
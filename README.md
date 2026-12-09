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
npm run bench    # performance + size gates (sim tick < 4ms, bundle < 200KB gz)
npm run sim -- --seed 42 --ticks 3000   # headless bot run
```

## Scripts

| Script             | What it does                                            |
| ------------------ | ------------------------------------------------------- |
| `npm run dev`      | Vite dev server for the web shell                       |
| `npm test`         | Vitest across `packages/*/test` and `apps/*/test`       |
| `npm run build`    | Builds `packages/core` then `apps/web`                  |
| `npm run typecheck`| `tsc -b` across both packages                           |
| `npm run bench`    | Performance + size gates (see below)                    |
| `npm run sim`      | Headless CLI bot (see below)                            |

## Controls

There is no jump button — the flip switch is your only input.

| Input                          | Action                                              |
| ------------------------------ | --------------------------------------------------- |
| **Hold Space** (or pointer)    | Charge the flux meter (0 → 1 in ~250ms)             |
| **Release Space** at full flux | Flip polarity (+1 ↔ −1)                             |
| **Release Space** before full  | Flip rejected, meter resets (a 1-frame tap never flips) |
| **R**                          | Restart a dead run (same seed)                      |

How the mechanic plays out:

- **Steel tiles** attract you when your polarity is *opposite* to theirs and
  repel you when it matches. **Magnet tiles** invert that mapping.
- **Gates** are polarity-locked: pass with the matching polarity to score, or
  take damage and lose your combo on a mismatch.
- Holding the switch drains your flux budget, so spamming the switch burns
  charge instead of refilling it — deliberate holds only.
- Score and combo only accrue when a tile field actually applied force and the
  tile was shattered or collected.

## Tuning constants

All simulation knobs live in `DEFAULT_CONFIG` (`packages/core/src/sim.ts`) and
can be overridden per run via `createGame({ config: { … } })`.

| Constant                  | Default    | What it controls                                        |
| ------------------------- | ---------- | ------------------------------------------------------- |
| `gravity`                 | `1800`     | Downward acceleration (world units/s², y grows down)    |
| `runSpeed`                | `260`      | Baseline horizontal speed (world units/s)               |
| `groundY`                 | `400`      | Ground line height in world units                       |
| `tileSpawnAhead`          | `900`      | How far ahead of the player the world is generated      |
| `tileCullBehind`          | `300`      | How far behind the player tiles are culled              |
| `chargeTime`              | `0.25`     | Seconds of holding to fully charge a flip (~250ms)      |
| `fluxDecayRate`           | `0.35`     | Flux drained per second while the switch is *not* held  |
| `fluxDrainRate`           | `0.5`      | Flux drained per second while the switch *is* held (net charge rate = `1/chargeTime − fluxDrainRate`) |
| `fieldConstant`           | `15,000,000` | Coulomb constant k in F = k·q₁·q₂/d²                  |
| `activeRadius`            | `240`      | Tile fields only reach this far from the tile center    |
| `groundFriction`          | `6`        | Grounded horizontal-velocity decay rate toward `runSpeed` |
| `wallBounceRestitution`   | `0.6`      | Fraction of horizontal speed kept on a wall bounce      |
| `minRunSpeed`             | `60`       | Floor on horizontal speed (the runner never stalls)     |
| `difficultyRampDistance`  | `12,000`   | Distance over which the difficulty ramp saturates       |
| `gapWidthScaleMin/Max`    | `1` → `1.15` | Gap width multiplier across the ramp                  |
| `gateChanceMin/Max`       | `0.2` → `0.3` | Gate frequency across the ramp                        |
| `runSpeedScaleMax/Min`    | `1` → `0.92` | Run-speed slack across the ramp                       |
| `gapFloorDropMax/Min`     | `60` → `20` | Gap floor drop below ground across the ramp            |
| `gapWidthTradeoff`        | `0.8`      | Share of run-speed slack spent widening gaps vs. lowering floors (keeps jump reach — and fairness — constant) |

Scoring constants live in `packages/core/src/interactions.ts`
(`TILE_SCORE`, `COMBO_BONUS_PER_LEVEL`, `COMBO_BONUS_CAP`, `GATE_FAIL_DAMAGE`,
`START_HEALTH`).

## Wrapping the core as a plugin

`packages/core` is a DOM-free package (`@magnetrunner/core`) with zero runtime
dependencies. Any host can embed it through one factory plus two adapters:

```ts
import { createGame } from '@magnetrunner/core';

const game = createGame({
  seed: 42,                          // optional; defaults to 1
  config: { runSpeed: 300 },         // optional; merged over DEFAULT_CONFIG
  storage: {                         // optional; best-score persistence
    get: (key) => myStore.getItem(key),
    set: (key, value) => myStore.setItem(key, value),
  },
});
```

The returned `GameHandle` is the entire plugin surface:

| Member                    | Role                                                        |
| ------------------------- | ----------------------------------------------------------- |
| `tick(realDtSeconds)`     | Advance the sim (internally fixed-timestep at 60Hz)         |
| `input('flip', held)`     | Forward a press/release of the flip switch                  |
| `restart(seed?)`          | Reset the run (same seed, or a new one)                     |
| `state`                   | Read-only `RunState` snapshot (player, world, score, combo) |
| `events`                  | Event queue to drain each frame (`tileShattered`, `gatePassed`, `died`, …) |
| `name` / `version` / `fixedDt` | Metadata                                               |

### Host input adapter

Map host input to `game.input(action, held)` and never touch state directly.
`apps/web/src/input.ts` is a reference implementation: it listens for
keydown/keyup/pointerdown/pointerup, dedupes per physical press, and forwards
`input('flip', true/false)` plus a restart key gated by `state.status`.

### Host render adapter

Read `game.state` each frame and draw it. `apps/web/src/renderer.ts` is the
reference: `renderFrame(ctx, state, config, view)` consumes a `RunState`
snapshot and draws it with Canvas2D — it imports only *types* from the core
and never mutates the state it renders (a test asserts both properties).
Drain `game.events` once per frame for presentation effects (particles,
screen shake, audio); `apps/web/src/juice.ts` shows the pattern, including
force-scaled shake via the pure `netForceMagnitude()` helper.

### Minimal host loop

```ts
const game = createGame({ seed: 42 });
let last = performance.now();
function frame(now: number) {
  const realDt = Math.min((now - last) / 1000, 0.1);
  last = now;
  game.tick(realDt);
  const events = game.events.splice(0, game.events.length); // drain once
  render(game.state, events);                               // host renderer
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

Because the sim is deterministic and fixed-timestep, any run can be replayed
or verified: the same seed + tick sequence always produces identical state,
which is what makes the headless bot (`npm run sim`) a valid fairness
regression harness.

## Performance and size gates (`npm run bench`)

`packages/core/src/bench.ts` implements two budgets, enforced both by the
CLI and (for the sim tick) inside `npm test` via
`packages/core/test/bench.test.ts`:

1. **Sim tick budget** — the mean duration of a fixed-timestep tick must be
   under **4ms** while the world carries at least **1000 live tiles**. The
   harness injects a synthetic 1000-tile field (steel/magnet/gate cycling,
   dense grid) into a real `createGame()` instance, runs 60 warm-up ticks,
   then times 300 individual ticks with `process.hrtime.bigint()`.
2. **Bundle size budget** — the total **gzipped** size of every JS asset
   under `apps/web/dist/assets` must be under **200KB**. The harness gzips
   each asset with `node:zlib` (level 9) and sums the compressed sizes, so
   the number matches what a browser would actually download.

```sh
npm run build   # the bundle gate needs build output
npm run bench
```

Example output:

```
MagnetRunner performance + size gates

[1/2] sim tick: mean < 4ms with 1000 live tiles (60 warm-up + 300 timed ticks)
      tiles=1010 mean=0.038ms p95=0.092ms max=0.190ms
      PASS

[2/2] web bundle: total gzipped < 200.0 KB
      index-Kz7El4fK.js: 15.1 KB raw → 6.0 KB gzipped
      total: 6.0 KB gzipped
      PASS

bench: all gates passed
```

Notes:

- The CLI exits with code `1` when either gate fails, so it is CI-safe.
- The bundle gate fails loudly when `apps/web/dist` is missing (run
  `npm run build` first); the `npm test` copy of the gate skips instead, so
  a fresh clone can run `npm test` before building.
- Observed margins are huge: ~0.04ms/tick against the 4ms budget (~100×
  headroom) and ~6KB gzipped against the 200KB budget (~33× headroom).

## Headless sim bot (`npm run sim`)

`packages/core` is DOM-free, so the whole simulation can be driven from the
command line. The CLI builds the core (`tsc -b`) and runs the same
deterministic pull-policy autoplayer used by the level-fairness regression
test, so a passing CLI run and a passing `npm test` agree by construction.

```sh
npm run sim -- --seed 42 --ticks 3000
```

| Flag         | Meaning                                                        | Default |
| ------------ | -------------------------------------------------------------- | ------- |
| `--seed <N>` | World seed (uint32)                                             | `1`     |
| `--ticks <N>`| Fixed ticks to simulate                                         | `3000`  |
| `--daily`    | Use today's daily seed (UTC calendar date) instead of `--seed`  | off     |
| `--help`     | Print usage                                                     | —       |

Example output:

```
MagnetRunner sim bot (seed 42)
  ticks:     3000 (budget 3000)
  score:     1220
  bestCombo: 24
  distance:  13418.5 world units
  status:    survived
  bestScore: 0
  elapsed:   28ms (0.009ms/tick)
```

Notes:

- `status` is `survived` when the player consumed the whole tick budget, and
  `died` when health ran out first (in which case `ticks` is the death tick).
- `bestScore` is `0` because the CLI uses an in-memory storage adapter — the
  process is stateless by design.
- Invalid arguments (non-integer or non-positive `--seed`/`--ticks`, unknown
  flags) print an error and exit with code `1`, so the CLI is usable in CI.
- Runs are deterministic: the same seed and tick budget always produce the
  same score, combo, and distance.

## Status

Steps 1–18 of the plan are complete: core types, a seeded mulberry32 RNG (`createRng(seed)`), a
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

Bot level-fairness regression (step 15): `packages/core/test/bot.test.ts`
runs `runBot` over 5 fairness seeds (1, 7, 42, 1234, 2024) × 3000 ticks and
asserts each run survives, consumes the full tick budget, and scores at
least the 1000-point baseline (observed range 1220–1820, so the threshold
leaves margin while still catching policy or level regressions). It also
asserts aggregate progress (`distance > 0`, `bestCombo > 0` — proving score
comes from real physics interactions rather than a freebie), determinism
(two runs of seed 42 produce identical `BotRunResult`s), and survival under
a longer 4000-tick budget.

Performance and size gates (step 17): `packages/core/src/bench.ts` exposes
`runTickBenchmark()` (mean tick < 4ms with 1000 live tiles, timed with
`process.hrtime.bigint()` over 300 ticks after 60 warm-up ticks) and
`runBundleBenchmark()` (total gzipped JS assets under `apps/web/dist/assets`
< 200KB, measured with `node:zlib`). `packages/core/src/benchCli.ts` wires
them into `npm run bench` (exit code 1 on failure), and
`packages/core/test/bench.test.ts` re-runs both gates inside `npm test` so
the budgets are enforced on every test run.

Documentation (step 18): this README documents how to run the project
(`npm install && npm run dev`, `npm test`, `npm run sim`), the controls, the
full tuning-constants table, and how to wrap the core as a plugin via
`createGame()` plus a host input/render adapter.

## Validation

Full suite as of step 17:

```sh
npm test                                    # 14 files, 111 tests passing
npm run typecheck                           # clean
npm run build                               # core tsc + web vite (6.10 kB gzipped JS)
npm run bench                               # tick 0.04ms/tick, bundle 6.0 kB gz — both PASS
npm run sim -- --seed 42 --ticks 3000       # score 1220, survived
```
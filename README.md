# MagnetRunner

A browser endless runner with no jump button — hold to charge a polarity flip, then get slung through the level by real inverse-square attraction and repulsion from steel and magnet tiles.

![MagnetRunner on desktop](docs/screenshots/desktop.png)
![MagnetRunner on mobile](docs/screenshots/mobile.png)

## Why it's better than the alternatives

| | Lane-swap runners (Subway Surfers clones) | Gravity-flip runners | Generic Phaser/JS runner templates | Physics-sandbox toys | **MagnetRunner** |
|---|---|---|---|---|---|
| Input depth | Left/right only | One binary flip, no magnitude | Hard-coded physics | Free-form poking | Charge-to-flip polarity with a flux budget |
| Physics | Decorative | Scripted | Fused into the render loop | Real but aimless | Real F = k·q₁·q₂/d² force fields drive movement |
| Testability | None | Low | Can't run headlessly | N/A | DOM-free deterministic core, 111 tests, headless bot |
| Run structure | Score + curve | Score + curve | Varies | None | Seeded worlds, combos, difficulty ramp, daily seed, best-score persistence |

The key idea: attraction/repulsion **is** the movement mechanic. Distance and charge both matter, spam is punished by the flux budget, and score only accrues when force is actually applied.

## Features

- **Charge-to-flip polarity** — holding the switch fills a flux meter (0→1 in ~250ms); only a charged release flips polarity, so a single tap can never save you.
- **Real inverse-square force field** — F = k·q₁·q₂/d² clamped by an active radius; every tile pulls or pushes you based on distance and polarity.
- **Two tile classes with opposite signs** — steel attracts you when your polarity is opposite; magnets invert the mapping. Polarity-locked gates score on a match and cost health on a mismatch.
- **Momentum traversal** — no jump button; slingshots, wall-bounces, and mid-air polarity swaps chain your speed.
- **Flux budget** — holding the switch drains charge, so spamming burns budget instead of refilling it.
- **Physics-coupled scoring** — score and combo only move when a tile field actually applied force and the tile was shattered or collected.
- **Deterministic seeded worlds** — fixed-timestep sim + seeded RNG; any run can be replayed or verified.
- **Headless core + CLI bot** — `createGame()` is DOM-free with zero runtime deps; `npm run sim` auto-plays a seed as a level-fairness regression test.
- **Daily seed mode** and best-score persistence behind a storage adapter interface.
- **Juice layer** — polarity-tinted trails, force-scaled screen shake, particle bursts, WebAudio oscillator SFX (no asset files).
- **Enforced budgets** — sim tick < 4ms with 1000 live tiles, web bundle < 200KB gzipped, checked in CI-style scripts.

## Install and run

Requires Node 20+.

```sh
npm install
npm run dev      # start the Vite dev server (apps/web)
```

Other scripts:

| Script | What it does |
| --- | --- |
| `npm test` | Vitest suite across core + web (111 tests) |
| `npm run build` | Type-check + build core (tsc) and web (vite) |
| `npm run typecheck` | `tsc -b` across both packages |
| `npm run bench` | Performance + size gates (tick < 4ms, bundle < 200KB gz) |
| `npm run sim -- --seed 42 --ticks 3000` | Headless bot run; add `--daily` for today's seed |

### Controls

There is no jump button — the flip switch is your only input.

| Input | Action |
| --- | --- |
| **Hold Space** (or pointer) | Charge the flux meter (0 → 1 in ~250ms) |
| **Release Space** at full flux | Flip polarity (+1 ↔ −1) |
| **Release Space** before full | Flip rejected, meter resets (a 1-frame tap never flips) |
| **R** | Restart a dead run (same seed) |

- **Steel tiles** attract you when your polarity is *opposite* to theirs and repel you when it matches. **Magnet tiles** invert that mapping.
- **Gates** are polarity-locked: pass with the matching polarity to score, or take damage and lose your combo on a mismatch.
- Score and combo only accrue when a tile field actually applied force and the tile was shattered or collected.

## Tests

```sh
npm test         # 14 files, 111 tests passing
npm run typecheck
npm run build
npm run bench    # tick ~0.04ms/tick, bundle ~6KB gz — both PASS
npm run sim -- --seed 42 --ticks 3000   # score 1220, survived
```

The suite covers determinism (same seed → identical state hashes), worldgen fairness across 50 seeds, charge-to-flip rejection, force-field magnitude and decay, physics integration vs. a baseline jump, tile interactions, flux budget and run lifecycle, renderer purity, juice event counts, difficulty monotonicity, and a bot fairness regression over 5 seeds × 3000 ticks.

## Wrapping the core as a plugin

`packages/core` (`@magnetrunner/core`) is a DOM-free package with zero runtime dependencies. Any host can embed it through one factory plus two adapters — no core changes needed:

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

| Member | Role |
| --- | --- |
| `tick(realDtSeconds)` | Advance the sim (internally fixed-timestep at 60Hz) |
| `input('flip', held)` | Forward a press/release of the flip switch |
| `restart(seed?)` | Reset the run (same seed, or a new one) |
| `state` | Read-only `RunState` snapshot (player, world, score, combo) |
| `events` | Event queue to drain each frame (`tileShattered`, `gatePassed`, `died`, …) |

- **Input adapter** — map host input to `game.input(action, held)` and never touch state directly. `apps/web/src/input.ts` is a reference implementation.
- **Render adapter** — read `game.state` each frame and draw it; drain `game.events` once per frame for presentation effects. `apps/web/src/renderer.ts` and `apps/web/src/juice.ts` are the references (a test asserts the renderer imports no core mutators and never mutates state).

Minimal host loop:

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

Because the sim is deterministic and fixed-timestep, the same seed + tick sequence always produces identical state — which is what makes the headless bot (`npm run sim`) a valid fairness regression harness.

## Repo layout

```
packages/core   DOM-free deterministic simulation core (@magnetrunner/core)
apps/web        Vite + Canvas2D adapter shell (@magnetrunner/web)
```

Tuning constants live in `DEFAULT_CONFIG` (`packages/core/src/sim.ts`) and can be overridden per run via `createGame({ config: { … } })`; scoring constants live in `packages/core/src/interactions.ts`. See `SENTRY-PLAN.md` for the full design and step history.
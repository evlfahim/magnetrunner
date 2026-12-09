# MagnetRunner

> A browser endless runner where you have almost no jump control — instead you hold to charge a polarity flip and get slung through the level by attracting or repelling from metal and magnet tiles mid-air.

Task: MagnetRunner: browser runner where a polarity switch attracts or repels you from metal and magnet tiles mid-air; better than generic runners by making attraction/repulsion the movement mechanic #game #web _(idea from Jarvis)_

## Why it is better than what exists
- Lane-swap runners (Subway Surfers clones) where the only input is left/right and physics is decorative
- Gravity-flip runners that give a single binary flip with no magnitude, timing, or charge
- Generic Phaser/JS runner templates that hard-code physics into the render loop and can't be tested headlessly
- Physics-sandbox toys that are fun to poke but have no scoring, difficulty curve, or run structure

## Features
- Charge-to-flip polarity: holding the switch fills a flux meter (0→1) and only a charged release flips your polarity, so a single tap can never save you
- Real inverse-square force field: F = k·q₁·q₂/d² clamped by an active radius, so distance and charge both matter
- Two tile classes with opposite signs — steel (attracts you when opposite polarity) and magnet (repels) — plus polarity-locked gates you must match to pass
- Momentum-based traversal: no jump button, only slingshots, wall-bounces, and mid-air polarity swaps to chain speed
- Flux budget: your charge drains while fields are live, forcing deliberate over-under pulls instead of spam
- Combo scoring coupled to physics: score only accrues when force is actually applied and a tile is shattered or collected
- Deterministic seeded world generation with a fixed-timestep sim, so any run can be replayed or verified
- Headless core package with zero DOM imports, driven by a `createGame(config)` state machine
- Headless CLI bot (`npm run sim`) that auto-plays a seed and reports score, used as a regression test for level fairness
- Daily seed mode, local best-score persistence behind a storage adapter interface
- Juice layer: polarity-tinted trails, screen shake scaled to force magnitude, WebAudio oscillator blips (no asset files)
- Bundle and frame-time budgets enforced in CI-style scripts

## Stack
TypeScript + Node 20, Vite for the browser shell, Vitest for tests, vanilla Canvas2D renderer, WebAudio for sound, no runtime dependencies, no paid services

## Becoming a plugin
Core lives in `packages/core` as a DOM-free TypeScript package exporting `createGame({ seed, config, storage })` returning `{ tick(dt), input(action, held), state, events }`. The Vite canvas app is only an adapter that reads `state` and forwards input. Wrapping as a plugin means importing that package and mapping host input/events to `input()` and rendering `state` — no changes to core logic.

## Steps
- [x] 1. Scaffold the repo: npm init, TypeScript, Vite, Vitest, `packages/core` + `apps/web` split, add `npm test` and `npm run build` scripts, and commit a passing smoke test that imports the core entry point.
- [ ] 2. Define core types (Player, Tile, World, RunState, InputAction) and a seeded RNG plus fixed-timestep loop in `packages/core`, with a test asserting two runs of the same seed produce identical state hashes after 600 ticks.
- [ ] 3. Implement seeded world generation (tile runs, polarity distribution, gaps, polarity-locked gates) and a test over 50 seeds asserting no unreachable gaps and that every gap has a viable polarity solution.
- [ ] 4. Implement the charge-to-flip polarity mechanic: holding the switch accumulates flux 0→1 over ~250ms and only a charged release flips polarity; test across 5 seeds that a single 1-frame tap never flips it.
- [ ] 5. Implement the force field: F = k·q₁·q₂/d² clamped by an active radius, and a test asserting |F| inside the player's active zone exceeds a meaningful threshold and decays monotonically with distance.
- [ ] 6. Integrate forces into player physics (velocity, position, gravity, ground friction, wall bounce) and test that a fully charged repel from a steel wall lifts the player measurably higher than a baseline free-jump height.
- [ ] 7. Implement tile interactions (shatter, collect, damage, polarity-locked gate pass/fail) and a test asserting score and combo only change when force was actually applied and a tile was consumed.
- [ ] 8. Implement the flux budget drain and run lifecycle (start, death, restart, best score) behind a storage adapter interface, with tests using an in-memory adapter and asserting flux cannot be refilled by spamming the switch.
- [ ] 9. Build the Canvas2D renderer and input layer in `apps/web` reading core state only, plus a test that the renderer module imports no core mutators and a stubbed render pass leaves state unchanged.
- [ ] 10. Add the juice layer: polarity-tinted trails, force-scaled screen shake, particle bursts on shatter, and WebAudio oscillator SFX with no asset files; verify with a headless event-count test.
- [ ] 11. Add the difficulty ramp and daily-seed mode, with a test asserting difficulty parameters are monotonic across distance for 20 seeds.
- [ ] 12. Add the headless CLI bot `npm run sim -- --seed N --ticks 3000` using a simple pull policy, and a test asserting the bot clears a baseline score threshold on 5 seeds (level-fairness regression).
- [ ] 13. Add performance and size gates: `npm run bench` asserting sim tick under 4ms with 1000 live tiles and the web bundle under 200KB gzipped, wired into `npm test`.
- [ ] 14. Write the README: how to run (`npm install && npm run dev`, `npm test`, `npm run sim`), controls, tuning constants table, and how to wrap the core as a plugin via `createGame()` plus a host input/render adapter.

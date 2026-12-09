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
- [x] 2. Define core types (Player, Tile, World, RunState, InputAction) and a seeded RNG plus fixed-timestep loop in `packages/core`, with a test asserting two runs of the same seed produce identical state hashes after 600 ticks.
- [x] 3. Implement seeded world generation (tile runs, polarity distribution, gaps, polarity-locked gates) and a test over 50 seeds asserting no unreachable gaps and that every gap has a viable polarity solution.
- [x] 4. Implement the charge-to-flip polarity mechanic: holding the switch accumulates flux 0→1 over ~250ms and only a charged release flips polarity; test across 5 seeds that a single 1-frame tap never flips it.
- [x] 5. Implement the force field: F = k·q₁·q₂/d² clamped by an active radius, and a test asserting |F| inside the player's active zone exceeds a meaningful threshold and decays monotonically with distance.
- [x] 6. Integrate forces into player physics (velocity, position, gravity, ground friction, wall bounce) and test that a fully charged repel from a steel wall lifts the player measurably higher than a baseline free-jump height.
- [x] 7. Fix the live-sim integration test in `packages/core/test/interactions.test.ts`: the failing test 'score and combo only move on consumed tiles during a real run' needs to track ALL events emitted by `game.tick()` (not just filter by tick offset), accumulate them into a local array each iteration, and assert that every score/combo delta is explained by a corresponding tileShattered, tileCollected, gatePassed, or gateFailed event in that batch. Verify with `npm test` showing 17/17 passing.
- [x] 8. Add unit-level tests for each tile interaction type in isolation: (1) shatter a steel tile with matching polarity and assert score increases by the combo-multiplied amount, (2) collect a magnet tile and assert score increases, (3) fail a polarity-locked gate and assert combo resets to 0 and health decreases, (4) pass a polarity-locked gate with correct polarity and assert no damage. Each test should call `resolveTileInteraction` directly with a controlled player/tile state and assert the returned result object. Verify with `npm test` showing all new tests passing alongside existing ones.
- [x] 9. Run the full test suite (`npm test`), TypeScript check (`npx tsc --noEmit`), and build (`npm run build`) to confirm step 7 is fully complete with no regressions. If any test fails, fix it. Once all pass, commit with message 'feat(core): step 7 — tile interactions (shatter, collect, damage, gate pass/fail) with force-coupled scoring tests'.
- [x] 10. Implement the flux budget drain and run lifecycle (start, death, restart, best score) behind a storage adapter interface, with tests using an in-memory adapter and asserting flux cannot be refilled by spamming the switch.
- [x] 11. Build the Canvas2D renderer and input layer in `apps/web` reading core state only, plus a test that the renderer module imports no core mutators and a stubbed render pass leaves state unchanged.
- [x] 12. Add the juice layer: polarity-tinted trails, force-scaled screen shake, particle bursts on shatter, and WebAudio oscillator SFX with no asset files; verify with a headless event-count test.
- [x] 13. Add the difficulty ramp and daily-seed mode, with a test asserting difficulty parameters are monotonic across distance for 20 seeds.
- [x] 14. Fix gate reachability for ground-running bot: adjust gate tile Y positions in `packages/core/src/worldgen.ts` so gates are within contact radius of a ground-level player (near `config.groundY`), then verify existing worldgen fairness tests still pass with `npm test` and confirm the bot survives past gates on seed 42 with `npm run sim -- --seed 42 --ticks 3000`
- [x] 15. Write `packages/core/test/bot.test.ts`: run `runBot` on 5 seeds × 3000 ticks, assert each run achieves score ≥ a baseline threshold and the player survives (not dead), then verify with `npm test` showing all tests passing
- [x] 16. Run full validation suite (`npm test`, `npm run typecheck`, `npm run build`, `npm run sim -- --seed 42 --ticks 3000`), update README with `npm run sim` usage docs, and commit with message 'feat(core): step 14 — headless CLI bot with pull policy and level-fairness regression test'
- [ ] 17. Add performance and size gates: `npm run bench` asserting sim tick under 4ms with 1000 live tiles and the web bundle under 200KB gzipped, wired into `npm test`.
- [ ] 18. Write the README: how to run (`npm install && npm run dev`, `npm test`, `npm run sim`), controls, tuning constants table, and how to wrap the core as a plugin via `createGame()` plus a host input/render adapter.

# Changelog

All notable changes to this project are documented in this file.

## [0.1.0]

Initial release of MagnetRunner — a browser endless runner where polarity flips and magnet force fields are the movement mechanic.

### Core (`@magnetrunner/core`)

- DOM-free, deterministic simulation core with zero runtime dependencies, driven by a `createGame({ seed, config, storage })` state machine returning `{ tick(dt), input(action, held), state, events }`.
- Seeded mulberry32 RNG and a fixed-timestep loop; two runs of the same seed produce identical state hashes.
- Seeded world generation: tile runs, polarity distribution, gaps, and polarity-locked gates, with fairness invariants validated across 50 seeds (no unreachable gaps; every gap has a viable polarity solution).
- Charge-to-flip polarity mechanic: holding the switch accumulates flux 0→1 over ~250ms; only a charged release flips polarity, so a single 1-frame tap never flips.
- Real inverse-square force field: F = k·q₁·q₂/d² clamped by an active radius; steel attracts the opposite polarity and repels the matching one, magnets invert the mapping.
- Player physics integration: velocity, gravity, ground friction, wall bounce, and a minimum-run-speed floor; a fully charged repel lifts the player measurably higher than the baseline free-jump apex.
- Tile interactions with force-coupled scoring: shatter steel, collect magnets, pass/fail polarity-locked gates; score and combo only move when force was actually applied and the tile was consumed.
- Flux budget: holding the switch drains charge, so spamming can never refill the meter.
- Run lifecycle (start, death, restart, best score) behind a `StorageAdapter` interface — the core never touches localStorage directly.
- Difficulty ramp: monotonic difficulty parameters across distance for 20 seeds, with gap widths computed against the difficulty-scaled jump reach so fairness survives at full difficulty.
- Daily-seed mode: pure FNV-1a hash of the UTC calendar date.
- Headless CLI bot (`npm run sim -- --seed <N> --ticks <N> [--daily]`) with a deterministic pull-policy autoplayer, used as a level-fairness regression harness (5 seeds × 3000 ticks, score ≥ 1000 baseline).
- Performance and size gates: sim tick under 4ms with 1000 live tiles, web bundle under 200KB gzipped, enforced via `npm run bench` and inside `npm test`.

### Web shell (`@magnetrunner/web`)

- Vite + Canvas2D adapter that reads core state only and forwards input; the renderer imports no core mutators and never mutates state (test-enforced).
- Keyboard/pointer input adapter mapping to `game.input('flip', held)`, deduped per physical press, with a restart key gated by run status.
- Juice layer: polarity-tinted trails, force-scaled screen shake, particle bursts on tile events, and WebAudio oscillator SFX with no asset files — all verified headlessly.
- Best-score persistence through a localStorage-backed storage adapter.

### Project

- TypeScript + Node 20 monorepo (npm workspaces), Vitest test suite (111 tests), no runtime dependencies.
- README with run instructions, controls, tuning-constants table, and a plugin-wrapping guide.
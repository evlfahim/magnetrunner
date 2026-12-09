/**
 * Performance benchmark harness (step 17).
 *
 * Two gates are enforced by `npm run bench` (and re-checked inside `npm test`
 * via test/bench.test.ts):
 *
 *  1. **Sim tick budget.** A fixed-timestep tick must complete in under
 *     `TICK_BUDGET_MS` (4ms) while the world carries at least
 *     `TICK_TILE_COUNT` (1000) live tiles. The harness drives the real
 *     `createGame()` state machine with a synthetic 1000-tile world injected
 *     through the public `state` surface, then times individual ticks with
 *     `process.hrtime.bigint()` (no wall-clock rounding).
 *
 *  2. **Bundle size budget.** The built web bundle (all JS assets under
 *     `apps/web/dist/assets`) must total under `BUNDLE_BUDGET_BYTES`
 *     (200KB) *gzipped*. The harness gzips each asset with `node:zlib` and
 *     sums the compressed sizes, so the number matches what a browser would
 *     actually download.
 *
 * Both gates are pure functions over the filesystem / simulation, so the
 * CLI (`npm run bench`) and the test suite share one implementation and can
 * never disagree.
 */

import { gzipSync } from 'node:zlib';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGame, DEFAULT_CONFIG } from './index.js';
import type { GameConfig, GameHandle, Tile } from './index.js';

/** Per-tick wall-clock budget in milliseconds. */
export const TICK_BUDGET_MS = 4;

/** Minimum number of live tiles the tick benchmark must carry. */
export const TICK_TILE_COUNT = 1000;

/** Total gzipped web bundle budget in bytes (200 KB). */
export const BUNDLE_BUDGET_BYTES = 200 * 1024;

/** Ticks timed per benchmark run (warm-up ticks are excluded). */
export const BENCH_TICKS = 300;

/** Warm-up ticks discarded before timing (JIT + allocation settling). */
export const BENCH_WARMUP_TICKS = 60;

export interface TickBenchResult {
  /** Live tile count carried during the benchmark. */
  tileCount: number;
  /** Ticks timed (excluding warm-up). */
  ticks: number;
  /** Mean tick duration in milliseconds. */
  meanMs: number;
  /** Slowest single tick in milliseconds. */
  maxMs: number;
  /** 95th-percentile tick duration in milliseconds. */
  p95Ms: number;
  /** Whether the mean tick duration is under the budget. */
  passed: boolean;
}

export interface BundleBenchResult {
  /** Absolute path of the assets directory that was measured. */
  assetsDir: string;
  /** JS asset files found (name → raw bytes). */
  files: { name: string; rawBytes: number; gzipBytes: number }[];
  /** Total gzipped bytes across all JS assets. */
  totalGzipBytes: number;
  /** Whether the total is under the budget. */
  passed: boolean;
}

/**
 * Builds a synthetic tile field of `count` tiles spread across the band
 * ahead of the player, cycling through steel/magnet/gate kinds so every
 * forcefield and interaction branch is exercised. Tiles are placed in a
 * dense grid so the player's contact/force sweeps hit many of them per tick.
 */
export function buildSyntheticTiles(count: number, config: GameConfig): Tile[] {
  const tiles: Tile[] = [];
  const kinds = ['steel', 'magnet', 'gate'] as const;
  // Dense grid: 40px cells, ~8 columns per 320px row band.
  const cols = 8;
  const cell = 40;
  const startY = config.groundY - 320;
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const kind = kinds[i % kinds.length]!;
    tiles.push({
      id: i + 1,
      kind,
      pos: {
        x: col * cell + (row % 2) * (cell / 2),
        y: startY + row * cell,
      },
      size: { x: 40, y: kind === 'gate' ? 80 : 40 },
      charge: kind === 'gate' ? (i % 2 === 0 ? 1 : -1) : kind === 'steel' ? 1 : -1,
      consumed: false,
    });
  }
  return tiles;
}

/**
 * Runs the tick benchmark: creates a real game, injects a synthetic world of
 * `tileCount` live tiles, runs warm-up ticks, then times `BENCH_TICKS`
 * individual ticks. The player is kept alive by topping health up each tick
 * (the benchmark measures tick cost, not gameplay).
 */
export function runTickBenchmark(
  tileCount: number = TICK_TILE_COUNT,
  ticks: number = BENCH_TICKS,
  warmup: number = BENCH_WARMUP_TICKS,
): TickBenchResult {
  const game: GameHandle = createGame({ seed: 17, config: DEFAULT_CONFIG });

  // Inject the synthetic tile field through the public state surface.
  const tiles = buildSyntheticTiles(tileCount, DEFAULT_CONFIG);
  game.state.world.tiles.push(...tiles);
  game.state.world.nextTileId = tileCount + 1;

  // Warm up: let the JIT settle and the world stream in.
  for (let i = 0; i < warmup; i++) {
    game.tick(game.fixedDt);
    game.state.player.health = 3; // keep the run alive
  }

  const durationsMs: number[] = [];
  for (let i = 0; i < ticks; i++) {
    const t0 = process.hrtime.bigint();
    game.tick(game.fixedDt);
    const t1 = process.hrtime.bigint();
    durationsMs.push(Number(t1 - t0) / 1e6);
    game.state.player.health = 3; // keep the run alive
  }

  const sorted = [...durationsMs].sort((a, b) => a - b);
  const meanMs = durationsMs.reduce((s, d) => s + d, 0) / durationsMs.length;
  const maxMs = sorted[sorted.length - 1]!;
  const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!;

  return {
    tileCount: game.state.world.tiles.length,
    ticks,
    meanMs,
    maxMs,
    p95Ms,
    passed: meanMs < TICK_BUDGET_MS,
  };
}

/**
 * Runs the bundle-size benchmark: gzips every JS asset under
 * `apps/web/dist/assets` and sums the compressed sizes. Throws when the
 * build output is missing (the caller must run `npm run build` first).
 */
export function runBundleBenchmark(
  assetsDir: string = resolveBundleAssetsDir(),
): BundleBenchResult {
  let entries: string[];
  try {
    entries = readdirSync(assetsDir);
  } catch {
    throw new Error(
      `bundle benchmark: assets directory not found: ${assetsDir} — run \`npm run build\` first`,
    );
  }

  const files: BundleBenchResult['files'] = [];
  for (const name of entries) {
    if (!name.endsWith('.js')) continue;
    const path = join(assetsDir, name);
    const raw = readFileSync(path);
    const gz = gzipSync(raw, { level: 9 });
    files.push({ name, rawBytes: raw.byteLength, gzipBytes: gz.byteLength });
  }

  if (files.length === 0) {
    throw new Error(`bundle benchmark: no JS assets found under ${assetsDir}`);
  }

  const totalGzipBytes = files.reduce((s, f) => s + f.gzipBytes, 0);
  return {
    assetsDir,
    files,
    totalGzipBytes,
    passed: totalGzipBytes < BUNDLE_BUDGET_BYTES,
  };
}

/** Resolves `apps/web/dist/assets` relative to this module's location. */
export function resolveBundleAssetsDir(): string {
  // This file lives at packages/core/src/bench.ts (or dist/bench.js after
  // build); walk up to the repo root and into apps/web/dist/assets.
  const here = fileURLToPath(import.meta.url);
  const root = resolve(here, '../../../..');
  return join(root, 'apps/web/dist/assets');
}

/** Formats a byte count as a human-readable KB string. */
export function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** True when the given path exists and is a readable file. */
export function fileExists(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
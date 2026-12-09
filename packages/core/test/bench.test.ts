/**
 * Step 17: performance and size gates.
 *
 * These tests wire the two budgets into `npm test`:
 *  1. Sim tick benchmark: mean tick < 4ms with 1000 live tiles.
 *  2. Web bundle benchmark: total gzipped JS assets < 200KB.
 *
 * The bundle test skips (with a clear message) when the build output is
 * missing, so a fresh clone can run `npm test` before `npm run build`; the
 * `npm run bench` CLI fails loudly in that case instead.
 */

import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BENCH_TICKS,
  BENCH_WARMUP_TICKS,
  BUNDLE_BUDGET_BYTES,
  TICK_BUDGET_MS,
  TICK_TILE_COUNT,
  buildSyntheticTiles,
  formatKb,
  resolveBundleAssetsDir,
  runBundleBenchmark,
  runTickBenchmark,
} from '../src/bench.js';
import { DEFAULT_CONFIG } from '../src/index.js';

describe('step 17: performance gates', () => {
  it('synthetic tile field has the requested count and well-formed tiles', () => {
    const tiles = buildSyntheticTiles(TICK_TILE_COUNT, DEFAULT_CONFIG);
    expect(tiles).toHaveLength(TICK_TILE_COUNT);
    for (const tile of tiles) {
      expect(Number.isFinite(tile.pos.x)).toBe(true);
      expect(Number.isFinite(tile.pos.y)).toBe(true);
      expect(tile.consumed).toBe(false);
      expect(['steel', 'magnet', 'gate']).toContain(tile.kind);
    }
  });

  it(
    `sim tick stays under ${TICK_BUDGET_MS}ms with ${TICK_TILE_COUNT} live tiles`,
    () => {
      const result = runTickBenchmark();

      // The benchmark must actually carry the required tile load.
      expect(result.tileCount).toBeGreaterThanOrEqual(TICK_TILE_COUNT);
      expect(result.ticks).toBe(BENCH_TICKS);
      expect(result.meanMs).toBeLessThan(TICK_BUDGET_MS);
      expect(result.passed).toBe(true);
      // Sanity: every timed tick completed with a finite duration.
      expect(result.maxMs).toBeGreaterThanOrEqual(result.meanMs);
      expect(result.p95Ms).toBeLessThanOrEqual(result.maxMs);
    },
    60_000,
  );
});

describe('step 17: bundle size gates', () => {
  const assetsDir = resolveBundleAssetsDir();
  const built = hasJsAssets(assetsDir);

  it(
    `web bundle stays under ${formatKb(BUNDLE_BUDGET_BYTES)} gzipped`,
    () => {
      if (!built) {
        // Skip rather than fail: `npm test` may run before `npm run build`.
        // The `npm run bench` CLI fails loudly in this case.
        console.warn(
          `bundle gate: no build output under ${assetsDir} — run \`npm run build\` first (skipping)`,
        );
        return;
      }

      const result = runBundleBenchmark();
      expect(result.files.length).toBeGreaterThan(0);
      expect(result.totalGzipBytes).toBeLessThan(BUNDLE_BUDGET_BYTES);
      expect(result.passed).toBe(true);
    },
    30_000,
  );
});

function hasJsAssets(dir: string): boolean {
  try {
    return readdirSync(dir).some((name) => name.endsWith('.js'));
  } catch {
    return false;
  }
}
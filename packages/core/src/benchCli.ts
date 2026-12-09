/**
 * Performance + size gate CLI (step 17).
 *
 * Usage:
 *   npm run bench
 *
 * Runs two gates and exits non-zero when either fails:
 *  1. Sim tick budget: mean tick < 4ms with 1000 live tiles.
 *  2. Web bundle budget: total gzipped JS assets < 200KB.
 *
 * The same implementations are exercised by test/bench.test.ts, so the CLI
 * and `npm test` can never disagree.
 */

import {
  BENCH_TICKS,
  BENCH_WARMUP_TICKS,
  BUNDLE_BUDGET_BYTES,
  TICK_BUDGET_MS,
  TICK_TILE_COUNT,
  formatKb,
  runBundleBenchmark,
  runTickBenchmark,
} from './bench.js';

function main(): number {
  console.log('MagnetRunner performance + size gates');
  console.log('');

  // --- Gate 1: sim tick budget ---
  console.log(
    `[1/2] sim tick: mean < ${TICK_BUDGET_MS}ms with ${TICK_TILE_COUNT} live tiles ` +
      `(${BENCH_WARMUP_TICKS} warm-up + ${BENCH_TICKS} timed ticks)`,
  );
  const tick = runTickBenchmark();
  console.log(
    `      tiles=${tick.tileCount} mean=${tick.meanMs.toFixed(3)}ms ` +
      `p95=${tick.p95Ms.toFixed(3)}ms max=${tick.maxMs.toFixed(3)}ms`,
  );
  console.log(`      ${tick.passed ? 'PASS' : 'FAIL'}`);
  console.log('');

  // --- Gate 2: bundle size budget ---
  console.log(`[2/2] web bundle: total gzipped < ${formatKb(BUNDLE_BUDGET_BYTES)}`);
  let bundle;
  try {
    bundle = runBundleBenchmark();
  } catch (err) {
    console.error(`      FAIL — ${(err as Error).message}`);
    return 1;
  }
  for (const f of bundle.files) {
    console.log(
      `      ${f.name}: ${formatKb(f.rawBytes)} raw → ${formatKb(f.gzipBytes)} gzipped`,
    );
  }
  console.log(`      total: ${formatKb(bundle.totalGzipBytes)} gzipped`);
  console.log(`      ${bundle.passed ? 'PASS' : 'FAIL'}`);
  console.log('');

  if (!tick.passed || !bundle.passed) {
    console.error('bench: one or more gates failed');
    return 1;
  }
  console.log('bench: all gates passed');
  return 0;
}

process.exit(main());
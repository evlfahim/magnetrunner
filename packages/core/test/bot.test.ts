import { describe, expect, it } from 'vitest';
import { createGame, createMemoryStorage, runBot } from '../src/index.js';
import type { BotRunResult } from '../src/index.js';

/**
 * Level-fairness regression tests for the pull-policy bot (step 15).
 *
 * The bot is the reference autoplayer: if it cannot clear a baseline score
 * on a seed within the tick budget, the level is unfair (or the bot policy
 * regressed) and these tests fail. Observed scores across a broad seed sweep
 * land in the ~1200–1850 range for 3000 ticks, so the baseline below leaves
 * a comfortable margin while still catching real regressions.
 */

/** Seeds exercised by the fairness sweep. */
const FAIRNESS_SEEDS = [1, 7, 42, 1234, 2024] as const;

/** Ticks per run (~50s of simulated play at 60Hz). */
const TICK_BUDGET = 3000;

/**
 * Baseline score every seed must reach. Chosen well below the observed
 * minimum (~1220) so ordinary tuning drift does not flake the suite, but
 * high enough that a broken bot policy or an unfair level fails loudly.
 */
const BASELINE_SCORE = 1000;

function playSeed(seed: number, ticks = TICK_BUDGET): BotRunResult {
  const game = createGame({ seed, storage: createMemoryStorage() });
  return runBot(game, ticks);
}

describe('bot level-fairness regression', () => {
  it.each(FAIRNESS_SEEDS)(
    'seed %d: bot survives %d ticks with score >= %d',
    (seed) => {
      const result = playSeed(seed);

      expect(result.survived, `seed ${seed} died before the tick budget`).toBe(true);
      expect(result.ticks).toBe(TICK_BUDGET);
      expect(result.score).toBeGreaterThanOrEqual(BASELINE_SCORE);
    },
  );

  it('every fairness seed clears the baseline and stays alive', () => {
    for (const seed of FAIRNESS_SEEDS) {
      const result = playSeed(seed);
      expect(result.survived).toBe(true);
      expect(result.score).toBeGreaterThanOrEqual(BASELINE_SCORE);
      // The run must actually progress: distance and combo prove the bot is
      // scoring through physics interactions, not idling.
      expect(result.distance).toBeGreaterThan(0);
      expect(result.bestCombo).toBeGreaterThan(0);
    }
  });

  it('bot runs are deterministic: the same seed replays identically', () => {
    const a = playSeed(42);
    const b = playSeed(42);
    expect(a).toEqual(b);
  });

  it('the bot never dies on a fairness seed even with a longer budget', () => {
    // A longer budget must not resurrect a dead run: survival is monotonic
    // per seed because the sim is deterministic and the policy is stateless
    // over time beyond the held-switch flag.
    const result = playSeed(42, 4000);
    expect(result.survived).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(BASELINE_SCORE);
  });
});
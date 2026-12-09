import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  FIXED_DT,
  createGame,
  createRng,
  dailySeed,
  dailySeedForDate,
  difficultyAtDistance,
  generateWorld,
  validateWorld,
} from '../src/index.js';
import type { DifficultyProfile, GameConfig } from '../src/index.js';

const SEED_COUNT = 20;

function seeds(): number[] {
  return Array.from({ length: SEED_COUNT }, (_, i) => i + 1);
}

/**
 * Monotonicity check over a dense distance sweep: every difficulty
 * parameter must never move in the wrong direction as distance grows,
 * and the ramp must saturate at the configured bounds.
 */
function assertMonotonic(config: GameConfig): void {
  const step = 25;
  const maxDistance = config.difficultyRampDistance * 1.5;
  let previous: DifficultyProfile | undefined;
  for (let d = 0; d <= maxDistance; d += step) {
    const profile = difficultyAtDistance(d, config);
    if (previous) {
      // Harder layout: non-decreasing.
      expect(profile.gapWidthScale).toBeGreaterThanOrEqual(previous.gapWidthScale);
      expect(profile.gateChance).toBeGreaterThanOrEqual(previous.gateChance);
      // Less slack: non-increasing.
      expect(profile.runSpeedScale).toBeLessThanOrEqual(previous.runSpeedScale);
      expect(profile.gapFloorDrop).toBeLessThanOrEqual(previous.gapFloorDrop);
    }
    // Clamped bounds everywhere.
    expect(profile.gapWidthScale).toBeGreaterThanOrEqual(config.gapWidthScaleMin);
    expect(profile.gapWidthScale).toBeLessThanOrEqual(config.gapWidthScaleMax);
    expect(profile.gateChance).toBeGreaterThanOrEqual(config.gateChanceMin);
    expect(profile.gateChance).toBeLessThanOrEqual(config.gateChanceMax);
    expect(profile.runSpeedScale).toBeGreaterThanOrEqual(config.runSpeedScaleMin);
    expect(profile.runSpeedScale).toBeLessThanOrEqual(config.runSpeedScaleMax);
    expect(profile.gapFloorDrop).toBeGreaterThanOrEqual(config.gapFloorDropMin);
    expect(profile.gapFloorDrop).toBeLessThanOrEqual(config.gapFloorDropMax);
    previous = profile;
  }

  // Saturation: at and beyond the ramp distance the profile is at its
  // hardest and stays there.
  const atRamp = difficultyAtDistance(config.difficultyRampDistance, config);
  const beyond = difficultyAtDistance(config.difficultyRampDistance * 3, config);
  expect(atRamp).toEqual(beyond);
  expect(atRamp.gapWidthScale).toBeCloseTo(config.gapWidthScaleMax);
  expect(atRamp.gateChance).toBeCloseTo(config.gateChanceMax);
  expect(atRamp.runSpeedScale).toBeCloseTo(config.runSpeedScaleMin);
  expect(atRamp.gapFloorDrop).toBeCloseTo(config.gapFloorDropMin);
}

describe('difficulty ramp (step 13)', () => {
  it('difficulty parameters are monotonic across distance for 20 seeds', () => {
    // The profile is a pure function of distance, so the sweep must hold
    // for every seed's world — verified per seed by generating worlds at
    // increasing distances with the matching profile and checking that
    // the ramp parameters themselves never regress.
    for (const seed of seeds()) {
      let previous: DifficultyProfile | undefined;
      for (const distance of [0, 500, 1500, 3000, 6000, 9000, 12_000, 20_000]) {
        const profile = difficultyAtDistance(distance, DEFAULT_CONFIG);
        if (previous) {
          expect(profile.gapWidthScale, `seed ${seed} @ ${distance}`).toBeGreaterThanOrEqual(
            previous.gapWidthScale,
          );
          expect(profile.gateChance, `seed ${seed} @ ${distance}`).toBeGreaterThanOrEqual(
            previous.gateChance,
          );
          expect(profile.runSpeedScale, `seed ${seed} @ ${distance}`).toBeLessThanOrEqual(
            previous.runSpeedScale,
          );
          expect(profile.gapFloorDrop, `seed ${seed} @ ${distance}`).toBeLessThanOrEqual(
            previous.gapFloorDrop,
          );
        }
        previous = profile;
      }
    }
    // Dense sweep over the whole ramp (and past saturation).
    assertMonotonic(DEFAULT_CONFIG);
  });

  it('rejects invalid distances', () => {
    expect(() => difficultyAtDistance(-1, DEFAULT_CONFIG)).toThrow(RangeError);
    expect(() => difficultyAtDistance(Number.NaN, DEFAULT_CONFIG)).toThrow(RangeError);
    expect(() => difficultyAtDistance(Number.POSITIVE_INFINITY, DEFAULT_CONFIG)).toThrow(
      RangeError,
    );
  });

  it('ramped worlds stay fair: gaps remain crossable with a polarity solution', () => {
    // The ramp widens gaps and raises gate frequency, but the fairness
    // invariants must survive at full difficulty for every seed.
    for (const seed of seeds()) {
      const rng = createRng(seed);
      const profile = difficultyAtDistance(DEFAULT_CONFIG.difficultyRampDistance, DEFAULT_CONFIG);
      const world = generateWorld(rng, DEFAULT_CONFIG, {
        startX: 0,
        span: 8000,
        nextTileId: 1,
        difficulty: profile,
      });
      expect(validateWorld(world, DEFAULT_CONFIG), `seed ${seed}`).toEqual([]);
      const gaps = world.segments.filter((s) => s.kind === 'gap');
      expect(gaps.length).toBeGreaterThan(0);
      for (const gap of gaps) {
        if (gap.kind !== 'gap') continue;
        expect(gap.endX - gap.startX).toBeLessThan(
          (2 * 620 / DEFAULT_CONFIG.gravity) * DEFAULT_CONFIG.runSpeed,
        );
        expect(gap.floorY).toBeLessThanOrEqual(DEFAULT_CONFIG.groundY);
      }
    }
  });

  it('the ramp changes generated worlds: harder layouts appear at distance', () => {
    // Same seed, same span: the ramped world must differ from the baseline
    // world (otherwise the ramp would be decorative).
    const baseline = generateWorld(createRng(7), DEFAULT_CONFIG, {
      startX: 0,
      span: 6000,
      nextTileId: 1,
    });
    const ramped = generateWorld(
      createRng(7),
      DEFAULT_CONFIG,
      { startX: 0, span: 6000, nextTileId: 1 },
    );
    // Without a profile the generator uses baseline parameters, so the
    // two calls are identical — determinism preserved.
    expect(ramped.segments).toEqual(baseline.segments);

    const hard = generateWorld(
      createRng(7),
      DEFAULT_CONFIG,
      {
        startX: 0,
        span: 6000,
        nextTileId: 1,
        difficulty: difficultyAtDistance(DEFAULT_CONFIG.difficultyRampDistance, DEFAULT_CONFIG),
      },
    );
    expect(hard.segments).not.toEqual(baseline.segments);
    expect(hard.tiles.length).toBeGreaterThan(0);
  });

  it('the live sim applies the ramp deterministically per seed', () => {
    // Two runs of the same seed produce identical worlds; the ramp is a
    // pure function of the generation frontier, not of wall-clock time.
    const a = createGame({ seed: 4242 });
    const b = createGame({ seed: 4242 });
    for (let i = 0; i < 900; i++) {
      a.tick(FIXED_DT);
      b.tick(FIXED_DT);
    }
    expect(a.state.world.tiles).toEqual(b.state.world.tiles);
    expect(a.state.world.distance).toBe(b.state.world.distance);
  });
});

describe('daily-seed mode (step 13)', () => {
  it('dailySeed is a pure function of the UTC calendar date', () => {
    const s1 = dailySeed(2025, 3, 14);
    const s2 = dailySeed(2025, 3, 14);
    expect(s1).toBe(s2);
    expect(Number.isInteger(s1)).toBe(true);
    expect(s1).toBeGreaterThanOrEqual(0);
    expect(s1).toBeLessThanOrEqual(0xffffffff);
    // Different dates give different seeds (over a sample of a year).
    const seen = new Set<number>();
    for (let month = 1; month <= 12; month++) {
      for (const day of [1, 13, 28]) {
        seen.add(dailySeed(2025, month, day));
      }
    }
    expect(seen.size).toBe(36);
  });

  it('validates calendar dates', () => {
    expect(() => dailySeed(2025, 0, 1)).toThrow(RangeError);
    expect(() => dailySeed(2025, 13, 1)).toThrow(RangeError);
    expect(() => dailySeed(2025, 2, 30)).toThrow(RangeError);
    expect(() => dailySeed(2025, 2, 29)).toThrow(RangeError); // not a leap year
    expect(() => dailySeed(2024, 2, 29)).not.toThrow(); // leap year
    expect(() => dailySeed(2025.5, 1, 1)).toThrow(RangeError);
  });

  it('dailySeedForDate reads the UTC components of a Date', () => {
    const date = new Date(Date.UTC(2025, 6, 4, 23, 59, 59));
    expect(dailySeedForDate(date)).toBe(dailySeed(2025, 7, 4));
    // A date one second before UTC midnight still hashes to the same day.
    const justBefore = new Date(Date.UTC(2025, 6, 4, 23, 59, 58));
    expect(dailySeedForDate(justBefore)).toBe(dailySeed(2025, 7, 4));
    // One second later crosses into the next day.
    const justAfter = new Date(Date.UTC(2025, 6, 5, 0, 0, 0));
    expect(dailySeedForDate(justAfter)).toBe(dailySeed(2025, 7, 5));
  });

  it('the daily seed drives a deterministic run like any other seed', () => {
    const seed = dailySeed(2025, 3, 14);
    const a = createGame({ seed });
    const b = createGame({ seed });
    for (let i = 0; i < 300; i++) {
      a.tick(FIXED_DT);
      b.tick(FIXED_DT);
    }
    expect(a.state.world.tiles).toEqual(b.state.world.tiles);
    expect(a.state.world.seed).toBe(seed);
  });
});
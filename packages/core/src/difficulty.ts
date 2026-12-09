/**
 * Difficulty ramp (step 13).
 *
 * Difficulty is a pure function of horizontal distance travelled. Every
 * parameter is monotonic in distance:
 *  - `gapWidthScale` and `gateChance` are non-decreasing (harder layout),
 *  - `runSpeed` and `gapFloorDrop` are non-increasing (less slack),
 *  - all parameters clamp to fixed bounds, so the ramp saturates instead
 *    of growing without limit.
 *
 * The world generator consumes a `DifficultyProfile` (see worldgen.ts) so
 * the ramp is applied at generation time without mutating GameConfig, and
 * the sim stays deterministic: same seed + same distance ⇒ same profile.
 */

import type { GameConfig } from './types.js';

export interface DifficultyProfile {
  /** Distance (world units) at which the ramp reaches its hardest state. */
  rampDistance: number;
  /** Multiplier on the baseline gap width range; non-decreasing with distance. */
  gapWidthScale: number;
  /** Probability branch threshold for gates; non-decreasing with distance. */
  gateChance: number;
  /** Multiplier on run speed; non-increasing with distance (less slack). */
  runSpeedScale: number;
  /** How far below the ground line gap floors may sit; non-increasing. */
  gapFloorDrop: number;
  /**
   * How much of the run-speed slack is spent on widening gaps versus
   * lowering gap floors, as a fraction in [0, 1]. The two effects trade
   * off so the reachable jump arc (and therefore gap fairness) stays
   * constant across the ramp.
   */
  gapWidthTradeoff: number;
}

/**
 * Computes the difficulty profile for a given distance. Pure: identical
 * inputs always produce identical outputs, and the result is clamped at
 * both ends so the ramp is bounded and monotonic everywhere.
 */
export function difficultyAtDistance(distance: number, config: GameConfig): DifficultyProfile {
  if (!Number.isFinite(distance) || distance < 0) {
    throw new RangeError('difficultyAtDistance requires a finite, non-negative distance');
  }
  const rampDistance = config.difficultyRampDistance;
  const t = Math.min(1, distance / rampDistance);

  const gapWidthScale =
    config.gapWidthScaleMin + (config.gapWidthScaleMax - config.gapWidthScaleMin) * t;
  const gateChance = config.gateChanceMin + (config.gateChanceMax - config.gateChanceMin) * t;
  const runSpeedScale =
    config.runSpeedScaleMax + (config.runSpeedScaleMin - config.runSpeedScaleMax) * t;
  const gapFloorDrop =
    config.gapFloorDropMax + (config.gapFloorDropMin - config.gapFloorDropMax) * t;

  return {
    rampDistance,
    gapWidthScale,
    gateChance,
    runSpeedScale,
    gapFloorDrop,
    gapWidthTradeoff: config.gapWidthTradeoff,
  };
}

/**
 * The effective run speed at a given difficulty: the baseline run speed
 * scaled by the profile. The world generator uses this (instead of
 * config.runSpeed) when computing the baseline jump reach, so gap
 * fairness is preserved across the whole ramp: the reach shrinks exactly
 * as fast as gaps widen (see the fairness coupling in worldgen).
 */
export function effectiveRunSpeed(config: GameConfig, difficulty?: DifficultyProfile): number {
  const scale = difficulty?.runSpeedScale ?? 1;
  return config.runSpeed * scale;
}
/**
 * Inverse-square force fields (step 5).
 *
 * Every tile carries a signed charge q₂. The player carries a signed
 * polarity q₁. The force magnitude follows Coulomb's law
 *
 *     F = k · q₁ · q₂ / d²
 *
 * clamped by an active radius: beyond `config.activeRadius` from the tile
 * center the field contributes exactly zero, and inside it the magnitude
 * decays monotonically with distance (strictly, except at the clamp
 * boundary where it is pinned to zero).
 *
 * Sign convention (y grows downward, forces are applied to velocity):
 *  - F > 0 pushes the player *away* from the tile (repulsion).
 *  - F < 0 pulls the player *toward* the tile (attraction).
 *
 * Tile classes map to behavior through the tile's charge sign:
 *  - steel tiles carry charge +1: they attract the player when the player's
 *    polarity is opposite (q₁·q₂ < 0 → pull) and repel when it matches.
 *  - magnet tiles carry charge -1 and invert the interaction: they repel the
 *    player when the polarity matches and attract when it is opposite.
 *    See `tileFieldSign` below for the exact mapping.
 *
 * This module is pure math over plain data: no DOM, no RNG, no mutation of
 * the world, so it is trivially testable and reusable by the step 6 physics
 * integration and the step 12 CLI bot.
 */

import type { GameConfig, Player, Tile, Vec2 } from './types.js';

/** Minimum distance used to avoid a singularity at d = 0. */
export const MIN_FIELD_DISTANCE = 12;

/**
 * Signed field strength q₂ for a tile. Steel tiles carry +1, magnets -1,
 * and gates carry their required polarity (gates are pass/fail, not force
 * sources — `tileFieldSign` returns 0 for them).
 */
export function tileCharge(tile: Tile): number {
  return tile.charge;
}

/**
 * Signed interaction factor q₁·q₂ between the player and a tile.
 * Positive means repulsion, negative means attraction. Gates never apply
 * force (they are polarity-locked pass/fail obstacles handled in step 7).
 *
 * Magnets invert the raw product so that a magnet tile (charge -1) repels a
 * player with matching polarity and attracts the opposite one, while steel
 * (charge +1) attracts the opposite polarity and repels the matching one.
 */
export function tileFieldSign(player: Player, tile: Tile): number {
  if (tile.consumed || tile.kind === 'gate') return 0;
  const base = player.polarity * tile.charge;
  return tile.kind === 'magnet' ? -base : base;
}

/** Distance between two points. */
export function fieldDistance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Scalar force magnitude (world units of acceleration) that a single tile
 * applies to the player at distance `d`, clamped by the active radius.
 *
 *   |F| = k / max(d, MIN_FIELD_DISTANCE)²   for d <= activeRadius
 *   |F| = 0                                 for d >  activeRadius
 *
 * The result is always >= 0; direction is resolved by `tileForce`.
 */
export function fieldMagnitude(d: number, config: GameConfig): number {
  if (!Number.isFinite(d) || d > config.activeRadius) return 0;
  const clamped = Math.max(d, MIN_FIELD_DISTANCE);
  return config.fieldConstant / (clamped * clamped);
}

/**
 * Signed force vector a tile applies to the player. The vector points along
 * the player→tile axis scaled by the signed magnitude:
 *
 *   F > 0 → away from the tile (repel), F < 0 → toward the tile (attract).
 *
 * Returns a zero vector when the tile is out of range, consumed, a gate, or
 * the player sits exactly on the tile center (no defined direction).
 */
export function tileForce(player: Player, tile: Tile, config: GameConfig): Vec2 {
  const sign = tileFieldSign(player, tile);
  if (sign === 0) return { x: 0, y: 0 };

  const dx = tile.pos.x - player.pos.x;
  const dy = tile.pos.y - player.pos.y;
  const d = Math.hypot(dx, dy);
  if (d > config.activeRadius || d === 0) return { x: 0, y: 0 };

  const magnitude = fieldMagnitude(d, config);
  // Unit vector from tile toward the player is (-dx, -dy)/d. Repulsion
  // (sign > 0) pushes along that direction; attraction pulls the other way.
  const scale = (sign * magnitude) / d;
  return { x: -dx * scale, y: -dy * scale };
}

/**
 * Net force vector from every live tile within the active radius. Pure
 * function: reads the world, never mutates it.
 */
export function netForce(player: Player, tiles: readonly Tile[], config: GameConfig): Vec2 {
  let fx = 0;
  let fy = 0;
  for (const tile of tiles) {
    const f = tileForce(player, tile, config);
    fx += f.x;
    fy += f.y;
  }
  return { x: fx, y: fy };
}

/**
 * Scalar magnitude of the net force applied to the player. This is the
 * quantity the step 5 test asserts is meaningful inside the active zone and
 * monotonically decaying with distance.
 */
export function netForceMagnitude(player: Player, tiles: readonly Tile[], config: GameConfig): number {
  const f = netForce(player, tiles, config);
  return Math.hypot(f.x, f.y);
}
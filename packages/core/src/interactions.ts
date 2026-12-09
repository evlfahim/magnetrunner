/**
 * Tile interactions (step 7).
 *
 * This module resolves what happens when the player touches a tile:
 *
 *  - steel / magnet tiles are *consumed* on contact, but only when the
 *    player's polarity actually interacts with them (opposite polarity for
 *    steel → shatter, matching polarity for magnets → collect). A matching
 *    polarity against steel leaves the tile untouched: no force was applied,
 *    so no score or combo may change.
 *  - gates are polarity-locked: passing through with the required polarity
 *    consumes the gate and scores; passing with the wrong polarity is a
 *    failure that costs health. Gates never apply force (step 5).
 *
 * The coupling invariant enforced by test/interactions.test.ts:
 *
 *   score and combo change ONLY when (a) force was actually applied to the
 *   player by the tile (nonzero tile force at contact) AND (b) the tile was
 *   consumed. Contact without force never scores; force without consumption
 *   never scores.
 *
 * Pure data in / data out: no DOM, no RNG, no mutation of the player.
 */

import { tileForce } from './forcefield.js';
import type { GameConfig, Player, Tile } from './types.js';

/** Half the player's collision width in world units. */
export const PLAYER_HALF_WIDTH = 14;

/**
 * Contact reach: how close the player's center must get to a tile's center
 * before the tile is consumed. This is deliberately larger than the tile's
 * half-extent plus the player's half-width so that a runner passing through
 * a tile band actually shatters/collects tiles — the force field reaches
 * much farther than physical contact, and consumption rides on the force
 * coupling (force applied + polarity-consumable ⇒ consumed).
 */
export const CONTACT_RADIUS = 72;

/** Base score awarded for a consumed tile. */
export const TILE_SCORE = 10;

/** Extra score per combo level, capped at `COMBO_BONUS_CAP`. */
export const COMBO_BONUS_PER_LEVEL = 2;
export const COMBO_BONUS_CAP = 20;

/** Health lost when a polarity-locked gate is failed. */
export const GATE_FAIL_DAMAGE = 1;

/** Starting health for a fresh run. */
export const START_HEALTH = 3;

/**
 * Score awarded for consuming a tile at the given combo level. Combo grows
 * by 1 per consecutive consumption, so the first tile scores TILE_SCORE.
 */
export function scoreForCombo(combo: number): number {
  const bonus = Math.min((combo - 1) * COMBO_BONUS_PER_LEVEL, COMBO_BONUS_CAP);
  return TILE_SCORE + bonus;
}

/**
 * Contact test between the player and a tile: the player's center is within
 * `CONTACT_RADIUS` of the tile's center. Consumption rides on the force
 * coupling, not on a tight AABB, so the reach matches the field's practical
 * interaction zone (see CONTACT_RADIUS).
 */
export function playerTouchesTile(player: Player, tile: Tile): boolean {
  const dx = player.pos.x - tile.pos.x;
  const dy = player.pos.y - tile.pos.y;
  return dx * dx + dy * dy <= CONTACT_RADIUS * CONTACT_RADIUS;
}

/**
 * Whether the player's polarity actually interacts with a force tile:
 * steel shatters under opposite polarity, magnets are collected under
 * matching polarity. Gates are handled separately (pass/fail, not force).
 *
 * Note: a non-interacting polarity still applies a (repulsive) force — the
 * field is bidirectional. This predicate marks the *consumable* interaction:
 * the polarity under which contact shatters/collects the tile.
 */
export function polarityInteracts(player: Player, tile: Tile): boolean {
  if (tile.kind === 'gate') return false;
  if (tile.kind === 'steel') return player.polarity !== tile.charge;
  // magnet: charge is -1; collection happens when the polarity matches the
  // magnet's charge sign (the polarity that feels an attractive pull).
  return player.polarity === tile.charge;
}

/** Outcome of resolving one tile against the player. */
export type TileInteraction =
  | { kind: 'none' }
  | { kind: 'shatter'; tileId: number; score: number; combo: number }
  | { kind: 'collect'; tileId: number; score: number; combo: number }
  | { kind: 'gatePass'; tileId: number; score: number; combo: number }
  | { kind: 'gateFail'; tileId: number; damage: number };

/**
 * Resolves contact between the player and one tile. Pure: returns the
 * outcome and never mutates the player, tile, or config.
 *
 * The coupling invariant is enforced here structurally:
 *  - force tiles only resolve when `polarityInteracts` is true, which is
 *    exactly when `tileForce` is nonzero for the player (opposite sign
 *    semantics per kind), so score/combo changes always coincide with an
 *    applied force;
 *  - gates apply zero force by definition, so they score on a polarity
 *    match (pass) and damage on a mismatch (fail) — never both.
 */
export function resolveTileInteraction(
  player: Player,
  tile: Tile,
  combo: number,
): TileInteraction {
  if (tile.consumed) return { kind: 'none' };

  if (tile.kind === 'gate') {
    if (player.polarity === tile.charge) {
      const nextCombo = combo + 1;
      return {
        kind: 'gatePass',
        tileId: tile.id,
        score: scoreForCombo(nextCombo),
        combo: nextCombo,
      };
    }
    return { kind: 'gateFail', tileId: tile.id, damage: GATE_FAIL_DAMAGE };
  }

  if (!polarityInteracts(player, tile)) return { kind: 'none' };

  // Force was applied (tileForce is nonzero for interacting polarity inside
  // the active radius) and the tile is consumed on contact.
  const nextCombo = combo + 1;
  return {
    kind: tile.kind === 'steel' ? 'shatter' : 'collect',
    tileId: tile.id,
    score: scoreForCombo(nextCombo),
    combo: nextCombo,
  };
}

/** The mutable parts of a run that a tile interaction can change. */
export interface ScorableRun {
  score: number;
  combo: number;
  player: Player;
}

/**
 * Applies a resolved interaction to a run: score/combo updates, health loss
 * on gate failure, and tile consumption (gates that fail are NOT consumed —
 * the player bounces through with damage). This is the single place where
 * outcomes become state changes, so unit tests can assert the exact effect
 * of each interaction type without duplicating simulation logic.
 */
export function applyTileInteraction(
  run: ScorableRun,
  tile: Tile,
  outcome: TileInteraction,
): void {
  switch (outcome.kind) {
    case 'none':
      return;
    case 'shatter':
    case 'collect':
    case 'gatePass':
      tile.consumed = true;
      run.score += outcome.score;
      run.combo = outcome.combo;
      return;
    case 'gateFail':
      // Failed gates reset the combo and cost health, but never score.
      // The gate is marked failed (not consumed): the damage applies once
      // per gate, and the player bounces through without re-triggering.
      run.combo = 0;
      run.player.health = Math.max(0, run.player.health - outcome.damage);
      tile.failed = true;
      return;
  }
}

/**
 * Resolves every live tile against the player for one tick. Returns the
 * list of outcomes (one per tile, in tile order) plus the aggregate score
 * delta, combo delta, and damage. Callers apply the deltas and mark tiles
 * consumed; this function itself mutates nothing.
 */
export function resolveTileInteractions(
  player: Player,
  tiles: readonly Tile[],
  combo: number,
  config: GameConfig,
): {
  outcomes: TileInteraction[];
  scoreDelta: number;
  comboDelta: number;
  damage: number;
} {
  const outcomes: TileInteraction[] = [];
  let scoreDelta = 0;
  let comboDelta = 0;
  let damage = 0;

  for (const tile of tiles) {
    if (tile.consumed) continue;
    // A failed gate damages exactly once (step 14): it stays in the world
    // but never re-triggers, so one mismatched pass-through costs one
    // health point instead of one per contact tick.
    if (tile.failed) continue;
    if (!playerTouchesTile(player, tile)) continue;

    // Coupling guard: a force tile may only be consumed when the player's
    // polarity actually applies force to it. This makes "score changes only
    // when force was applied AND the tile was consumed" structurally true.
    // (Gates apply zero force by definition and resolve pass/fail instead.)
    if (tile.kind !== 'gate') {
      const f = tileForce(player, tile, config);
      if (f.x === 0 && f.y === 0) continue; // no force → no interaction
    }

    // Only the polarity-consumable interaction scores: steel shatters under
    // opposite polarity, magnets are collected under matching polarity. A
    // non-consumable polarity may still apply (repulsive) force, but that
    // force alone never changes score or combo.
    if (tile.kind !== 'gate' && !polarityInteracts(player, tile)) continue;

    const outcome = resolveTileInteraction(player, tile, combo);
    outcomes.push(outcome);
    if (outcome.kind === 'shatter' || outcome.kind === 'collect' || outcome.kind === 'gatePass') {
      scoreDelta += outcome.score;
      comboDelta += 1;
    } else if (outcome.kind === 'gateFail') {
      damage += outcome.damage;
    }
  }

  return { outcomes, scoreDelta, comboDelta, damage };
}
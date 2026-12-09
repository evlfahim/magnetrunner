/**
 * Player physics integration (step 6).
 *
 * The simulation tick applies, in order:
 *  1. Net tile force (inverse-square fields, step 5) to velocity.
 *  2. Ground friction while grounded: horizontal velocity relaxes toward
 *     `config.runSpeed` at `config.groundFriction` per second.
 *  3. A minimum-run-speed floor so a repel can never fully stall the run.
 *  4. Gravity (only while airborne) plus the vertical force component.
 *  5. Position integration, then wall bounce and ground clamp.
 *
 * Wall bounce: when the player's horizontal velocity is negative (a field
 * pulled them backwards into a "wall" behind them), the x component flips
 * and scales by `config.wallBounceRestitution`, keeping a fraction of the
 * incoming speed.
 *
 * This module is pure math over plain data — no DOM, no RNG — so the
 * baseline-jump comparison in the step 6 test can drive it directly.
 */

import { netForce } from './forcefield.js';
import { BASELINE_JUMP_VELOCITY } from './worldgen.js';
import type { GameConfig, Player, Tile } from './types.js';

/** Half the player's collision height in world units. */
export const PLAYER_HALF_HEIGHT = 16;

/**
 * Analytic baseline free-jump height: the apex of a jump launched straight
 * up with `BASELINE_JUMP_VELOCITY` under `config.gravity` alone.
 *
 *   h = v² / (2g)
 *
 * The step 6 test asserts a fully charged repel from a steel wall lifts the
 * player measurably higher than this height.
 */
export function baselineJumpHeight(config: GameConfig): number {
  return (BASELINE_JUMP_VELOCITY * BASELINE_JUMP_VELOCITY) / (2 * config.gravity);
}

/**
 * The minimal world view physics needs: the player, the live tiles, and the
 * config. The full `RunState` satisfies this structurally.
 */
export interface PhysicsWorld {
  player: Player;
  tiles: readonly Tile[];
  config: GameConfig;
}

/**
 * Advances the player by one fixed timestep `dt` seconds. Mutates `player`
 * only; reads tiles and config. Returns the net force vector that was
 * applied this step (useful for the juice layer's force-scaled shake).
 */
export function stepPhysics(world: PhysicsWorld, dt: number): { x: number; y: number } {
  const { player, tiles, config } = world;

  // 1. Net tile force → velocity.
  const force = netForce(player, tiles, config);
  player.vel.x += force.x * dt;
  if (!player.onGround) {
    player.vel.y += force.y * dt;
  }

  // 2. Ground friction: relax horizontal velocity toward runSpeed.
  if (player.onGround) {
    const decay = Math.min(1, config.groundFriction * dt);
    player.vel.x += (config.runSpeed - player.vel.x) * decay;
  }

  // 3. Gravity while airborne.
  if (!player.onGround) {
    player.vel.y += config.gravity * dt;
  }

  // 4. Position integration.
  player.pos.x += player.vel.x * dt;
  player.pos.y += player.vel.y * dt;

  // Wall bounce: moving backwards means the player hit a wall behind them;
  // flip and damp the horizontal component so the next step pushes forward.
  if (player.vel.x < 0) {
    player.vel.x = -player.vel.x * config.wallBounceRestitution;
  }

  // Minimum run speed floor: the runner never fully stalls (applied after
  // the bounce so a damped flip still leaves forward motion).
  if (player.vel.x < config.minRunSpeed) player.vel.x = config.minRunSpeed;

  // Ground clamp.
  if (player.pos.y >= config.groundY) {
    player.pos.y = config.groundY;
    player.vel.y = 0;
    player.onGround = true;
  } else if (player.onGround && player.pos.y < config.groundY) {
    player.onGround = false;
  }

  return force;
}
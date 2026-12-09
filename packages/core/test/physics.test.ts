/**
 * Step 6: player physics integration tests.
 *
 * Headline assertion: a fully charged repel from a steel wall lifts the
 * player measurably higher than the baseline free-jump height (v²/2g with
 * BASELINE_JUMP_VELOCITY under gravity alone).
 *
 * Also covers: gravity + ground clamp, ground friction relaxing horizontal
 * velocity toward runSpeed, wall bounce flipping negative horizontal
 * velocity, and the minimum-run-speed floor.
 */

import { describe, expect, it } from 'vitest';
import {
  BASELINE_JUMP_VELOCITY,
  DEFAULT_CONFIG,
  FIXED_DT,
  baselineJumpHeight,
  createGame,
  stepPhysics,
} from '../src/index.js';
import type { GameConfig, Player, Tile } from '../src/index.js';

const config: GameConfig = DEFAULT_CONFIG;

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    pos: { x: 0, y: config.groundY },
    vel: { x: config.runSpeed, y: 0 },
    polarity: 1,
    flux: 0,
    onGround: true,
    alive: true,
    ...overrides,
  };
}

function makeSteelWall(x: number, y: number): Tile {
  return {
    id: 1,
    kind: 'steel',
    pos: { x, y },
    size: { x: 40, y: 40 },
    charge: 1,
    consumed: false,
  };
}

/** Simulates a straight-up baseline jump until the player lands again. */
function baselineJumpApex(): number {
  const player = makePlayer({
    onGround: false,
    vel: { x: 0, y: -BASELINE_JUMP_VELOCITY },
  });
  let apex = player.pos.y;
  for (let i = 0; i < 600 && !player.onGround; i++) {
    stepPhysics({ player, tiles: [], config }, FIXED_DT);
    apex = Math.min(apex, player.pos.y);
  }
  return config.groundY - apex;
}

describe('physics: baseline jump', () => {
  it('simulated baseline apex matches the analytic v²/2g height', () => {
    const simulated = baselineJumpApex();
    const analytic = baselineJumpHeight(config);
    // Semi-implicit Euler overshoots the analytic apex by at most ~½·g·dt·v/g.
    expect(simulated).toBeGreaterThan(analytic * 0.95);
    expect(simulated).toBeLessThan(analytic * 1.15);
  });

  it('the player lands back on the ground after a baseline jump', () => {
    const player = makePlayer({
      onGround: false,
      vel: { x: 0, y: -BASELINE_JUMP_VELOCITY },
    });
    for (let i = 0; i < 600 && !player.onGround; i++) {
      stepPhysics({ player, tiles: [], config }, FIXED_DT);
    }
    expect(player.onGround).toBe(true);
    expect(player.pos.y).toBe(config.groundY);
    expect(player.vel.y).toBe(0);
  });
});

describe('physics: charged repel from a steel wall', () => {
  /**
   * Runs the repel scenario: the player stands on the ground next to a
   * steel wall, flips to the matching polarity (steel repels matching),
   * then leaves the ground with the baseline jump velocity while the wall
   * pushes them away. Returns the apex height above the ground line.
   */
  function repelApex(): number {
    // Steel wall directly below-left of the launch point: the repulsion
    // vector points up-and-away, lifting the player.
    const wall = makeSteelWall(0, config.groundY + 60);
    const player = makePlayer({
      polarity: 1, // matching polarity → steel repels
      onGround: false,
      pos: { x: 0, y: config.groundY },
      vel: { x: 0, y: -BASELINE_JUMP_VELOCITY },
    });
    let apex = player.pos.y;
    for (let i = 0; i < 600 && !player.onGround; i++) {
      stepPhysics({ player, tiles: [wall], config }, FIXED_DT);
      apex = Math.min(apex, player.pos.y);
    }
    return config.groundY - apex;
  }

  it('lifts the player measurably higher than the baseline free-jump height', () => {
    const withRepel = repelApex();
    const baseline = baselineJumpApex();
    // Measurably higher: at least 25% above the baseline apex.
    expect(withRepel).toBeGreaterThan(baseline * 1.25);
    // And above the analytic bound too.
    expect(withRepel).toBeGreaterThan(baselineJumpHeight(config));
  });

  it('a matching-polarity steel wall repels while the opposite polarity attracts', () => {
    const wall = makeSteelWall(0, config.groundY + 60);
    const matching = makePlayer({ polarity: 1, onGround: false });
    const opposite = makePlayer({ polarity: -1, onGround: false });
    stepPhysics({ player: matching, tiles: [wall], config }, FIXED_DT);
    stepPhysics({ player: opposite, tiles: [wall], config }, FIXED_DT);
    // Repel pushes the player up (y decreases → vel.y negative contribution).
    expect(matching.vel.y).toBeLessThan(opposite.vel.y);
  });
});

describe('physics: ground friction, wall bounce, speed floor', () => {
  it('ground friction relaxes horizontal velocity toward runSpeed', () => {
    const player = makePlayer({ vel: { x: 600, y: 0 }, onGround: true });
    for (let i = 0; i < 240; i++) {
      stepPhysics({ player, tiles: [], config }, FIXED_DT);
    }
    expect(player.vel.x).toBeCloseTo(config.runSpeed, 0);
  });

  it('wall bounce flips negative horizontal velocity and keeps restitution', () => {
    const player = makePlayer({ vel: { x: -300, y: 0 }, onGround: false });
    stepPhysics({ player, tiles: [], config }, FIXED_DT);
    // Negative velocity was flipped and scaled by the restitution factor,
    // then floored at minRunSpeed (180 > 60, so the floor does not bind).
    expect(player.vel.x).toBeGreaterThan(0);
    expect(player.vel.x).toBeCloseTo(300 * config.wallBounceRestitution, 0);
  });

  it('the minimum run speed floor prevents a full stall', () => {
    const player = makePlayer({ vel: { x: -5000, y: 0 }, onGround: false });
    // A huge backwards pull (e.g. deep inside an attracting field) still
    // leaves the player moving forward after the bounce + floor.
    for (let i = 0; i < 10; i++) {
      player.vel.x = -5000;
      stepPhysics({ player, tiles: [], config }, FIXED_DT);
      expect(player.vel.x).toBeGreaterThanOrEqual(config.minRunSpeed);
    }
  });
});

describe('physics: integration into the live sim', () => {
  it('the live game keeps the player grounded and running on an idle seed', () => {
    const game = createGame({ seed: 4242 });
    for (let i = 0; i < 600; i++) {
      game.tick(FIXED_DT);
    }
    const { player, world } = game.state;
    expect(player.alive).toBe(true);
    expect(player.onGround).toBe(true);
    expect(player.pos.y).toBe(config.groundY);
    expect(world.distance).toBeGreaterThan(0);
    // Horizontal speed stays bounded: fields may nudge it, but the runner
    // never stalls below the floor nor runs away unbounded.
    expect(player.vel.x).toBeGreaterThanOrEqual(config.minRunSpeed);
    expect(player.vel.x).toBeLessThan(config.runSpeed * 4);
  });

  it('physics integration stays deterministic across identical seeds', () => {
    function run(seed: number): string {
      const game = createGame({ seed });
      for (let i = 0; i < 300; i++) game.tick(FIXED_DT);
      return JSON.stringify(game.state);
    }
    expect(run(31337)).toBe(run(31337));
  });
});
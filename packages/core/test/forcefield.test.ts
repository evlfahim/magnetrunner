/**
 * Step 5: inverse-square force field tests.
 *
 * Asserts:
 *  - |F| inside the player's active zone exceeds a meaningful threshold
 *    (comparable to gravity, so fields can actually move the player).
 *  - |F| decays monotonically with distance (strictly inside the active
 *    radius, pinned to zero beyond it).
 *  - The clamp boundary: zero force just outside activeRadius.
 *  - Sign semantics: steel attracts opposite polarity, magnets repel
 *    matching polarity, gates never apply force.
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  MIN_FIELD_DISTANCE,
  fieldMagnitude,
  netForceMagnitude,
  tileFieldSign,
  tileForce,
} from '../src/index.js';
import type { GameConfig, Player, Tile } from '../src/index.js';

function makePlayer(polarity: 1 | -1, x = 0, y = 200): Player {
  return {
    pos: { x, y },
    vel: { x: 0, y: 0 },
    polarity,
    flux: 0,
    onGround: false,
    alive: true,
  };
}

function makeTile(kind: 'steel' | 'magnet', charge: 1 | -1, x: number, y = 200): Tile {
  return {
    id: 1,
    kind,
    pos: { x, y },
    size: { x: 40, y: 40 },
    charge,
    consumed: false,
  };
}

const config: GameConfig = DEFAULT_CONFIG;

describe('force field: magnitude and decay', () => {
  it('exceeds a meaningful threshold inside the active zone', () => {
    // At 60 units from a steel tile with opposite polarity, the force must
    // be large enough to matter: at least half of gravity (1800 u/s²).
    const player = makePlayer(-1);
    const tile = makeTile('steel', 1, 60);
    const magnitude = netForceMagnitude(player, [tile], config);

    expect(magnitude).toBeGreaterThan(config.gravity * 0.5);
    // Sanity: k/d² = 15e6 / 3600 ≈ 4167.
    expect(magnitude).toBeCloseTo(config.fieldConstant / (60 * 60), 3);
  });

  it('decays monotonically with distance', () => {
    const player = makePlayer(-1);
    const tile = makeTile('steel', 1, 0);
    const distances: number[] = [];
    for (let d = MIN_FIELD_DISTANCE; d <= config.activeRadius; d += 8) {
      distances.push(d);
    }

    let previous = Infinity;
    for (const d of distances) {
      const magnitude = fieldMagnitude(d, config);
      expect(magnitude).toBeLessThan(previous);
      previous = magnitude;
    }
  });

  it('is clamped to zero beyond the active radius', () => {
    const player = makePlayer(-1);
    const tile = makeTile('steel', 1, config.activeRadius + 1);
    expect(fieldMagnitude(config.activeRadius + 1, config)).toBe(0);
    expect(netForceMagnitude(player, [tile], config)).toBe(0);
    // Exactly at the radius the field is still live.
    expect(fieldMagnitude(config.activeRadius, config)).toBeGreaterThan(0);
  });

  it('never divides by zero at the tile center', () => {
    const player = makePlayer(-1);
    const tile = makeTile('steel', 1, player.pos.x, player.pos.y);
    // No defined direction at d = 0, so the vector force is zero, but the
    // scalar magnitude stays finite (clamped at MIN_FIELD_DISTANCE).
    expect(tileForce(player, tile, config)).toEqual({ x: 0, y: 0 });
    expect(Number.isFinite(fieldMagnitude(0, config))).toBe(true);
  });
});

describe('force field: direction and sign semantics', () => {
  it('steel attracts the opposite polarity (force points toward the tile)', () => {
    const player = makePlayer(-1, 0, 200);
    const tile = makeTile('steel', 1, 100, 200);
    const f = tileForce(player, tile, config);
    // Tile is to the right (+x); attraction pulls the player toward it.
    expect(f.x).toBeGreaterThan(0);
    expect(f.y).toBeCloseTo(0, 6);
  });

  it('steel repels the matching polarity (force points away)', () => {
    const player = makePlayer(1, 0, 200);
    const tile = makeTile('steel', 1, 100, 200);
    const f = tileForce(player, tile, config);
    expect(f.x).toBeLessThan(0);
  });

  it('magnets repel the matching polarity', () => {
    const player = makePlayer(1, 0, 200);
    const tile = makeTile('magnet', -1, 100, 200);
    const f = tileForce(player, tile, config);
    expect(f.x).toBeLessThan(0);
  });

  it('magnets attract the opposite polarity', () => {
    const player = makePlayer(-1, 0, 200);
    const tile = makeTile('magnet', -1, 100, 200);
    const f = tileForce(player, tile, config);
    expect(f.x).toBeGreaterThan(0);
  });

  it('gates and consumed tiles never apply force', () => {
    const player = makePlayer(1, 0, 200);
    const gate: Tile = { ...makeTile('steel', 1, 50), kind: 'gate' };
    const consumed = makeTile('steel', 1, 50);
    consumed.consumed = true;
    expect(tileFieldSign(player, gate)).toBe(0);
    expect(tileFieldSign(player, consumed)).toBe(0);
    expect(tileForce(player, gate, config)).toEqual({ x: 0, y: 0 });
    expect(tileForce(player, consumed, config)).toEqual({ x: 0, y: 0 });
  });

  it('net force sums contributions from multiple live tiles', () => {
    // Two steel tiles with opposite charges equidistant from the player:
    // the left tile attracts (pulls -x) and the right tile repels (pushes
    // -x), so the forces add rather than cancel.
    const player = makePlayer(-1, 0, 200);
    const left = makeTile('steel', 1, -80);
    const right = makeTile('steel', -1, 80);
    const single = netForceMagnitude(player, [left], config);
    expect(netForceMagnitude(player, [left, right], config)).toBeCloseTo(2 * single, 6);
    // A single tile alone is strong.
    expect(single).toBeGreaterThan(0);
  });
});
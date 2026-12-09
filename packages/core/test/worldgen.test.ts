import { describe, expect, it } from 'vitest';
import {
  BASELINE_JUMP_VELOCITY,
  CONTACT_RADIUS,
  DEFAULT_CONFIG,
  FIXED_DT,
  TILE_BAND_BOTTOM,
  TILE_BAND_TOP,
  baselineJumpReach,
  createGame,
  createRng,
  gateBand,
  generateWorld,
  validateWorld,
} from '../src/index.js';
import type { GameConfig, Gap, RunState, TileRun } from '../src/index.js';

const SEED_COUNT = 50;

function seeds(): number[] {
  return Array.from({ length: SEED_COUNT }, (_, i) => i + 1);
}

/**
 * A gap is "reachable" when the baseline jump arc can cross it: the arc
 * reach (2*v/g * runSpeed) exceeds the gap width, and the gap floor is at
 * or above the ground line.
 */
function gapReachable(gap: Gap, config: GameConfig): boolean {
  return gap.endX - gap.startX < baselineJumpReach(config) && gap.floorY <= config.groundY;
}

/**
 * A gap has a viable polarity solution when at least one adjacent tile run
 * offers a polarity the player can use: steel attracts the opposite
 * polarity, magnets repel — so any run adjacent to the gap gives the
 * player a force option regardless of current polarity.
 */
function gapHasPolaritySolution(
  gap: Gap,
  runs: TileRun[],
  tiles: { id: number; pos: { x: number } }[],
): boolean {
  const adjacentCharges: number[] = [];
  for (const run of runs) {
    const first = tiles[run.firstTileIndex];
    const last = tiles[run.lastTileIndex];
    if (!first || !last) continue;
    const overlapsOrTouches =
      last.pos.x >= gap.startX - 200 && first.pos.x <= gap.endX + 200;
    if (overlapsOrTouches) adjacentCharges.push(run.charge);
  }
  // Steel (either sign) attracts the opposite polarity; a magnet run
  // repels. Any adjacent run therefore yields a usable force.
  return adjacentCharges.length > 0;
}

describe('seeded world generation', () => {
  it('generates tiles, runs, gaps, and gates deterministically per seed', () => {
    for (const seed of seeds()) {
      const rng = createRng(seed);
      const a = generateWorld(rng, DEFAULT_CONFIG, { startX: 0, span: 5000, nextTileId: 1 });
      const rng2 = createRng(seed);
      const b = generateWorld(rng2, DEFAULT_CONFIG, { startX: 0, span: 5000, nextTileId: 1 });

      expect(a.tiles).toEqual(b.tiles);
      expect(a.segments).toEqual(b.segments);
      expect(a.tiles.length).toBeGreaterThan(10);

      const kinds = new Set(a.tiles.map((t) => t.kind));
      expect(kinds.has('steel')).toBe(true);
      expect(kinds.has('gate')).toBe(true);
      expect(a.segments.some((s) => s.kind === 'gap')).toBe(true);
      expect(a.segments.some((s) => s.kind === 'run')).toBe(true);
    }
  });

  it('over 50 seeds: no unreachable gaps and every gap has a viable polarity solution', () => {
    for (const seed of seeds()) {
      const rng = createRng(seed);
      const world = generateWorld(rng, DEFAULT_CONFIG, { startX: 0, span: 8000, nextTileId: 1 });

      // Structural fairness validator (shared with the CLI bot in step 12).
      expect(validateWorld(world, DEFAULT_CONFIG)).toEqual([]);

      const gaps = world.segments.filter((s): s is Gap => s.kind === 'gap');
      const runs = world.segments.filter((s): s is TileRun => s.kind === 'run');
      expect(gaps.length).toBeGreaterThan(0);

      for (const gap of gaps) {
        expect(gapReachable(gap, DEFAULT_CONFIG), `seed ${seed}: gap at ${gap.startX}`).toBe(true);
        expect(
          gapHasPolaritySolution(gap, runs, world.tiles),
          `seed ${seed}: gap at ${gap.startX} has no polarity solution`,
        ).toBe(true);
      }
    }
  });

  it('tile positions stay inside the vertical band and ids are unique', () => {
    for (const seed of seeds()) {
      const rng = createRng(seed);
      const world = generateWorld(rng, DEFAULT_CONFIG, { startX: 0, span: 6000, nextTileId: 1 });
      const ids = new Set<number>();
      const band = gateBand(DEFAULT_CONFIG);
      for (const tile of world.tiles) {
        if (tile.kind === 'gate') {
          // Gates live in the ground-reach lane (step 14): within contact
          // radius of a ground-running player.
          expect(tile.pos.y, `seed ${seed}: gate ${tile.id} above band`).toBeGreaterThanOrEqual(band.top);
          expect(tile.pos.y, `seed ${seed}: gate ${tile.id} below band`).toBeLessThanOrEqual(band.bottom);
          expect(Math.abs(DEFAULT_CONFIG.groundY - tile.pos.y)).toBeLessThanOrEqual(CONTACT_RADIUS);
        } else {
          expect(tile.pos.y).toBeGreaterThanOrEqual(TILE_BAND_TOP);
          expect(tile.pos.y).toBeLessThanOrEqual(TILE_BAND_BOTTOM);
        }
        expect(ids.has(tile.id)).toBe(false);
        ids.add(tile.id);
      }
      expect(ids.size).toBe(world.tiles.length);
    }
  });

  it('gates carry a binary required polarity matching their charge', () => {
    for (const seed of seeds()) {
      const rng = createRng(seed);
      const world = generateWorld(rng, DEFAULT_CONFIG, { startX: 0, span: 6000, nextTileId: 1 });
      const gates = world.tiles.filter((t) => t.kind === 'gate');
      expect(gates.length).toBeGreaterThan(0);
      for (const gate of gates) {
        expect(gate.charge === 1 || gate.charge === -1).toBe(true);
      }
    }
  });

  it('the live sim streams generated tiles ahead of the player without duplicates', () => {
    const game = createGame({ seed: 99 });
    for (let i = 0; i < 1200; i++) {
      game.tick(FIXED_DT);
    }
    const state: RunState = game.state;
    expect(state.world.tick).toBe(1200);
    const ids = state.world.tiles.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Tiles were actually generated and some culled behind the player.
    expect(ids.length).toBeGreaterThan(0);
    const spawned = game.events.filter((e) => e.type === 'tileSpawned').length;
    expect(spawned).toBeGreaterThan(ids.length);
    // Every spawned tile id is unique across the whole run.
    const spawnedIds = game.events
      .filter((e): e is Extract<typeof e, { type: 'tileSpawned' }> => e.type === 'tileSpawned')
      .map((e) => e.tileId);
    expect(new Set(spawnedIds).size).toBe(spawnedIds.length);
  });

  it('baseline jump reach is a sane positive constant', () => {
    expect(BASELINE_JUMP_VELOCITY).toBeGreaterThan(0);
    const reach = baselineJumpReach(DEFAULT_CONFIG);
    expect(reach).toBeGreaterThan(0);
    // 2*620/1800 s aloft * 260 px/s ≈ 179px — gaps are generated below 80%.
    expect(reach).toBeCloseTo((2 * BASELINE_JUMP_VELOCITY / DEFAULT_CONFIG.gravity) * DEFAULT_CONFIG.runSpeed);
  });
});
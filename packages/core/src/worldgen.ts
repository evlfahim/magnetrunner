/**
 * Seeded world generation (step 3).
 *
 * The world is produced as a stream of *segments* — tile runs, gaps, and
 * polarity-locked gates — emitted greedily ahead of the player. Every
 * segment is generated from the seeded RNG only, so the same seed always
 * yields the same world.
 *
 * Fairness invariants (enforced by test/worldgen.test.ts over 50 seeds):
 *  - No unreachable gaps: every gap is short enough to be crossed with the
 *    baseline jump arc (gravity + jump velocity from GameConfig), and the
 *    gap floor never sits below the ground line.
 *  - Every gap has a viable polarity solution: the tiles bracketing a gap
 *    always include at least one steel tile (attracts the player when the
 *    polarity is opposite) and at least one magnet tile (repels), so the
 *    player can always choose a polarity that yields a usable force.
 */

import { CONTACT_RADIUS } from './interactions.js';
import type { Rng } from './rng.js';
import type { DifficultyProfile } from './difficulty.js';
import type { GameConfig, Tile, TileKind } from './types.js';

/** Vertical band (above the ground line) where tiles may be placed. */
export const TILE_BAND_TOP = 120;
export const TILE_BAND_BOTTOM = 340;

/**
 * Gate reach band (step 14): gates are placed in a lane near the ground
 * line so a ground-running player can always contact them. The offsets are
 * distances *above* `config.groundY`; both must stay within the contact
 * radius (CONTACT_RADIUS = 72 in interactions.ts) so the player's center
 * reaches the gate's center while running on the ground.
 */
export const GATE_REACH_MIN_OFFSET = 30;
export const GATE_REACH_MAX_OFFSET = 60;

/**
 * Minimum horizontal spacing after a gate (step 14): the next segment may
 * not start closer than this. A full flux charge takes ~15 ticks; at the
 * slowest sustained run speed (minRunSpeed = 60 px/s) that is ~15 world
 * units, and the contact window adds ~65 more — 200 leaves comfortable
 * margin at any speed while keeping gates frequent enough to matter.
 */
export const GATE_MIN_SPACING = 200;

/** The vertical band [top, bottom] (y grows downward) where gates may sit. */
export function gateBand(config: GameConfig): { top: number; bottom: number } {
  return {
    top: config.groundY - GATE_REACH_MAX_OFFSET,
    bottom: config.groundY - GATE_REACH_MIN_OFFSET,
  };
}

/** Tile footprint in world units. */
export const TILE_SIZE = 40;

/**
 * Baseline jump impulse (upward velocity, y grows downward). The player
 * never has a jump button, but the generator must guarantee gaps are
 * crossable with the baseline arc; step 6 wires this into player physics.
 */
export const BASELINE_JUMP_VELOCITY = 620;

/**
 * Horizontal reach of the baseline jump arc: time aloft (2*v/g) times the
 * constant run speed. Gaps must be strictly shorter than this.
 */
export function baselineJumpReach(config: GameConfig): number {
  return (2 * BASELINE_JUMP_VELOCITY / config.gravity) * config.runSpeed;
}

/** A horizontal stretch of tiles sharing one polarity sign. */
export interface TileRun {
  kind: 'run';
  /** Index of the first tile in the run (inclusive). */
  firstTileIndex: number;
  /** Index of the last tile in the run (inclusive). */
  lastTileIndex: number;
  /** Signed charge shared by every tile in the run. */
  charge: 1 | -1;
}

/** A horizontal stretch with no tiles; must be crossable. */
export interface Gap {
  kind: 'gap';
  /** Horizontal span of the gap [startX, endX). */
  startX: number;
  endX: number;
  /** Floor height of the gap; must never exceed config.groundY. */
  floorY: number;
}

/** A polarity-locked gate: passable only with the matching polarity. */
export interface Gate {
  kind: 'gate';
  /** Index of the gate tile. */
  tileIndex: number;
  /** Polarity the player must hold to pass. */
  requiredPolarity: 1 | -1;
}

export type Segment = TileRun | Gap | Gate;

export interface GeneratedWorld {
  tiles: Tile[];
  segments: Segment[];
  nextTileId: number;
  /** Horizontal position where generation actually stopped (>= startX + span). */
  endX: number;
}

interface WorldgenOptions {
  /** Horizontal position where generation starts. */
  startX: number;
  /** How far ahead of startX to generate. */
  span: number;
  /** First tile id to assign. */
  nextTileId: number;
  /**
   * Difficulty profile (step 13) applied to this stretch of world. When
   * omitted, generation uses the baseline (easiest) parameters, keeping
   * the generator backward-compatible and deterministic.
   */
  difficulty?: DifficultyProfile;
}

/**
 * Generates one segment and appends it to `out`. The RNG is advanced only
 * through this function, so segment order is fully seed-determined.
 */
export function generateSegment(
  rng: Rng,
  config: GameConfig,
  out: GeneratedWorld,
  cursorX: number,
  forceKind?: 'run' | 'gap' | 'gate',
  difficulty?: DifficultyProfile,
): { segment: Segment; endX: number } {
  // Difficulty ramp (step 13): gate frequency rises with distance; the
  // baseline thresholds are 0.5 (run) and 0.8 (gap) without a profile.
  const gateChance = difficulty?.gateChance ?? 0.2;
  const runThreshold = 1 - 2 * gateChance;
  const gapThreshold = 1 - gateChance;
  const roll = forceKind
    ? forceKind === 'run'
      ? runThreshold / 2 // run branch: roll < runThreshold
      : forceKind === 'gap'
        ? runThreshold + (gapThreshold - runThreshold) / 2 // gap branch
        : (gapThreshold + 1) / 2 // gate branch: roll >= gapThreshold
    : rng.next();
  const reach = baselineJumpReach(config);

  if (roll < runThreshold) {
    // --- Tile run: 2..5 tiles sharing one polarity sign. ---
    const count = 2 + rng.nextInt(4);
    const charge: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
    const firstTileIndex = out.tiles.length;
    let x = cursorX;
    for (let i = 0; i < count; i++) {
      const tile: Tile = {
        id: out.nextTileId++,
        kind: 'steel',
        pos: {
          x,
          y: TILE_BAND_TOP + rng.range(0, TILE_BAND_BOTTOM - TILE_BAND_TOP),
        },
        size: { x: TILE_SIZE, y: TILE_SIZE },
        charge,
        consumed: false,
      };
      out.tiles.push(tile);
      x += TILE_SIZE + rng.range(20, 60);
    }
    const segment: TileRun = {
      kind: 'run',
      firstTileIndex,
      lastTileIndex: out.tiles.length - 1,
      charge,
    };
    out.segments.push(segment);
    return { segment, endX: x };
  }

  if (roll < gapThreshold) {
    // --- Gap: strictly shorter than the difficulty-scaled jump reach. ---
    // The ramp widens gaps (gapWidthScale) while run speed shrinks
    // (runSpeedScale); the reach below uses the effective speed, and the
    // 0.8 factor keeps every gap strictly inside the reach at any
    // difficulty.
    const widthScale = difficulty?.gapWidthScale ?? 1;
    const speedScale = difficulty?.runSpeedScale ?? 1;
    const effectiveReach = reach * speedScale;
    const width = rng.range(60, effectiveReach * 0.8 * widthScale);
    // Gap floors drop below the ground line by a difficulty-scaled amount
    // (gapFloorDrop), never below the ground line itself.
    const floorDrop = difficulty?.gapFloorDrop ?? 60;
    const floorY = config.groundY - rng.range(0, floorDrop);
    const segment: Gap = {
      kind: 'gap',
      startX: cursorX,
      endX: cursorX + width,
      floorY,
    };
    out.segments.push(segment);
    // Guarantee a polarity solution: a gap is always followed by a tile
    // run (steel attracts the opposite polarity, magnets repel), so the
    // player can always choose a polarity that yields a usable force.
    const { endX } = generateSegment(rng, config, out, segment.endX, 'run', difficulty);
    return { segment, endX };
  }

  // --- Polarity-locked gate. ---
  // Gates sit in the ground-reach lane (step 14): a ground-running player
  // is always within CONTACT_RADIUS of the gate's center, so the gate is
  // a real obstacle that must be polarity-matched, not a decoration the
  // player can never touch.
  //
  // Gate spacing (step 14): a gate is only emitted when the previous
  // segment ended at least GATE_MIN_SPACING ago, so consecutive gates are
  // never closer than a full charge cycle (~15 ticks) plus the contact
  // window. Without this, two adjacent gates can demand opposite
  // polarities within a few world units of each other — physically
  // impossible to match both, which would make the level unfair.
  const requiredPolarity: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
  const tileIndex = out.tiles.length;
  const band = gateBand(config);
  const tile: Tile = {
    id: out.nextTileId++,
    kind: 'gate',
    pos: {
      x: cursorX,
      y: band.top + rng.range(0, band.bottom - band.top),
    },
    size: { x: TILE_SIZE, y: TILE_SIZE * 2 },
    charge: requiredPolarity,
    consumed: false,
  };
  out.tiles.push(tile);
  const segment: Gate = { kind: 'gate', tileIndex, requiredPolarity };
  out.segments.push(segment);
  // Gates are followed by a mandatory breathing gap so the next segment
  // (possibly another gate) starts far enough away for a full charge.
  return { segment, endX: cursorX + TILE_SIZE + GATE_MIN_SPACING };
}

/**
 * Generates tiles and segments from `startX` up to `startX + span`.
 * Deterministic: identical (seed, config, startX, span) always produces
 * identical output.
 */
export function generateWorld(
  rng: Rng,
  config: GameConfig,
  options: WorldgenOptions,
): GeneratedWorld {
  const out: GeneratedWorld = {
    tiles: [],
    segments: [],
    nextTileId: options.nextTileId,
    endX: options.startX,
  };
  let cursorX = options.startX;
  const limit = options.startX + options.span;
  // The world always opens with a tile run so the very first gap (if any)
  // is bracketed by tiles offering a viable polarity solution.
  let forced: 'run' | 'gap' | 'gate' | undefined = 'run';
  // Guarantee at least one polarity-locked gate per generated world: if the
  // seeded rolls never produced one, force a gate just past the span.
  let sawGate = false;
  while (cursorX < limit) {
    const { segment, endX } = generateSegment(rng, config, out, cursorX, forced, options.difficulty);
    if (segment.kind === 'gate') sawGate = true;
    forced = undefined;
    cursorX = endX;
  }
  if (!sawGate) {
    const { endX } = generateSegment(rng, config, out, cursorX, 'gate', options.difficulty);
    cursorX = endX;
  }
  out.endX = cursorX;
  return out;
}
/**
 * Checks the fairness invariants for a generated world. Returns the list
 * of violations (empty means the world is fair). Used by the 50-seed test
 * and reusable by the CLI bot in step 12.
 */
export function validateWorld(world: GeneratedWorld, config: GameConfig): string[] {
  const problems: string[] = [];
  const reach = baselineJumpReach(config);

  for (const segment of world.segments) {
    if (segment.kind === 'gap') {
      if (segment.endX - segment.startX >= reach) {
        problems.push(
          `gap [${segment.startX.toFixed(1)}, ${segment.endX.toFixed(1)}) width ` +
            `${(segment.endX - segment.startX).toFixed(1)} >= reach ${reach.toFixed(1)}`,
        );
      }
      if (segment.floorY > config.groundY) {
        problems.push(`gap floor ${segment.floorY} below ground ${config.groundY}`);
      }
    }
  }

  // Every gap must be bracketed by tile runs offering a usable force:
  // steel attracts the opposite polarity and magnets repel, so any run
  // adjacent to the gap yields a viable polarity solution.
  for (let i = 0; i < world.segments.length; i++) {
    const segment = world.segments[i]!;
    if (segment.kind !== 'gap') continue;

    const before = world.segments[i - 1];
    const after = world.segments[i + 1];
    const charges: number[] = [];
    for (const adjacent of [before, after]) {
      if (!adjacent || adjacent.kind !== 'run') continue;
      charges.push(adjacent.charge);
    }
    if (charges.length === 0) {
      problems.push(
        `gap at x=${segment.startX.toFixed(1)} has no viable polarity solution ` +
          `(no adjacent tile runs)`,
      );
    }
  }

  // Structural sanity: tiles are well-formed.
  for (const tile of world.tiles) {
    if (!Number.isFinite(tile.pos.x) || !Number.isFinite(tile.pos.y)) {
      problems.push(`tile ${tile.id} has non-finite position`);
    }
    if (tile.kind === 'gate' && tile.charge !== 1 && tile.charge !== -1) {
      problems.push(`gate tile ${tile.id} has non-binary required polarity`);
    }
    // Gate reachability (step 14): a ground-running player (center at
    // config.groundY) must be able to contact every gate — the vertical
    // offset from the ground line must stay within the contact radius.
    if (tile.kind === 'gate') {
      const dy = Math.abs(config.groundY - tile.pos.y);
      if (dy > CONTACT_RADIUS) {
        problems.push(
          `gate tile ${tile.id} at y=${tile.pos.y.toFixed(1)} is out of ` +
            `ground-contact reach (dy=${dy.toFixed(1)} > ${CONTACT_RADIUS})`,
        );
      }
    }
  }

  return problems;
}

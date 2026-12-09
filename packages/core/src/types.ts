/**
 * Core domain types for MagnetRunner.
 *
 * Everything here is plain data (no classes, no DOM) so the simulation can
 * be serialized, hashed, and replayed deterministically.
 */

/** Discrete actions the host adapter can forward into the simulation. */
export type InputAction = 'flip';

/** Signed polarity. +1 = north, -1 = south. */
export type Polarity = 1 | -1;

/** Tile classes: steel attracts opposite polarity, magnets repel, gates lock. */
export type TileKind = 'steel' | 'magnet' | 'gate';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Player {
  /** World-space position (y grows downward; ground is at config.groundY). */
  pos: Vec2;
  vel: Vec2;
  /** Current polarity; only a fully charged release flips it (step 4). */
  polarity: Polarity;
  /** Charge accumulator 0..1 for the charge-to-flip mechanic. */
  flux: number;
  onGround: boolean;
  alive: boolean;
  /** Remaining health; failing a polarity-locked gate costs health (step 7). */
  health: number;
}

export interface Tile {
  id: number;
  kind: TileKind;
  pos: Vec2;
  size: Vec2;
  /** Signed field strength; sign encodes attract/repel behavior per kind. */
  charge: number;
  /** True once shattered or collected; culled tiles are removed from World. */
  consumed: boolean;
  /**
   * True once a polarity-locked gate has been failed (step 14): the gate
   * stays in the world (failed gates are never consumed) but its damage is
   * applied exactly once, so a single mismatched pass-through costs one
   * health point instead of one per contact tick.
   */
  failed?: boolean;
}

export interface World {
  seed: number;
  /** Number of fixed ticks simulated so far. */
  tick: number;
  /** Horizontal distance travelled (player.x at spawn is 0). */
  distance: number;
  tiles: Tile[];
  nextTileId: number;
}

export type RunStatus = 'running' | 'dead';

export interface RunState {
  status: RunStatus;
  player: Player;
  world: World;
  score: number;
  combo: number;
  /** Best score persisted through the storage adapter (step 10). */
  bestScore: number;
}

/** Tunable simulation constants; every value must be a finite number. */
export interface GameConfig {
  gravity: number;
  runSpeed: number;
  groundY: number;
  /** Horizontal distance ahead of the player where tiles appear. */
  tileSpawnAhead: number;
  /** Cull tiles this far behind the player. */
  tileCullBehind: number;
  /** Seconds of holding the switch to fully charge a polarity flip (~0.25s). */
  chargeTime: number;
  /** Flux units drained per second while the switch is not held. */
  fluxDecayRate: number;
  /**
   * Flux units drained per second while the switch IS held, on top of the
   * charge rate. A positive value makes the flux budget finite: spamming
   * the switch burns flux faster than it can be recharged, so the meter
   * cannot be refilled by rapid taps (step 10).
   */
  fluxDrainRate: number;
  /** Coulomb constant k in F = k·q₁·q₂/d² (world units, mass-like scale). */
  fieldConstant: number;
  /** Forces only apply within this distance from a tile's center. */
  activeRadius: number;
  /** Ground friction: horizontal velocity decay per second while grounded. */
  groundFriction: number;
  /** Fraction of horizontal speed kept when bouncing off a wall. */
  wallBounceRestitution: number;
  /** Minimum horizontal speed the runner maintains (never fully stalls). */
  minRunSpeed: number;
  /** Distance (world units) over which the difficulty ramp saturates. */
  difficultyRampDistance: number;
  /** Gap width multiplier at distance 0 → at ramp saturation. */
  gapWidthScaleMin: number;
  gapWidthScaleMax: number;
  /** Gate branch probability at distance 0 → at ramp saturation. */
  gateChanceMin: number;
  gateChanceMax: number;
  /** Run speed multiplier: max at distance 0 → min at ramp saturation. */
  runSpeedScaleMax: number;
  runSpeedScaleMin: number;
  /** Gap floor drop below the ground line: max at distance 0 → min at saturation. */
  gapFloorDropMax: number;
  gapFloorDropMin: number;
  /**
   * How much of the run-speed slack is spent on widening gaps versus
   * lowering gap floors, as a fraction in [0, 1]. The two effects trade
   * off so the reachable jump arc (and therefore gap fairness) stays
   * constant across the ramp.
   */
  gapWidthTradeoff: number;
}

/** Events emitted by the simulation for the juice layer / adapters. */
export type GameEvent =
  | { type: 'flip'; held: boolean; tick: number }
  | { type: 'polarityFlipped'; polarity: Polarity; tick: number }
  | { type: 'flipRejected'; tick: number }
  | { type: 'tileSpawned'; tileId: number; kind: TileKind; tick: number }
  | { type: 'tileShattered'; tileId: number; score: number; combo: number; tick: number }
  | { type: 'tileCollected'; tileId: number; score: number; combo: number; tick: number }
  | { type: 'gatePassed'; tileId: number; score: number; combo: number; tick: number }
  | { type: 'gateFailed'; tileId: number; damage: number; tick: number }
  | { type: 'died'; tick: number }
  | { type: 'runStarted'; seed: number; tick: number }
  | { type: 'bestScoreUpdated'; score: number; tick: number };

/**
 * The public game handle. `tick` accepts real elapsed seconds but always
 * advances the simulation in fixed steps, so any sequence of tick calls
 * with the same seed produces identical state.
 */
export interface GameHandle {
  readonly name: string;
  readonly version: string;
  readonly fixedDt: number;
  tick(realDtSeconds: number): void;
  input(action: InputAction, held: boolean): void;
  /** Restarts the run with the same seed (or a new one) and resets state. */
  restart(seed?: number): void;
  readonly state: RunState;
  readonly events: GameEvent[];
}
/**
 * @magnetrunner/core entry point.
 *
 * This module must stay DOM-free: no browser globals or audio APIs may be
 * imported here. The web app is only an adapter that reads `state` and
 * forwards input, which is what makes the core wrappable as a plugin.
 */

export {
  GAME_NAME,
  CORE_VERSION,
  FIXED_DT,
  DEFAULT_CONFIG,
  createGame,
} from './sim.js';
export type { CreateGameOptions } from './sim.js';

export { BEST_SCORE_KEY, createMemoryStorage } from './storage.js';
export type { StorageAdapter } from './storage.js';

export { createRng } from './rng.js';
export type { Rng } from './rng.js';

export { createFixedTimestep } from './loop.js';
export type { FixedTimestep } from './loop.js';

export {
  MIN_FIELD_DISTANCE,
  tileCharge,
  tileFieldSign,
  fieldDistance,
  fieldMagnitude,
  tileForce,
  netForce,
  netForceMagnitude,
} from './forcefield.js';

export {
  stepPhysics,
  baselineJumpHeight,
  PLAYER_HALF_HEIGHT,
} from './physics.js';
export type { PhysicsWorld } from './physics.js';

export {
  PLAYER_HALF_WIDTH,
  CONTACT_RADIUS,
  TILE_SCORE,
  COMBO_BONUS_PER_LEVEL,
  COMBO_BONUS_CAP,
  GATE_FAIL_DAMAGE,
  START_HEALTH,
  scoreForCombo,
  playerTouchesTile,
  polarityInteracts,
  resolveTileInteraction,
  resolveTileInteractions,
  applyTileInteraction,
} from './interactions.js';
export type { TileInteraction, ScorableRun } from './interactions.js';

export {
  generateWorld,
  generateSegment,
  validateWorld,
  baselineJumpReach,
  BASELINE_JUMP_VELOCITY,
  TILE_SIZE,
  TILE_BAND_TOP,
  TILE_BAND_BOTTOM,
  GATE_REACH_MIN_OFFSET,
  GATE_REACH_MAX_OFFSET,
  GATE_MIN_SPACING,
  gateBand,
} from './worldgen.js';
export type { GeneratedWorld, Segment, TileRun, Gap, Gate } from './worldgen.js';

export { difficultyAtDistance, effectiveRunSpeed } from './difficulty.js';
export type { DifficultyProfile } from './difficulty.js';

export { dailySeed, dailySeedForDate } from './daily.js';

export {
  createBotPolicy,
  runBot,
  DEFAULT_BOT_LOOK_AHEAD,
  DEFAULT_BOT_GATE_LEAD,
} from './bot.js';
export type { BotPolicy, BotPolicyOptions, BotRunResult } from './bot.js';

export type {
  GameConfig,
  GameEvent,
  GameHandle,
  InputAction,
  Player,
  Polarity,
  RunState,
  RunStatus,
  Tile,
  TileKind,
  Vec2,
  World,
} from './types.js';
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

export { createRng } from './rng.js';
export type { Rng } from './rng.js';

export { createFixedTimestep } from './loop.js';
export type { FixedTimestep } from './loop.js';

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
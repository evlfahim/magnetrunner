/**
 * Deterministic simulation state machine.
 *
 * Step 2 scope: seeded RNG, fixed-timestep loop, player kinematics
 * (constant run speed + gravity + ground clamp), and a minimal tile
 * spawner/culler so the world actually changes over 600 ticks. Forces,
 * charge-to-flip, scoring, and lifecycle land in later steps.
 */

import { createFixedTimestep } from './loop.js';
import { createRng } from './rng.js';
import type {
  FixedTimestep,
} from './loop.js';
import type { Rng } from './rng.js';
import type {
  GameConfig,
  GameEvent,
  GameHandle,
  InputAction,
  Player,
  RunState,
  Tile,
  TileKind,
  World,
} from './types.js';

export const GAME_NAME = 'MagnetRunner';
export const CORE_VERSION = '0.1.0';

/** A fixed-timestep tick length in seconds (60 Hz simulation). */
export const FIXED_DT = 1 / 60;

export const DEFAULT_CONFIG: GameConfig = {
  gravity: 1800,
  runSpeed: 260,
  groundY: 400,
  tileSpawnInterval: 45,
  tileSpawnAhead: 900,
  tileCullBehind: 300,
};

export interface CreateGameOptions {
  seed?: number;
  config?: Partial<GameConfig>;
}

function createPlayer(groundY: number): Player {
  return {
    pos: { x: 0, y: groundY },
    vel: { x: 0, y: 0 },
    polarity: 1,
    flux: 0,
    onGround: true,
    alive: true,
  };
}

function createWorld(seed: number): World {
  return {
    seed,
    tick: 0,
    distance: 0,
    tiles: [],
    nextTileId: 1,
  };
}

function spawnTile(world: World, rng: Rng, playerX: number, ahead: number): Tile {
  const roll = rng.next();
  const kind: TileKind = roll < 0.55 ? 'steel' : roll < 0.9 ? 'magnet' : 'gate';
  const charge = kind === 'gate' ? 0 : kind === 'steel' ? 1 : -1;
  const tile: Tile = {
    id: world.nextTileId++,
    kind,
    pos: {
      x: playerX + ahead + rng.range(0, 200),
      y: 120 + rng.range(0, 220),
    },
    size: { x: 40, y: 40 },
    charge,
    consumed: false,
  };
  world.tiles.push(tile);
  return tile;
}

/**
 * Creates the game state machine. The returned handle is DOM-free:
 * adapters only read `state`, forward `input`, and drain `events`.
 */
export function createGame(options: CreateGameOptions = {}): GameHandle {
  const seed = (options.seed ?? 1) >>> 0;
  const config: GameConfig = { ...DEFAULT_CONFIG, ...options.config };
  const rng = createRng(seed);

  const state: RunState = {
    status: 'running',
    player: createPlayer(config.groundY),
    world: createWorld(seed),
    score: 0,
    combo: 0,
  };
  const events: GameEvent[] = [];

  const loop: FixedTimestep = createFixedTimestep(FIXED_DT, () => {
    const { player, world } = state;

    // Horizontal: constant run speed (momentum chaining arrives in step 6).
    player.pos.x += config.runSpeed * FIXED_DT;
    world.distance = player.pos.x;

    // Vertical: gravity + ground clamp.
    if (!player.onGround) {
      player.vel.y += config.gravity * FIXED_DT;
      player.pos.y += player.vel.y * FIXED_DT;
      if (player.pos.y >= config.groundY) {
        player.pos.y = config.groundY;
        player.vel.y = 0;
        player.onGround = true;
      }
    }

    // Tile spawning and culling.
    world.tick += 1;
    if (world.tick % config.tileSpawnInterval === 0) {
      const tile = spawnTile(world, rng, player.pos.x, config.tileSpawnAhead);
      events.push({ type: 'tileSpawned', tileId: tile.id, kind: tile.kind, tick: world.tick });
    }
    const cullX = player.pos.x - config.tileCullBehind;
    if (world.tiles.length > 0) {
      world.tiles = world.tiles.filter(
        (t) => !t.consumed && t.pos.x + t.size.x > cullX,
      );
    }
  });

  return {
    name: GAME_NAME,
    version: CORE_VERSION,
    fixedDt: FIXED_DT,

    tick(realDtSeconds: number): void {
      loop.advance(realDtSeconds);
    },

    input(action: InputAction, held: boolean): void {
      if (action === 'flip') {
        // Step 4 replaces this with charge-to-flip; for now record the event.
        events.push({ type: 'flip', held, tick: state.world.tick });
      }
    },

    get state(): RunState {
      return state;
    },

    get events(): GameEvent[] {
      return events;
    },
  };
}
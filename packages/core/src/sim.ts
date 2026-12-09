/**
 * Deterministic simulation state machine.
 *
 * Step 3 scope: seeded world generation (tile runs, polarity distribution,
 * gaps, polarity-locked gates) streamed ahead of the player through the
 * worldgen module. Forces, charge-to-flip, scoring, and lifecycle land in
 * later steps.
 */

import { createFixedTimestep } from './loop.js';
import { difficultyAtDistance } from './difficulty.js';
import {
  applyTileInteraction,
  resolveTileInteractions,
  START_HEALTH,
} from './interactions.js';
import { stepPhysics } from './physics.js';
import { createRng } from './rng.js';
import { BEST_SCORE_KEY } from './storage.js';
import type { StorageAdapter } from './storage.js';
import { generateWorld } from './worldgen.js';
import type { FixedTimestep } from './loop.js';
import type { Rng } from './rng.js';
import type {
  GameConfig,
  GameEvent,
  GameHandle,
  InputAction,
  Player,
  RunState,
  Tile,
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
  /** Generate world content this far ahead of the player. */
  tileSpawnAhead: 900,
  /** Cull tiles this far behind the player. */
  tileCullBehind: 300,
  /** ~250ms of holding fills the flux meter to 1. */
  chargeTime: 0.25,
  /**
   * Flux units drained per second while the switch is not held. The drain
   * is deliberately slower than the charge rate so a deliberate hold can
   * always out-charge it; the budget pressure comes from `fluxDrainRate`
   * while held (step 10).
   */
  fluxDecayRate: 0.35,
  /**
   * Flux drains while the switch is held too (step 10 flux budget): the
   * net charge rate is (1/chargeTime - fluxDrainRate) per second, so the
   * meter can never be refilled by spamming the switch — each tap burns
   * budget that only a deliberate, fully-charged release repays.
   */
  fluxDrainRate: 0.5,
  /** Coulomb constant: F = k·q₁·q₂/d², clamped by activeRadius (step 5). */
  fieldConstant: 15_000_000,
  /** Tile fields only reach this far from the tile center. */
  activeRadius: 240,
  /** Ground friction: horizontal velocity decays toward runSpeed at this rate. */
  groundFriction: 6,
  /** Horizontal speed kept when bouncing off a wall. */
  wallBounceRestitution: 0.6,
  /** The runner never fully stalls: horizontal speed floors here. */
  minRunSpeed: 60,
  /** Difficulty ramp (step 13): saturates after ~12000 world units. */
  difficultyRampDistance: 12_000,
  /** Gaps widen from 1.0× to 1.15× of the baseline width range. */
  gapWidthScaleMin: 1,
  gapWidthScaleMax: 1.15,
  /** Gate frequency rises from 20% to 30% of segment rolls. */
  gateChanceMin: 0.2,
  gateChanceMax: 0.3,
  /** Run speed slack shrinks from 1.0× to 0.92× as distance grows. */
  runSpeedScaleMax: 1,
  runSpeedScaleMin: 0.92,
  /** Gap floors drop up to 60px below ground early, tightening to 20px. */
  gapFloorDropMax: 60,
  gapFloorDropMin: 20,
  /**
   * Gap widening consumes 80% of the run-speed slack (the remaining 20%
   * goes to lowering gap floors), so the reachable jump arc — and gap
   * fairness — stays constant across the whole ramp.
   */
  gapWidthTradeoff: 0.8,
};

export interface CreateGameOptions {
  seed?: number;
  config?: Partial<GameConfig>;
  /**
   * Persistence adapter for the best score (step 10). When omitted, the
   * run keeps its best score in memory only (no persistence).
   */
  storage?: StorageAdapter;
}

function createPlayer(groundY: number, runSpeed: number): Player {
  return {
    pos: { x: 0, y: groundY },
    vel: { x: runSpeed, y: 0 },
    polarity: 1,
    flux: 0,
    onGround: true,
    alive: true,
    health: START_HEALTH,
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

/**
 * Creates the game state machine. The returned handle is DOM-free:
 * adapters only read `state`, forward `input`, and drain `events`.
 */
export function createGame(options: CreateGameOptions = {}): GameHandle {
  const seed = (options.seed ?? 1) >>> 0;
  const config: GameConfig = { ...DEFAULT_CONFIG, ...options.config };
  const storage = options.storage;
  let rng = createRng(seed);

  /** Reads the persisted best score through the storage adapter. */
  function readBestScore(): number {
    if (!storage) return 0;
    const raw = storage.get(BEST_SCORE_KEY);
    if (raw === null) return 0;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  }

  const state: RunState = {
    status: 'running',
    player: createPlayer(config.groundY, config.runSpeed),
    world: createWorld(seed),
    score: 0,
    combo: 0,
    bestScore: readBestScore(),
  };
  const events: GameEvent[] = [];

  // Horizontal position where the world has been generated up to.
  let generatedUpTo = 0;
  // Whether the flip switch is currently held down (charge-to-flip input).
  let switchHeld = false;

  /** Persists a new best score when the run beats the stored one. */
  function maybePersistBestScore(): void {
    if (state.score > state.bestScore) {
      state.bestScore = state.score;
      if (storage) {
        storage.set(BEST_SCORE_KEY, String(state.bestScore));
      }
      events.push({ type: 'bestScoreUpdated', score: state.bestScore, tick: state.world.tick });
    }
  }

  const loop: FixedTimestep = createFixedTimestep(FIXED_DT, () => {
    const { player, world } = state;

    // Charge-to-flip with the step 10 flux budget: holding the switch
    // accumulates flux at (1/chargeTime - fluxDrainRate) per second, so
    // spamming the switch burns budget instead of refilling the meter.
    // Releasing drains at fluxDecayRate per second.
    if (switchHeld) {
      const netRate = 1 / config.chargeTime - config.fluxDrainRate;
      player.flux = Math.min(1, Math.max(0, player.flux + netRate * FIXED_DT));
      // Snap to exactly 1 once the nominal charge time has elapsed so the
      // release check is not subject to floating-point accumulation error.
      if (player.flux >= 1 - 1e-9) {
        player.flux = 1;
      }
    } else if (config.fluxDecayRate > 0) {
      player.flux = Math.max(0, player.flux - config.fluxDecayRate * FIXED_DT);
    }

    // Physics integration (step 6): tile forces, ground friction, gravity,
    // wall bounce, and ground clamp all live in the pure stepPhysics module.
    const force = stepPhysics(
      { player, tiles: state.world.tiles, config },
      FIXED_DT,
    );
    void force; // reserved for the step 10 juice layer (force-scaled shake)
    world.distance = player.pos.x;

    world.tick += 1;

    // Tile interactions (step 7): shatter/collect/gate pass-fail. Score and
    // combo only change when force was actually applied and the tile was
    // consumed — resolveTileInteractions enforces that coupling structurally.
    // Resolved BEFORE the tick counter advances so emitted events carry the
    // tick that produced them.
    const interactions = resolveTileInteractions(
      player,
      state.world.tiles,
      state.combo,
      config,
    );
    for (const outcome of interactions.outcomes) {
      if (outcome.kind === 'none') continue;
      const tile = state.world.tiles.find((t) => t.id === outcome.tileId);
      if (tile) {
        applyTileInteraction(state, tile, outcome);
      } else if (outcome.kind === 'gateFail') {
        // Tile already culled: still apply the combo reset and damage.
        applyTileInteraction(state, { id: outcome.tileId, kind: 'gate', pos: { x: 0, y: 0 }, size: { x: 0, y: 0 }, charge: 0, consumed: true }, outcome);
      }
      switch (outcome.kind) {
        case 'shatter':
          state.score += outcome.score;
          state.combo = outcome.combo;
          events.push({ type: 'tileShattered', tileId: outcome.tileId, score: outcome.score, combo: outcome.combo, tick: world.tick });
          break;
        case 'collect':
          state.score += outcome.score;
          state.combo = outcome.combo;
          events.push({ type: 'tileCollected', tileId: outcome.tileId, score: outcome.score, combo: outcome.combo, tick: world.tick });
          break;
        case 'gatePass':
          state.score += outcome.score;
          state.combo = outcome.combo;
          events.push({ type: 'gatePassed', tileId: outcome.tileId, score: outcome.score, combo: outcome.combo, tick: world.tick });
          break;
        case 'gateFail':
          // Failed gates are not consumed: the player bounces through with
          // damage and the combo resets (applied via applyTileInteraction).
          events.push({ type: 'gateFailed', tileId: outcome.tileId, damage: outcome.damage, tick: world.tick });
          break;
      }
    }
    if (interactions.damage > 0 && player.health <= 0) {
      player.health = 0;
      player.alive = false;
      state.status = 'dead';
      events.push({ type: 'died', tick: world.tick });
      // Death persists the best score through the storage adapter.
      maybePersistBestScore();
    }

    // Stream world generation ahead of the player. The difficulty ramp
    // (step 13) is a pure function of the generation frontier's distance,
    // so the same seed always yields the same world. The frontier advances
    // to wherever generation actually stopped (generateWorld may overshoot
    // the requested span to emit a forced gate or a gate spacing tail),
    // so no segment is ever generated twice.
    const targetX = player.pos.x + config.tileSpawnAhead;
    if (targetX > generatedUpTo) {
      const generated = generateWorld(rng, config, {
        startX: generatedUpTo,
        span: targetX - generatedUpTo,
        nextTileId: world.nextTileId,
        difficulty: difficultyAtDistance(generatedUpTo, config),
      });
      generatedUpTo = Math.max(targetX, generated.endX);
      world.nextTileId = generated.nextTileId;
      for (const tile of generated.tiles) {
        world.tiles.push(tile);
        events.push({ type: 'tileSpawned', tileId: tile.id, kind: tile.kind, tick: world.tick });
      }
    }

    // Cull consumed/off-screen tiles behind the player.
    const cullX = player.pos.x - config.tileCullBehind;
    if (world.tiles.length > 0) {
      world.tiles = world.tiles.filter(
        (t) => !t.consumed && t.pos.x + t.size.x > cullX,
      );
    }
  });

  function resetRun(nextSeed: number): void {
    rng = createRng(nextSeed);
    generatedUpTo = 0;
    switchHeld = false;
    state.status = 'running';
    state.player = createPlayer(config.groundY, config.runSpeed);
    state.world = createWorld(nextSeed);
    state.score = 0;
    state.combo = 0;
    state.bestScore = readBestScore();
    events.length = 0;
    events.push({ type: 'runStarted', seed: nextSeed, tick: 0 });
  }

  return {
    name: GAME_NAME,
    version: CORE_VERSION,
    fixedDt: FIXED_DT,

    tick(realDtSeconds: number): void {
      loop.advance(realDtSeconds);
    },

    input(action: InputAction, held: boolean): void {
      if (action !== 'flip') return;
      const player = state.player;
      events.push({ type: 'flip', held, tick: state.world.tick });

      if (held) {
        switchHeld = true;
        return;
      }

      // Release: only a fully charged meter flips polarity. A single
      // 1-frame tap (flux < 1) is rejected and the meter resets.
      switchHeld = false;
      if (player.flux >= 1) {
        player.polarity = player.polarity === 1 ? -1 : 1;
        player.flux = 0;
        events.push({ type: 'polarityFlipped', polarity: player.polarity, tick: state.world.tick });
      } else if (player.flux > 0) {
        player.flux = 0;
        events.push({ type: 'flipRejected', tick: state.world.tick });
      }
    },

    restart(nextSeed?: number): void {
      resetRun(nextSeed === undefined ? state.world.seed : nextSeed >>> 0);
    },

    get state(): RunState {
      return state;
    },

    get events(): GameEvent[] {
      return events;
    },
  };
}

export type { GeneratedWorld, Segment, TileRun, Gap, Gate } from './worldgen.js';
export {
  generateWorld,
  generateSegment,
  baselineJumpReach,
  BASELINE_JUMP_VELOCITY,
  TILE_SIZE,
  TILE_BAND_TOP,
  TILE_BAND_BOTTOM,
} from './worldgen.js';
/**
 * Headless CLI bot (step 14).
 *
 * A simple, deterministic "pull policy" autoplayer used as a level-fairness
 * regression harness: if the bot cannot clear a baseline score on a seed,
 * the level is unfair (or the bot policy is broken) and the test fails.
 *
 * The policy is deliberately simple and reads only the public game state:
 *
 *  1. **Gate matching.** When a polarity-locked gate is within the look-ahead
 *     window, the bot charges a flip (if needed) so the player holds the
 *     gate's required polarity on contact.
 *  2. **Pull policy.** Otherwise, when a steel tile is within the look-ahead
 *     window, the bot holds the polarity that *attracts* it (opposite the
 *     tile's charge) so the field slings the player through the tile band —
 *     shattering tiles for score and keeping the run airborne.
 *  3. **Charge discipline.** The bot only releases the switch at a full
 *     charge (the sim rejects partial releases), so it never wastes flux on
 *     rejected flips.
 *
 * The bot is pure logic over the public `GameHandle` surface: it reads
 * `state` and calls `input()`, exactly like the web adapter, so it doubles
 * as a reference host implementation.
 */

import type { GameHandle, Polarity, Tile } from './types.js';

export interface BotPolicyOptions {
  /** Horizontal distance ahead of the player the bot reacts to tiles. */
  lookAhead?: number;
  /**
   * Minimum horizontal distance to a gate at which the bot starts charging
   * a flip. Must exceed the time to fully charge times the run speed.
   */
  gateChargeLead?: number;
}

export interface BotPolicy {
  /**
   * Advances the bot by one fixed tick: reads the game state, decides
   * whether the flip switch should be held, and forwards input. Callers
   * tick the game afterwards.
   */
  decide(game: GameHandle): void;
}

/** Default look-ahead window (world units) for the pull policy. */
export const DEFAULT_BOT_LOOK_AHEAD = 260;

/** Default gate charge lead (world units): ~0.25s charge at run speed 260. */
export const DEFAULT_BOT_GATE_LEAD = 120;

/**
 * Creates the pull-policy bot for a game handle. The returned policy is
 * deterministic: identical game states always produce identical decisions.
 */
export function createBotPolicy(
  game: GameHandle,
  options: BotPolicyOptions = {},
): BotPolicy {
  const lookAhead = options.lookAhead ?? DEFAULT_BOT_LOOK_AHEAD;
  const gateChargeLead = options.gateChargeLead ?? DEFAULT_BOT_GATE_LEAD;
  // Whether the bot currently holds the switch down.
  let held = false;

  function setHeld(next: GameHandle, want: boolean): void {
    if (want === held) return;
    held = want;
    next.input('flip', held);
  }

  return {
    decide(next: GameHandle): void {
      const { player, world } = next.state;
      if (!player.alive) return;

      // --- Gate matching: the highest-priority decision. ---
      // Find the nearest live gate ahead of the player inside the window.
      let gate: Tile | undefined;
      for (const tile of world.tiles) {
        if (tile.kind !== 'gate' || tile.consumed) continue;
        const dx = tile.pos.x - player.pos.x;
        if (dx < 0 || dx > lookAhead) continue;
        if (!gate || tile.pos.x < gate.pos.x) gate = tile;
      }

      if (gate) {
        const required = gate.charge as Polarity;
        const dx = gate.pos.x - player.pos.x;
        if (player.polarity === required) {
          // Already matched: release so the meter can idle.
          setHeld(next, false);
          return;
        }
        // Mismatched: charge as soon as the gate is inside the look-ahead
        // window. A full charge takes ~15 ticks (~65 world units at run
        // speed), and the contact window is tight, so the bot must start
        // charging at the very edge of its perception — waiting until the
        // gate is "close" is too late.
        if (dx <= lookAhead && player.flux < 1) {
          setHeld(next, true);
        } else {
          setHeld(next, false);
        }
        return;
      }

      // --- Pull policy: hold the polarity that attracts the nearest steel. ---
      let steel: Tile | undefined;
      for (const tile of world.tiles) {
        if (tile.kind !== 'steel' || tile.consumed) continue;
        const dx = tile.pos.x - player.pos.x;
        if (dx < 0 || dx > lookAhead) continue;
        if (!steel || tile.pos.x < steel.pos.x) steel = tile;
      }

      if (steel) {
        // Steel attracts the OPPOSITE polarity: hold that polarity so the
        // field pulls the player into the tile (shatter + score).
        const wanted: Polarity = steel.charge === 1 ? -1 : 1;
        if (player.polarity === wanted) {
          // Already holding the wanted polarity: keep the switch released
          // so the meter idles at zero (no wasted flux).
          setHeld(next, false);
          return;
        }
        // Mismatched: charge toward the wanted polarity, then release at
        // full charge to flip.
        if (player.flux >= 1) {
          setHeld(next, false); // release → flip
        } else {
          setHeld(next, true); // charge
        }
        return;
      }

      // Nothing in the window: idle with the switch released.
      setHeld(next, false);
    },
  };
}

export interface BotRunResult {
  /** Seed the run was played on. */
  seed: number;
  /** Final score of the run. */
  score: number;
  /** Best combo reached during the run. */
  bestCombo: number;
  /** Ticks simulated. */
  ticks: number;
  /** Whether the player survived to the tick budget. */
  survived: boolean;
  /** Distance travelled (world units). */
  distance: number;
}

/**
 * Plays a seeded run with the pull-policy bot until the tick budget runs
 * out or the player dies. Deterministic: the same seed and budget always
 * produce the same result.
 */
export function runBot(game: GameHandle, maxTicks: number): BotRunResult {
  const policy = createBotPolicy(game);
  let bestCombo = 0;
  let ticks = 0;
  for (; ticks < maxTicks; ticks++) {
    if (game.state.status === 'dead') break;
    policy.decide(game);
    game.tick(game.fixedDt);
    bestCombo = Math.max(bestCombo, game.state.combo);
  }
  const state = game.state;
  return {
    seed: state.world.seed,
    score: state.score,
    bestCombo,
    ticks,
    survived: state.status !== 'dead',
    distance: state.world.distance,
  };
}
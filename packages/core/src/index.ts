/**
 * @magnetrunner/core entry point.
 *
 * This module must stay DOM-free: no browser globals or audio APIs may be
 * imported here. The web app is only an adapter that reads `state` and
 * forwards input, which is what makes the core wrappable as a plugin.
 */

export const GAME_NAME = 'MagnetRunner';
export const CORE_VERSION = '0.1.0';

/** A fixed-timestep tick length in seconds (60 Hz simulation). */
export const FIXED_DT = 1 / 60;

/**
 * Minimal game handle. Later steps flesh this out into the full
 * `createGame({ seed, config, storage })` state machine; step 1 only
 * establishes the entry point so the smoke test and build wiring are real.
 */
export interface GameHandle {
  readonly name: string;
  readonly version: string;
  readonly fixedDt: number;
}

/** Returns a trivially valid handle so imports resolve end-to-end. */
export function createGame(): GameHandle {
  return {
    name: GAME_NAME,
    version: CORE_VERSION,
    fixedDt: FIXED_DT,
  };
}
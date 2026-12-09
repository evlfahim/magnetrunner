import { describe, expect, it } from 'vitest';
import { FIXED_DT, DEFAULT_CONFIG, createGame } from '../src/index.js';
import type { GameEvent, GameHandle } from '../src/index.js';

/** Number of fixed ticks needed to fully charge the meter. */
const FULL_CHARGE_TICKS = Math.ceil(DEFAULT_CONFIG.chargeTime / FIXED_DT); // 15

function flipEvents(game: GameHandle): GameEvent[] {
  return game.events.filter(
    (e) => e.type === 'polarityFlipped' || e.type === 'flipRejected',
  );
}

describe('charge-to-flip polarity', () => {
  /**
   * Ticks needed to fully charge under the step 10 flux budget: the net
   * charge rate while held is (1/chargeTime - fluxDrainRate) per second.
   */
  const NET_CHARGE_RATE =
    1 / DEFAULT_CONFIG.chargeTime - DEFAULT_CONFIG.fluxDrainRate;
  const FULL_CHARGE_TICKS_BUDGET = Math.ceil(1 / (NET_CHARGE_RATE * FIXED_DT));

  it('a single 1-frame tap never flips polarity across 5 seeds', () => {
    for (const seed of [1, 42, 1337, 90210, 7]) {
      const game = createGame({ seed });

      // Tap with zero ticks between press and release: flux stays 0.
      game.input('flip', true);
      game.input('flip', false);
      expect(game.state.player.polarity).toBe(1);

      // Tap with exactly one tick of hold: flux ~1/15, still uncharged.
      game.tick(FIXED_DT);
      game.input('flip', true);
      game.tick(FIXED_DT);
      game.input('flip', false);
      expect(game.state.player.polarity).toBe(1);
      expect(game.state.player.flux).toBe(0);

      // No successful flip was ever emitted for this seed.
      const flips = flipEvents(game).filter((e) => e.type === 'polarityFlipped');
      expect(flips).toHaveLength(0);
    }
  });

  it('holding for the full charge time flips polarity exactly once on release', () => {
    const game = createGame({ seed: 99 });
    game.input('flip', true);
    for (let i = 0; i < FULL_CHARGE_TICKS_BUDGET; i++) {
      game.tick(FIXED_DT);
    }
    expect(game.state.player.flux).toBe(1);
    expect(game.state.player.polarity).toBe(1); // still +1 while held

    game.input('flip', false);
    expect(game.state.player.polarity).toBe(-1);
    expect(game.state.player.flux).toBe(0);

    const flips = flipEvents(game).filter((e) => e.type === 'polarityFlipped');
    expect(flips).toHaveLength(1);
  });

  it('a partial charge is rejected and resets the meter', () => {
    const game = createGame({ seed: 5 });
    game.input('flip', true);
    for (let i = 0; i < FULL_CHARGE_TICKS_BUDGET - 1; i++) {
      game.tick(FIXED_DT);
    }
    expect(game.state.player.flux).toBeLessThan(1);

    game.input('flip', false);
    expect(game.state.player.polarity).toBe(1);
    expect(game.state.player.flux).toBe(0);
    expect(flipEvents(game).some((e) => e.type === 'flipRejected')).toBe(true);
  });

  it('flux accumulates monotonically while held and caps at 1', () => {
    const game = createGame({ seed: 3 });
    game.input('flip', true);
    let prev = 0;
    for (let i = 0; i < FULL_CHARGE_TICKS_BUDGET * 3; i++) {
      game.tick(FIXED_DT);
      const flux = game.state.player.flux;
      expect(flux).toBeGreaterThanOrEqual(prev);
      expect(flux).toBeLessThanOrEqual(1);
      prev = flux;
    }
    expect(prev).toBe(1);
  });

  it('charged releases chain: repeated full charges keep flipping', () => {
    const game = createGame({ seed: 11 });
    for (let flip = 0; flip < 3; flip++) {
      game.input('flip', true);
      for (let i = 0; i < FULL_CHARGE_TICKS_BUDGET; i++) {
        game.tick(FIXED_DT);
      }
      game.input('flip', false);
    }
    // Three flips from +1: +1 -> -1 -> +1 -> -1.
    expect(game.state.player.polarity).toBe(-1);
    expect(
      flipEvents(game).filter((e) => e.type === 'polarityFlipped'),
    ).toHaveLength(3);
  });

  it('charge state is deterministic across identical input sequences', () => {
    function run(seed: number) {
      const game = createGame({ seed });
      game.input('flip', true);
      for (let i = 0; i < 20; i++) game.tick(FIXED_DT);
      game.input('flip', false);
      for (let i = 0; i < 20; i++) game.tick(FIXED_DT);
      return JSON.stringify(game.state);
    }
    expect(run(2024)).toBe(run(2024));
  });
});
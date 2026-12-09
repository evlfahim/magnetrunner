/**
 * Step 8: unit-level tests for each tile interaction type in isolation.
 *
 * Each test calls `resolveTileInteraction` directly with a controlled
 * player/tile state and asserts the returned result object, then applies the
 * outcome via `applyTileInteraction` to verify the exact state effect:
 *
 *  1. shatter a steel tile with matching (opposite-sign) polarity → score
 *     increases by the combo-multiplied amount;
 *  2. collect a magnet tile → score increases;
 *  3. fail a polarity-locked gate → combo resets to 0 and health decreases;
 *  4. pass a polarity-locked gate with the correct polarity → no damage.
 */

import { describe, expect, it } from 'vitest';
import {
  COMBO_BONUS_PER_LEVEL,
  GATE_FAIL_DAMAGE,
  START_HEALTH,
  TILE_SCORE,
  applyTileInteraction,
  resolveTileInteraction,
  scoreForCombo,
} from '../src/index.js';
import type { Player, Tile } from '../src/index.js';

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    pos: { x: 0, y: 400 },
    vel: { x: 260, y: 0 },
    polarity: 1,
    flux: 0,
    onGround: true,
    alive: true,
    health: START_HEALTH,
    ...overrides,
  };
}

function makeTile(overrides: Partial<Tile> & { kind: Tile['kind'] }): Tile {
  return {
    id: 1,
    pos: { x: 100, y: 200 },
    size: { x: 40, y: 40 },
    charge: 1,
    consumed: false,
    ...overrides,
  };
}

describe('unit: shatter a steel tile with matching polarity', () => {
  it('returns a shatter outcome scoring the combo-multiplied amount', () => {
    // Steel shatters under the opposite polarity (the polarity that feels an
    // attractive pull toward the tile).
    const steel = makeTile({ kind: 'steel', charge: 1 });
    const player = makePlayer({ polarity: -1 });

    const comboBefore = 4;
    const outcome = resolveTileInteraction(player, steel, comboBefore);

    expect(outcome.kind).toBe('shatter');
    if (outcome.kind !== 'shatter') return;
    expect(outcome.tileId).toBe(steel.id);
    // Combo-multiplied amount: base + bonus for the new combo level.
    expect(outcome.score).toBe(scoreForCombo(comboBefore + 1));
    expect(outcome.score).toBe(TILE_SCORE + comboBefore * COMBO_BONUS_PER_LEVEL);
    expect(outcome.combo).toBe(comboBefore + 1);
  });

  it('applies the score delta and consumes the tile', () => {
    const steel = makeTile({ kind: 'steel', charge: 1 });
    const player = makePlayer({ polarity: -1 });
    const run = { score: 100, combo: 4, player };

    const outcome = resolveTileInteraction(player, steel, run.combo);
    applyTileInteraction(run, steel, outcome);

    expect(run.score).toBe(100 + TILE_SCORE + 4 * COMBO_BONUS_PER_LEVEL);
    expect(run.combo).toBe(5);
    expect(steel.consumed).toBe(true);
    expect(player.health).toBe(START_HEALTH); // shattering never damages
  });

  it('does not shatter under a non-interacting polarity', () => {
    const steel = makeTile({ kind: 'steel', charge: 1 });
    const outcome = resolveTileInteraction(makePlayer({ polarity: 1 }), steel, 0);
    expect(outcome.kind).toBe('none');
  });
});

describe('unit: collect a magnet tile', () => {
  it('returns a collect outcome and increases the score', () => {
    // Magnets are collected under the polarity matching their charge sign.
    const magnet = makeTile({ kind: 'magnet', charge: -1 });
    const player = makePlayer({ polarity: -1 });

    const comboBefore = 0;
    const outcome = resolveTileInteraction(player, magnet, comboBefore);

    expect(outcome.kind).toBe('collect');
    if (outcome.kind !== 'collect') return;
    expect(outcome.tileId).toBe(magnet.id);
    expect(outcome.score).toBe(TILE_SCORE); // first tile in the combo
    expect(outcome.combo).toBe(1);

    const run = { score: 0, combo: comboBefore, player };
    applyTileInteraction(run, magnet, outcome);
    expect(run.score).toBeGreaterThan(0);
    expect(run.score).toBe(TILE_SCORE);
    expect(run.combo).toBe(1);
    expect(magnet.consumed).toBe(true);
  });

  it('does not collect under a mismatched polarity', () => {
    const magnet = makeTile({ kind: 'magnet', charge: -1 });
    expect(resolveTileInteraction(makePlayer({ polarity: 1 }), magnet, 0).kind).toBe('none');
  });
});

describe('unit: fail a polarity-locked gate', () => {
  it('resets the combo to 0 and decreases health by the gate damage', () => {
    const gate = makeTile({ kind: 'gate', charge: -1 });
    const player = makePlayer({ polarity: 1, health: START_HEALTH });

    const outcome = resolveTileInteraction(player, gate, 7);

    expect(outcome.kind).toBe('gateFail');
    if (outcome.kind !== 'gateFail') return;
    expect(outcome.tileId).toBe(gate.id);
    expect(outcome.damage).toBe(GATE_FAIL_DAMAGE);

    const run = { score: 250, combo: 7, player };
    applyTileInteraction(run, gate, outcome);

    expect(run.combo).toBe(0); // combo reset
    expect(player.health).toBe(START_HEALTH - GATE_FAIL_DAMAGE); // health lost
    expect(run.score).toBe(250); // failing never scores
    expect(gate.consumed).toBe(false); // failed gates are not consumed
  });

  it('never drops health below zero', () => {
    const gate = makeTile({ kind: 'gate', charge: 1 });
    const player = makePlayer({ polarity: -1, health: 1 });
    const run = { score: 0, combo: 2, player };

    const outcome = resolveTileInteraction(player, gate, run.combo);
    applyTileInteraction(run, gate, outcome);

    expect(player.health).toBe(0);
    expect(run.combo).toBe(0);
  });
});

describe('unit: pass a polarity-locked gate with the correct polarity', () => {
  it('scores and consumes the gate without any damage', () => {
    const gate = makeTile({ kind: 'gate', charge: -1 });
    const player = makePlayer({ polarity: -1, health: START_HEALTH });

    const comboBefore = 2;
    const outcome = resolveTileInteraction(player, gate, comboBefore);

    expect(outcome.kind).toBe('gatePass');
    if (outcome.kind !== 'gatePass') return;
    expect(outcome.tileId).toBe(gate.id);
    expect(outcome.score).toBe(scoreForCombo(comboBefore + 1));
    expect(outcome.combo).toBe(comboBefore + 1);

    const run = { score: 0, combo: comboBefore, player };
    applyTileInteraction(run, gate, outcome);

    expect(player.health).toBe(START_HEALTH); // no damage on a clean pass
    expect(player.alive).toBe(true);
    expect(run.score).toBe(scoreForCombo(comboBefore + 1));
    expect(run.combo).toBe(comboBefore + 1);
    expect(gate.consumed).toBe(true);
  });
});
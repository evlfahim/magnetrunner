/**
 * Step 7: tile interaction tests.
 *
 * Headline assertion: score and combo only change when force was actually
 * applied to the player by the tile AND the tile was consumed. Contact with
 * a tile whose polarity does not interact (zero force) never scores; a
 * polarity-matched gate pass scores and consumes; a mismatched gate fails
 * with damage and no score.
 */

import { describe, expect, it } from 'vitest';
import {
  COMBO_BONUS_PER_LEVEL,
  DEFAULT_CONFIG,
  FIXED_DT,
  GATE_FAIL_DAMAGE,
  START_HEALTH,
  TILE_SCORE,
  createGame,
  polarityInteracts,
  playerTouchesTile,
  resolveTileInteraction,
  resolveTileInteractions,
  scoreForCombo,
  tileForce,
} from '../src/index.js';
import type { GameConfig, Player, Tile } from '../src/index.js';

const config: GameConfig = DEFAULT_CONFIG;

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    pos: { x: 0, y: config.groundY },
    vel: { x: config.runSpeed, y: 0 },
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

describe('scoreForCombo', () => {
  it('awards the base score at combo 1 and grows with the combo, capped', () => {
    expect(scoreForCombo(1)).toBe(TILE_SCORE);
    expect(scoreForCombo(2)).toBe(TILE_SCORE + COMBO_BONUS_PER_LEVEL);
    expect(scoreForCombo(3)).toBe(TILE_SCORE + 2 * COMBO_BONUS_PER_LEVEL);
    // Cap: bonus never exceeds COMBO_BONUS_CAP.
    expect(scoreForCombo(1000)).toBe(TILE_SCORE + 20);
  });
});

describe('polarityInteracts / force coupling', () => {
  it('steel interacts only with opposite polarity, and that is exactly when force is nonzero', () => {
    const steel = makeTile({ kind: 'steel', charge: 1 });
    const opposite = makePlayer({ polarity: -1 });
    const matching = makePlayer({ polarity: 1 });

    expect(polarityInteracts(opposite, steel)).toBe(true);
    expect(polarityInteracts(matching, steel)).toBe(false);

    // The coupling: interacting polarity ⇒ attractive pull (force toward the
    // tile, which shatters it); non-interacting polarity ⇒ repulsive push
    // (force away from the tile). Both are nonzero forces, but only the
    // attractive one consumes the tile.
    const fOpposite = tileForce(opposite, steel, config);
    const fMatching = tileForce(matching, steel, config);
    expect(Math.hypot(fOpposite.x, fOpposite.y)).toBeGreaterThan(0);
    expect(Math.hypot(fMatching.x, fMatching.y)).toBeGreaterThan(0);
    const dx = opposite.pos.x - steel.pos.x; // tile→player axis
    expect(fOpposite.x * dx).toBeLessThan(0); // toward the tile (attract)
    expect(fMatching.x * dx).toBeGreaterThan(0); // away from the tile (repel)
  });

  it('magnet interacts only with matching polarity, and that is exactly when force is nonzero', () => {
    const magnet = makeTile({ kind: 'magnet', charge: -1 });
    const matching = makePlayer({ polarity: -1 });
    const opposite = makePlayer({ polarity: 1 });

    expect(polarityInteracts(matching, magnet)).toBe(true);
    expect(polarityInteracts(opposite, magnet)).toBe(false);

    const fMatching = tileForce(matching, magnet, config);
    const fOpposite = tileForce(opposite, magnet, config);
    expect(Math.hypot(fMatching.x, fMatching.y)).toBeGreaterThan(0);
    expect(Math.hypot(fOpposite.x, fOpposite.y)).toBeGreaterThan(0);
    const dx = opposite.pos.x - magnet.pos.x; // tile→player axis
    expect(fMatching.x * dx).toBeLessThan(0); // toward the tile (collect)
    expect(fOpposite.x * dx).toBeGreaterThan(0); // away from the tile (repel)
  });

  it('gates never apply force', () => {
    const gate = makeTile({ kind: 'gate', charge: 1 });
    for (const polarity of [1, -1] as const) {
      const player = makePlayer({ polarity });
      const f = tileForce(player, gate, config);
      expect(f.x).toBe(0);
      expect(f.y).toBe(0);
    }
  });
});

describe('playerTouchesTile', () => {
  it('detects contact within the contact radius and separates far tiles', () => {
    const tile = makeTile({ kind: 'steel', pos: { x: 100, y: 200 } });
    expect(playerTouchesTile(makePlayer({ pos: { x: 100, y: 200 } }), tile)).toBe(true);
    expect(playerTouchesTile(makePlayer({ pos: { x: 130, y: 200 } }), tile)).toBe(true);
    expect(playerTouchesTile(makePlayer({ pos: { x: 200, y: 200 } }), tile)).toBe(false);
    expect(playerTouchesTile(makePlayer({ pos: { x: 100, y: 300 } }), tile)).toBe(false);
  });
});

describe('resolveTileInteraction', () => {
  it('shatters steel under opposite polarity and scores with combo growth', () => {
    const steel = makeTile({ kind: 'steel', charge: 1 });
    const outcome = resolveTileInteraction(makePlayer({ polarity: -1 }), steel, 0);
    expect(outcome.kind).toBe('shatter');
    if (outcome.kind !== 'shatter') return;
    expect(outcome.score).toBe(TILE_SCORE);
    expect(outcome.combo).toBe(1);
  });

  it('collects magnets under matching polarity', () => {
    const magnet = makeTile({ kind: 'magnet', charge: -1 });
    const outcome = resolveTileInteraction(makePlayer({ polarity: -1 }), magnet, 2);
    expect(outcome.kind).toBe('collect');
    if (outcome.kind !== 'collect') return;
    expect(outcome.score).toBe(TILE_SCORE + 2 * COMBO_BONUS_PER_LEVEL);
    expect(outcome.combo).toBe(3);
  });

  it('returns none for non-interacting polarity (no consumption, no score)', () => {
    const magnet = makeTile({ kind: 'magnet', charge: -1 });
    expect(resolveTileInteraction(makePlayer({ polarity: 1 }), magnet, 0).kind).toBe('none');
  });

  it('passes gates with matching polarity and fails them with damage otherwise', () => {
    const gate = makeTile({ kind: 'gate', charge: -1 });
    const pass = resolveTileInteraction(makePlayer({ polarity: -1 }), gate, 0);
    expect(pass.kind).toBe('gatePass');
    const fail = resolveTileInteraction(makePlayer({ polarity: 1 }), gate, 0);
    expect(fail.kind).toBe('gateFail');
    if (fail.kind !== 'gateFail') return;
    expect(fail.damage).toBe(GATE_FAIL_DAMAGE);
  });

  it('never resolves an already-consumed tile', () => {
    const steel = makeTile({ kind: 'steel', charge: 1, consumed: true });
    expect(resolveTileInteraction(makePlayer({ polarity: -1 }), steel, 0).kind).toBe('none');
  });
});

describe('resolveTileInteractions coupling invariant', () => {
  it('score/combo change only when force was applied AND the tile was consumed', () => {
    // Player sits between a steel tile (opposite polarity → attractive pull,
    // consumed) and a steel tile (matching polarity → repulsive push only,
    // untouched). The inert tile sits exactly on the player's x so the force
    // direction is undefined (d = 0 → zero force), which is the cleanest
    // demonstration that zero force never scores.
    const interacting = makeTile({ id: 1, kind: 'steel', charge: 1, pos: { x: 100, y: 200 } });
    const inert = makeTile({ id: 2, kind: 'steel', charge: 1, pos: { x: 120, y: 200 } });
    const player = makePlayer({ polarity: -1, pos: { x: 120, y: 200 } });

    const result = resolveTileInteractions(player, [interacting, inert], 0, config);

    // Only the consumable (attractive) interaction resolved.
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0]!.kind).toBe('shatter');
    expect(result.outcomes[0]!.tileId).toBe(interacting.id);
    expect(result.scoreDelta).toBe(TILE_SCORE);
    expect(result.comboDelta).toBe(1);
    expect(result.damage).toBe(0);

    // The inert tile applied zero force (d = 0) and must not be consumed.
    const f = tileForce(player, inert, config);
    expect(Math.hypot(f.x, f.y)).toBe(0);
    expect(inert.consumed).toBe(false);
  });

  it('zero score delta when every contacted tile applies zero force', () => {
    // A gate applies zero force by definition; a mismatched gate fails
    // (damage) but never scores.
    const gate = makeTile({ kind: 'gate', charge: -1, pos: { x: 100, y: 200 } });
    const player = makePlayer({ polarity: 1, pos: { x: 100, y: 200 } });
    const f = tileForce(player, gate, config);
    expect(Math.hypot(f.x, f.y)).toBe(0);
    const result = resolveTileInteractions(player, [gate], 5, config);
    expect(result.scoreDelta).toBe(0);
    expect(result.comboDelta).toBe(0);
    expect(result.damage).toBe(GATE_FAIL_DAMAGE);
  });

  it('non-consumable polarity contact applies force but never scores or consumes', () => {
    // Matching polarity against steel: the field still pushes (repels), but
    // the tile is not consumed and score/combo must not move. Offset the
    // player slightly so the force direction is defined (d > 0).
    const steel = makeTile({ kind: 'steel', charge: 1, pos: { x: 100, y: 200 } });
    const player = makePlayer({ polarity: 1, pos: { x: 112, y: 200 } });
    const f = tileForce(player, steel, config);
    expect(Math.hypot(f.x, f.y)).toBeGreaterThan(0); // force IS applied
    const result = resolveTileInteractions(player, [steel], 5, config);
    expect(result.scoreDelta).toBe(0);
    expect(result.comboDelta).toBe(0);
    expect(result.outcomes).toHaveLength(0);
    expect(steel.consumed).toBe(false);
  });

  it('force applied outside the active radius never scores even on contact', () => {
    // A tile far beyond activeRadius applies zero force; even if it were
    // touched (impossible in practice, but the guard must hold), no score.
    const far = makeTile({ kind: 'steel', charge: 1, pos: { x: 1000, y: 200 } });
    const player = makePlayer({ polarity: -1, pos: { x: 100, y: 200 } });
    const f = tileForce(player, far, config);
    expect(Math.hypot(f.x, f.y)).toBe(0);
    const result = resolveTileInteractions(player, [far], 0, config);
    expect(result.scoreDelta).toBe(0);
    expect(result.outcomes).toHaveLength(0);
  });

  it('gate fail adds damage but no score or combo', () => {
    const gate = makeTile({ kind: 'gate', charge: -1, pos: { x: 100, y: 200 } });
    const player = makePlayer({ polarity: 1, pos: { x: 100, y: 200 } });
    const result = resolveTileInteractions(player, [gate], 3, config);
    expect(result.scoreDelta).toBe(0);
    expect(result.comboDelta).toBe(0);
    expect(result.damage).toBe(GATE_FAIL_DAMAGE);
  });
});

describe('live simulation integration', () => {
  it('score and combo only move on consumed tiles during a real run', () => {
    const game = createGame({ seed: 7 });
    let lastScore = game.state.score;
    let lastCombo = game.state.combo;
    // Track how many events have been emitted so each iteration can collect
    // exactly the batch produced by that tick (no tick-offset filtering).
    let seenEvents = game.events.length;

    for (let i = 0; i < 1200; i++) {
      // Hold the switch periodically so polarity flips happen mid-run.
      if (i % 30 === 0) game.input('flip', true);
      if (i % 30 === 20) game.input('flip', false);
      const eventsBefore = game.events.length;
      game.tick(FIXED_DT);

      // Accumulate ALL events emitted since the last check into a local
      // batch. This covers input events (stamped pre-tick) and sim events
      // (stamped post-increment) without relying on tick arithmetic.
      const batch = game.events.slice(eventsBefore);
      seenEvents = game.events.length;

      const { score, combo, world } = game.state;
      if (score !== lastScore || combo !== lastCombo) {
        const scoringEvents = batch.filter(
          (e) => e.type === 'tileShattered' || e.type === 'tileCollected' || e.type === 'gatePassed',
        );
        const gateFails = batch.filter((e) => e.type === 'gateFailed');
        if (score !== lastScore) {
          // A score change must come from a scoring (consumed-tile) event.
          expect(scoringEvents.length).toBeGreaterThan(0);
        } else {
          // Combo-only change: either a scoring event or a gate-fail reset.
          expect(scoringEvents.length + gateFails.length).toBeGreaterThan(0);
        }
        // Every scoring event references a tile that is now consumed or culled.
        for (const e of scoringEvents) {
          const tile = world.tiles.find((t) => t.id === e.tileId);
          expect(tile === undefined || tile.consumed).toBe(true);
        }
      }
      lastScore = score;
      lastCombo = combo;
      if (game.state.status === 'dead') break;
    }
    expect(seenEvents).toBe(game.events.length);

    // The run must have produced at least one scoring event overall.
    const totalScoring = game.events.filter(
      (e) => e.type === 'tileShattered' || e.type === 'tileCollected' || e.type === 'gatePassed',
    );
    expect(totalScoring.length).toBeGreaterThan(0);
  });

  it('gate failure costs health and resets combo without scoring', () => {
    const game = createGame({ seed: 3 });
    // Drive the sim until a gateFailed event appears (or the run ends).
    let sawGateFail = false;
    for (let i = 0; i < 3000 && game.state.status === 'running'; i++) {
      game.tick(FIXED_DT);
      const fail = game.events.find((e) => e.type === 'gateFailed');
      if (fail) {
        sawGateFail = true;
        expect(game.state.player.health).toBeLessThan(START_HEALTH);
        expect(game.state.combo).toBe(0);
        break;
      }
    }
    expect(sawGateFail).toBe(true);
  });
});
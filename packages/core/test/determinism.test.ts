import { describe, expect, it } from 'vitest';
import { FIXED_DT, createGame, createRng } from '../src/index.js';
import type { RunState } from '../src/index.js';

/** FNV-1a 32-bit hash over the JSON serialization of a value. */
function stateHash(state: RunState): string {
  const json = JSON.stringify(state);
  let h = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function runTicks(seed: number, ticks: number): RunState {
  const game = createGame({ seed });
  for (let i = 0; i < ticks; i++) {
    game.tick(FIXED_DT);
  }
  return game.state;
}

describe('determinism', () => {
  it('two runs of the same seed produce identical state hashes after 600 ticks', () => {
    const a = runTicks(12345, 600);
    const b = runTicks(12345, 600);

    expect(stateHash(a)).toBe(stateHash(b));
    expect(a.world.tick).toBe(600);
    expect(b.world.tick).toBe(600);
    // Sanity: the world actually evolved (not a frozen state).
    expect(a.world.distance).toBeGreaterThan(0);
    expect(a.world.tiles.length).toBeGreaterThan(0);
  });

  it('different seeds diverge', () => {
    const a = runTicks(1, 600);
    const b = runTicks(2, 600);
    expect(stateHash(a)).not.toBe(stateHash(b));
  });

  it('variable real-dt calls still advance whole fixed ticks deterministically', () => {
    const game = createGame({ seed: 777 });
    // 100 calls of 3/60s = 300 fixed ticks total, no remainder drift.
    for (let i = 0; i < 100; i++) {
      game.tick(3 * FIXED_DT);
    }
    expect(game.state.world.tick).toBe(300);
    const reference = runTicks(777, 300);
    expect(stateHash(game.state)).toBe(stateHash(reference));
  });

  it('seeded RNG streams are reproducible and bounded', () => {
    const r1 = createRng(42);
    const r2 = createRng(42);
    const s1: number[] = [];
    const s2: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const v = r1.next();
      s1.push(v);
      s2.push(r2.next());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(s1).toEqual(s2);
    // Not all identical — the stream actually varies.
    expect(new Set(s1).size).toBeGreaterThan(900);
  });
});
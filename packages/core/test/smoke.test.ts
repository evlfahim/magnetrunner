import { describe, expect, it } from 'vitest';
import { CORE_VERSION, FIXED_DT, GAME_NAME, createGame } from '../src/index.js';

describe('core entry point (smoke)', () => {
  it('exposes the game identity', () => {
    expect(GAME_NAME).toBe('MagnetRunner');
    expect(CORE_VERSION).toBe('0.1.0');
    expect(FIXED_DT).toBeCloseTo(1 / 60, 10);
  });

  it('createGame returns a valid handle', () => {
    const game = createGame({ seed: 1 });
    expect(game.name).toBe(GAME_NAME);
    expect(game.version).toBe(CORE_VERSION);
    expect(game.fixedDt).toBe(FIXED_DT);
    expect(game.state.status).toBe('running');
    expect(game.state.player.alive).toBe(true);
  });

  it('core entry point has no DOM references', async () => {
    const fs = await import('node:fs/promises');
    for (const file of ['index.ts', 'sim.ts', 'rng.ts', 'loop.ts', 'types.ts']) {
      const source = await fs.readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/\b(window|document|canvas|AudioContext)\b/);
    }
  });
});
import { describe, expect, it } from 'vitest';
import { CORE_VERSION, FIXED_DT, GAME_NAME, createGame } from '../src/index.js';

describe('core entry point (smoke)', () => {
  it('exposes the game identity', () => {
    expect(GAME_NAME).toBe('MagnetRunner');
    expect(CORE_VERSION).toBe('0.1.0');
    expect(FIXED_DT).toBeCloseTo(1 / 60, 10);
  });

  it('createGame returns a valid handle', () => {
    const game = createGame();
    expect(game.name).toBe(GAME_NAME);
    expect(game.version).toBe(CORE_VERSION);
    expect(game.fixedDt).toBe(FIXED_DT);
  });

  it('core entry point has no DOM references', async () => {
    const source = await import('node:fs/promises').then((fs) =>
      fs.readFile(new URL('../src/index.ts', import.meta.url), 'utf8'),
    );
    expect(source).not.toMatch(/\b(window|document|canvas|AudioContext)\b/);
  });
});
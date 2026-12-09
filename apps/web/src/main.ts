/**
 * MagnetRunner web shell (step 11): the Canvas2D renderer + input adapter
 * reading core state only.
 *
 * The loop is a thin host adapter:
 *  1. `game.tick(realDt)` advances the deterministic fixed-timestep sim.
 *  2. `renderFrame(ctx, game.state, config, view)` draws the snapshot.
 *  3. `attachInput` forwards keyboard/pointer input into `game.input`.
 *
 * Nothing here mutates simulation state; the renderer and input layers are
 * pure adapters over the `createGame()` handle.
 */

import { createGame, DEFAULT_CONFIG } from '@magnetrunner/core';
import type { GameConfig } from '@magnetrunner/core';
import { attachInput } from './input.js';
import { renderFrame } from './renderer.js';
import type { RenderContext } from './renderer.js';

const canvas = document.getElementById('game') as HTMLCanvasElement | null;
const status = document.getElementById('status');
const ctx = canvas?.getContext('2d') as CanvasRenderingContext2D | null;

if (!canvas || !ctx) {
  if (status) status.textContent = 'canvas unavailable';
} else {
  // Persist the best score through localStorage behind the core's storage
  // adapter interface (the core itself never touches DOM storage).
  const storage = {
    get(key: string): string | null {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key: string, value: string): void {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        /* storage unavailable: keep best score in memory only */
      }
    },
  };

  const config: GameConfig = DEFAULT_CONFIG;
  const game = createGame({ storage });

  const view = {
    width: canvas.width,
    height: canvas.height,
    scale: 1,
    playerScreenX: canvas.width * 0.3,
    groundScreenY: canvas.height * 0.78,
  };

  attachInput({
    target: window,
    game,
    canRestart: () => game.state.status === 'dead',
  });

  if (status) {
    status.textContent = `${game.name} v${game.version} — hold SPACE to charge a polarity flip, release when full`;
  }

  let last = performance.now();
  function frame(now: number): void {
    const realDt = Math.min((now - last) / 1000, 0.1);
    last = now;
    game.tick(realDt);
    renderFrame(ctx as unknown as RenderContext, game.state, config, view);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
/**
 * MagnetRunner web shell (step 12): renderer + input + juice layer.
 *
 * The loop is a thin host adapter:
 *  1. `game.tick(realDt)` advances the deterministic fixed-timestep sim.
 *  2. The juice layer consumes the event queue (particles + SFX) and the
 *     net force magnitude (screen shake), then records the trail.
 *  3. `renderFrame(ctx, game.state, config, view)` draws the snapshot.
 *  4. `attachInput` forwards keyboard/pointer input into `game.input`.
 *
 * Nothing here mutates simulation state; the renderer, juice, and input
 * layers are pure adapters over the `createGame()` handle. All sound is
 * generated with WebAudio oscillators — no asset files.
 */

import { createGame, DEFAULT_CONFIG, netForceMagnitude } from '@magnetrunner/core';
import type { GameConfig } from '@magnetrunner/core';
import { attachInput } from './input.js';
import {
  createParticles,
  createSfx,
  createShake,
  createTrail,
} from './juice.js';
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

  // Juice layer (step 12): all presentation-only, all DOM-audio-free.
  const trail = createTrail();
  const shake = createShake();
  const particles = createParticles();
  const sfx = createSfx({
    createContext: () => {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      return Ctor ? new Ctor() : null;
    },
  });

  attachInput({
    target: window,
    game,
    canRestart: () => game.state.status === 'dead',
  });

  if (status) {
    status.textContent = `${game.name} v${game.version} — hold SPACE to charge a polarity flip, release when full`;
  }

  let last = performance.now();
  let frame = 0;
  function tickJuice(realDt: number): void {
    // Drain the sim's event queue exactly once per frame.
    const events = game.events.splice(0, game.events.length);
    particles.consumeEvents(events, game.state);
    sfx.playAll(events);
    // Force-scaled shake: the net field force magnitude (computed from the
    // read-only state with the core's pure forcefield helpers) drives it.
    shake.addForce(netForceMagnitude(game.state.player, game.state.world.tiles, config));
    trail.push(game.state.player);
    particles.update(realDt);
    shake.update(realDt);
    frame += 1;
  }

  function render(): void {
    renderFrame(ctx as unknown as RenderContext, game.state, config, view);
  }

  function frameLoop(now: number): void {
    const realDt = Math.min((now - last) / 1000, 0.1);
    last = now;
    game.tick(realDt);
    tickJuice(realDt);
    render();
    requestAnimationFrame(frameLoop);
  }
  requestAnimationFrame(frameLoop);
}
/**
 * Input adapter for MagnetRunner (step 11).
 *
 * Maps host input events (keyboard, pointer) to the core's discrete
 * `InputAction` stream via `game.input(action, held)`. The adapter never
 * touches simulation state directly — it only forwards actions and drains
 * the event queue, which is what keeps the core wrappable as a plugin.
 */

import type { GameHandle, InputAction } from '@magnetrunner/core';

/** The slice of the game handle the input adapter needs. */
export interface InputGame {
  input(action: InputAction, held: boolean): void;
  restart(seed?: number): void;
}

/** Minimal structural view of the DOM surface the adapter needs. */
export interface InputTarget {
  addEventListener(type: string, listener: (ev: unknown) => void): void;
  removeEventListener(type: string, listener: (ev: unknown) => void): void;
}

export interface InputAdapterOptions {
  /** Element (or window-like) that receives key/pointer events. */
  target: InputTarget;
  /** The core handle to forward actions into. */
  game: InputGame;
  /** Key used to hold the flip switch (default: Space). */
  flipKey?: string;
  /** Key used to restart a dead run (default: KeyR). */
  restartKey?: string;
  /** Whether a restart is currently allowed (host checks run status). */
  canRestart?: () => boolean;
}

export interface InputAdapter {
  /** Detaches all listeners. */
  dispose(): void;
}

/**
 * Wires keyboard + pointer input to the core's flip switch:
 *  - keydown/pointerdown on the flip key → `input('flip', true)`
 *  - keyup/pointerup on the flip key → `input('flip', false)`
 *  - restart key → `game.restart()` when the run is dead
 *
 * The adapter is idempotent per physical press: a held key does not re-fire
 * the press action while it stays down.
 */
export function attachInput(options: InputAdapterOptions): InputAdapter {
  const { target, game } = options;
  const flipKey = options.flipKey ?? 'Space';
  const restartKey = options.restartKey ?? 'KeyR';
  let flipHeld = false;

  const isFlip = (code: string): boolean => code === flipKey;
  const isRestart = (code: string): boolean => code === restartKey;

  function onKeyDown(ev: unknown): void {
    const e = ev as { code?: string; repeat?: boolean };
    if (!e || e.repeat) return;
    if (isFlip(e.code ?? '')) {
      if (!flipHeld) {
        flipHeld = true;
        game.input('flip', true);
      }
      return;
    }
    if (isRestart(e.code ?? '')) {
      // Restart is only meaningful for a dead run; the host decides via
      // the optional canRestart hook below.
      if (!options.canRestart || options.canRestart()) {
        game.restart();
      }
    }
  }

  function onKeyUp(ev: unknown): void {
    const e = ev as { code?: string };
    if (!e || !isFlip(e.code ?? '')) return;
    if (flipHeld) {
      flipHeld = false;
      game.input('flip', false);
    }
  }

  function onPointerDown(): void {
    if (!flipHeld) {
      flipHeld = true;
      game.input('flip', true);
    }
  }

  function onPointerUp(): void {
    if (flipHeld) {
      flipHeld = false;
      game.input('flip', false);
    }
  }

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('pointerdown', onPointerDown);
  target.addEventListener('pointerup', onPointerUp);

  return {
    dispose(): void {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('pointerdown', onPointerDown);
      target.removeEventListener('pointerup', onPointerUp);
    },
  };
}

export type { InputAction };
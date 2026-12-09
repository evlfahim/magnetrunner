/**
 * Step 11 tests: the web adapter layer must be read-only with respect to
 * the core simulation.
 *
 *  1. Static import scan: the renderer module must not import any core
 *     mutators (createGame, tick, input, restart, resolveTileInteraction,
 *     applyTileInteraction, stepPhysics, …). It may only import types and
 *     pure read helpers.
 *  2. Stubbed render pass: running `renderFrame` against a recording stub
 *     context leaves the RunState deeply unchanged (structural snapshot
 *     comparison before/after).
 *  3. Input adapter: forwards press/release into `game.input` and never
 *     touches state directly.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGame } from '@magnetrunner/core';
import type { GameConfig, RunState } from '@magnetrunner/core';
import { attachInput } from '../src/input.js';
import { renderFrame } from '../src/renderer.js';
import type { RenderContext } from '../src/renderer.js';

const here = dirname(fileURLToPath(import.meta.url));
const rendererPath = resolve(here, '../src/renderer.ts');
const inputPath = resolve(here, '../src/input.ts');

/** Core exports that mutate simulation state — forbidden in the renderer. */
const CORE_MUTATORS = [
  'createGame',
  'tick',
  'input',
  'restart',
  'resolveTileInteraction',
  'resolveTileInteractions',
  'applyTileInteraction',
  'stepPhysics',
  'generateWorld',
  'generateSegment',
];

/** Recording Canvas2D stub: captures every call, mutates nothing. */
function createStubContext(): RenderContext & { calls: string[] } {
  const calls: string[] = [];
  const record = (name: string) => (...args: number[] | string[]) => {
    calls.push(`${name}(${args.join(',')})`);
  };
  return {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    fillRect: record('fillRect') as RenderContext['fillRect'],
    strokeRect: record('strokeRect') as RenderContext['strokeRect'],
    beginPath: record('beginPath') as RenderContext['beginPath'],
    arc: record('arc') as RenderContext['arc'],
    fill: record('fill') as RenderContext['fill'],
    moveTo: record('moveTo') as RenderContext['moveTo'],
    lineTo: record('lineTo') as RenderContext['lineTo'],
    stroke: record('stroke') as RenderContext['stroke'],
    fillText: record('fillText') as RenderContext['fillText'],
  };
}

/** Deep structural snapshot of a RunState (plain data, JSON-safe). */
function snapshot(state: RunState): string {
  return JSON.stringify(state);
}

describe('renderer module imports (step 11)', () => {
  it('renderer.ts imports no core mutators', () => {
    const source = readFileSync(rendererPath, 'utf8');
    // Collect every imported binding name from import statements.
    const importBlock = source.match(/import[\s\S]*?from\s+'[^']+';/g) ?? [];
    const importedNames = new Set<string>();
    for (const stmt of importBlock) {
      const inner = stmt.replace(/^import\s+type\s+/, '');
      const braces = inner.match(/\{([^}]*)\}/);
      if (braces) {
        for (const part of braces[1]!.split(',')) {
          const name = part.trim().split(/\s+as\s+/)[0]?.trim();
          if (name) importedNames.add(name);
        }
      }
    }
    for (const mutator of CORE_MUTATORS) {
      expect(importedNames.has(mutator)).toBe(false);
    }
    // The renderer must not import any runtime value from the core entry
    // point (it only needs types, which are erased at runtime). Scan only
    // real import statements so doc comments don't produce false matches.
    const statements = source.match(/^import[^;]*;$/gm) ?? [];
    const coreImports = statements.filter((s) => s.includes('@magnetrunner/core'));
    for (const stmt of coreImports) {
      expect(stmt.startsWith('import type ')).toBe(true);
    }
  });

  it('input.ts imports no core mutators either', () => {
    const source = readFileSync(inputPath, 'utf8');
    const statements = source.match(/^import[^;]*;$/gm) ?? [];
    const coreImports = statements.filter((s) => s.includes('@magnetrunner/core'));
    // The input adapter may only take types from the core entry point.
    for (const stmt of coreImports) {
      expect(stmt.startsWith('import type ')).toBe(true);
    }
  });
});

describe('stubbed render pass leaves state unchanged (step 11)', () => {
  it('renderFrame does not mutate the RunState', () => {
    const game = createGame({ seed: 42 });
    const config: GameConfig = {
      gravity: 1800,
      runSpeed: 260,
      groundY: 400,
      tileSpawnAhead: 900,
      tileCullBehind: 300,
      chargeTime: 0.25,
      fluxDecayRate: 0.35,
      fluxDrainRate: 0.5,
      fieldConstant: 15_000_000,
      activeRadius: 240,
      groundFriction: 6,
      wallBounceRestitution: 0.6,
      minRunSpeed: 60,
    };

    // Advance the sim so tiles exist and the player is mid-run.
    for (let i = 0; i < 120; i++) game.tick(game.fixedDt);

    const before = snapshot(game.state);
    const ctx = createStubContext();
    renderFrame(ctx, game.state, config, {
      width: 960,
      height: 540,
      scale: 1,
      playerScreenX: 288,
      groundScreenY: 421,
    });
    const after = snapshot(game.state);

    expect(after).toBe(before);
    // Sanity: the stub actually received draw calls.
    expect(ctx.calls.length).toBeGreaterThan(0);
  });

  it('renderFrame on a dead run still leaves state unchanged', () => {
    const game = createGame({ seed: 7 });
    const config: GameConfig = {
      gravity: 1800,
      runSpeed: 260,
      groundY: 400,
      tileSpawnAhead: 900,
      tileCullBehind: 300,
      chargeTime: 0.25,
      fluxDecayRate: 0.35,
      fluxDrainRate: 0.5,
      fieldConstant: 15_000_000,
      activeRadius: 240,
      groundFriction: 6,
      wallBounceRestitution: 0.6,
      minRunSpeed: 60,
    };
    // Force a dead state directly through the public handle only.
    game.state.player.health = 0;
    game.state.status = 'dead';

    const before = snapshot(game.state);
    const ctx = createStubContext();
    renderFrame(ctx, game.state, config, { width: 960, height: 540 });
    expect(snapshot(game.state)).toBe(before);
    expect(ctx.calls.some((c) => c.startsWith('fillText(RUN OVER'))).toBe(true);
  });
});

describe('input adapter (step 11)', () => {
  it('forwards press/release into game.input and dedupes held keys', () => {
    const actions: Array<{ action: string; held: boolean }> = [];
    const listeners = new Map<string, (ev: unknown) => void>();
    const target = {
      addEventListener(type: string, listener: (ev: unknown) => void): void {
        listeners.set(type, listener);
      },
      removeEventListener(type: string): void {
        listeners.delete(type);
      },
    };
    attachInput({
      target,
      game: {
        input: (action, held) => actions.push({ action, held }),
        restart: () => {},
      },
    });

    const keydown = listeners.get('keydown')!;
    const keyup = listeners.get('keyup')!;
    keydown({ code: 'Space', repeat: false });
    keydown({ code: 'Space', repeat: true }); // repeat must be ignored
    keyup({ code: 'Space' });
    keyup({ code: 'Space' }); // second release must be ignored

    expect(actions).toEqual([
      { action: 'flip', held: true },
      { action: 'flip', held: false },
    ]);
  });

  it('restart key only restarts when the host allows it', () => {
    const restarted: number[] = [];
    const listeners = new Map<string, (ev: unknown) => void>();
    const target = {
      addEventListener(type: string, listener: (ev: unknown) => void): void {
        listeners.set(type, listener);
      },
      removeEventListener(type: string): void {
        listeners.delete(type);
      },
    };
    let allowed = false;
    attachInput({
      target,
      game: {
        input: () => {},
        restart: (seed?: number) => restarted.push(seed ?? -1),
      },
      canRestart: () => allowed,
    });

    listeners.get('keydown')!({ code: 'KeyR', repeat: false });
    expect(restarted).toHaveLength(0);
    allowed = true;
    listeners.get('keydown')!({ code: 'KeyR', repeat: false });
    expect(restarted).toHaveLength(1);
  });
});
/**
 * Step 12 tests: the juice layer.
 *
 *  1. Polarity-tinted trail: bounded ring buffer that records the polarity
 *     active at each point and never mutates the RunState.
 *  2. Force-scaled screen shake: amplitude grows with force magnitude,
 *     decays over time, and the offset is deterministic per frame.
 *  3. Particle bursts: one burst per shatter/collect/gate event consumed
 *     from the sim's event queue (headless event-count assertions).
 *  4. WebAudio oscillator SFX: every mapped event plays exactly one
 *     oscillator blip through a recording AudioContext stub — no asset
 *     files, no real WebAudio in tests.
 */

import { describe, expect, it } from 'vitest';
import { createGame } from '@magnetrunner/core';
import type { GameEvent, RunState } from '@magnetrunner/core';
import {
  burstColor,
  createParticles,
  createShake,
  createSfx,
  createTrail,
} from '../src/juice.js';
import type { AudioContextLike } from '../src/juice.js';

// ---------------------------------------------------------------------------
// Trail
// ---------------------------------------------------------------------------

describe('polarity-tinted trail (step 12)', () => {
  it('records bounded points tagged with the active polarity', () => {
    const trail = createTrail(4);
    const player = { pos: { x: 0, y: 400 }, polarity: 1 as const };
    trail.push(player);
    player.pos.x = 10;
    trail.push(player);
    player.polarity = -1;
    player.pos.x = 20;
    trail.push(player);
    player.pos.x = 30;
    trail.push(player);
    player.pos.x = 40;
    trail.push(player); // oldest point must be evicted

    const points = trail.points();
    expect(points).toHaveLength(4);
    expect(points[0]!.x).toBe(10);
    expect(points[3]!.x).toBe(40);
    expect(points[3]!.polarity).toBe(-1);

    trail.clear();
    expect(trail.points()).toHaveLength(0);
  });

  it('does not mutate the RunState it reads', () => {
    const game = createGame({ seed: 11 });
    for (let i = 0; i < 60; i++) game.tick(game.fixedDt);
    const before = JSON.stringify(game.state);
    const trail = createTrail();
    trail.push(game.state.player);
    expect(JSON.stringify(game.state)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// Screen shake
// ---------------------------------------------------------------------------

describe('force-scaled screen shake (step 12)', () => {
  it('amplitude scales with force magnitude and decays over time', () => {
    const shake = createShake({ pixelsPerForce: 0.02, decayPerSecond: 8 });
    expect(shake.amplitude()).toBe(0);

    shake.addForce(1000);
    expect(shake.amplitude()).toBeCloseTo(14, 5); // capped by maxAmplitude

    shake.update(0.5);
    const decayed = shake.amplitude();
    expect(decayed).toBeLessThan(14);
    expect(decayed).toBeGreaterThan(0);

    shake.update(10);
    expect(shake.amplitude()).toBe(0);
  });

  it('caps amplitude and ignores invalid input', () => {
    const shake = createShake({ maxAmplitude: 14 });
    shake.addForce(1e9);
    expect(shake.amplitude()).toBe(14);
    shake.addForce(Number.NaN);
    shake.add(-5);
    expect(shake.amplitude()).toBe(14);
  });

  it('offset is deterministic for a given frame counter', () => {
    const shake = createShake();
    shake.add(10);
    const a = shake.offset(7);
    const b = shake.offset(7);
    expect(a).toEqual(b);
    expect(Math.abs(a.x)).toBeLessThanOrEqual(10);
    expect(Math.abs(a.y)).toBeLessThanOrEqual(10);

    const still = createShake();
    expect(still.offset(3)).toEqual({ x: 0, y: 0 });
  });
});

// ---------------------------------------------------------------------------
// Particles
// ---------------------------------------------------------------------------

describe('particle bursts on shatter (step 12)', () => {
  it('spawns exactly one burst per scoring event consumed', () => {
    const particles = createParticles({ countPerBurst: 5, rng: () => 0.5 });
    const events: GameEvent[] = [
      { type: 'tileShattered', tileId: 1, score: 10, combo: 1, tick: 1 },
      { type: 'tileCollected', tileId: 2, score: 10, combo: 2, tick: 2 },
      { type: 'gatePassed', tileId: 3, score: 12, combo: 3, tick: 3 },
      { type: 'gateFailed', tileId: 4, damage: 1, tick: 4 },
      { type: 'tileSpawned', tileId: 5, kind: 'steel', tick: 5 }, // silent
      { type: 'flip', held: true, tick: 5 }, // silent
    ];
    const state = {
      player: { pos: { x: 100, y: 300 }, polarity: 1 },
    } as RunState;

    particles.consumeEvents(events, state);
    expect(particles.burstCount()).toBe(4);
    expect(particles.list()).toHaveLength(4 * 5);

    // Particles expire after their lifetime.
    particles.update(2);
    expect(particles.list()).toHaveLength(0);
  });

  it('burst colors are per event type and polarity-tinted', () => {
    expect(burstColor('tileShattered', 1)).toBe('#c8d6e5');
    expect(burstColor('tileCollected', 1)).toBe('#ffb84d');
    expect(burstColor('gatePassed', 1)).toBe('#38e1ff');
    expect(burstColor('gatePassed', -1)).toBe('#ff5ad1');
    expect(burstColor('gateFailed', 1)).toBe('#ff5a5a');
  });

  it('a real run produces bursts for every tile consumed', () => {
    const game = createGame({ seed: 3 });
    const particles = createParticles({ countPerBurst: 4 });
    let consumed = 0;
    for (let i = 0; i < 600; i++) {
      game.tick(game.fixedDt);
      const events = game.events.splice(0, game.events.length);
      for (const ev of events) {
        if (
          ev.type === 'tileShattered' ||
          ev.type === 'tileCollected' ||
          ev.type === 'gatePassed' ||
          ev.type === 'gateFailed'
        ) {
          consumed += 1;
        }
      }
      particles.consumeEvents(events, game.state);
      particles.update(game.fixedDt);
    }
    expect(consumed).toBeGreaterThan(0);
    expect(particles.burstCount()).toBe(consumed);
  });
});

// ---------------------------------------------------------------------------
// WebAudio oscillator SFX
// ---------------------------------------------------------------------------

/** Recording AudioContext stub: captures every oscillator blip. */
function createAudioStub(): AudioContextLike & { blips: number } {
  const stub = {
    blips: 0,
    currentTime: 0,
    createOscillator() {
      return {
        type: 'sine',
        frequency: {
          setValueAtTime(): void {},
          exponentialRampToValueAtTime(): void {},
        },
        connect(): void {},
        start(): void {
          stub.blips += 1;
        },
        stop(): void {},
      };
    },
    createGain() {
      return {
        gain: {
          setValueAtTime(): void {},
          exponentialRampToValueAtTime(): void {},
        },
        connect(): void {},
      };
    },
  };
  return stub;
}

describe('WebAudio oscillator SFX (step 12)', () => {
  it('plays exactly one oscillator blip per mapped event', () => {
    const audio = createAudioStub();
    const sfx = createSfx({ createContext: () => audio });
    const events: GameEvent[] = [
      { type: 'polarityFlipped', polarity: 1, tick: 1 },
      { type: 'tileShattered', tileId: 1, score: 10, combo: 1, tick: 2 },
      { type: 'tileCollected', tileId: 2, score: 10, combo: 2, tick: 3 },
      { type: 'gatePassed', tileId: 3, score: 12, combo: 3, tick: 4 },
      { type: 'gateFailed', tileId: 4, damage: 1, tick: 5 },
      { type: 'died', tick: 6 },
    ];
    sfx.playAll(events);
    expect(sfx.playCount()).toBe(6);
    expect(audio.blips).toBe(6);
  });

  it('silent events never touch the audio context', () => {
    let created = 0;
    const sfx = createSfx({
      createContext: () => {
        created += 1;
        return createAudioStub();
      },
    });
    sfx.play({ type: 'tileSpawned', tileId: 1, kind: 'steel', tick: 0 });
    sfx.play({ type: 'runStarted', seed: 1, tick: 0 });
    sfx.play({ type: 'flip', held: true, tick: 0 });
    expect(created).toBe(0);
    expect(sfx.playCount()).toBe(0);
  });

  it('a headless run drains events into SFX without any DOM audio', () => {
    const game = createGame({ seed: 5 });
    const audio = createAudioStub();
    const sfx = createSfx({ createContext: () => audio });
    let scored = 0;
    for (let i = 0; i < 400; i++) {
      game.tick(game.fixedDt);
      const events = game.events.splice(0, game.events.length);
      sfx.playAll(events);
      for (const ev of events) {
        if (ev.type === 'tileShattered' || ev.type === 'tileCollected' || ev.type === 'gatePassed') {
          scored += 1;
        }
      }
    }
    // Every scored event maps to a sound, plus any flips/deaths that occurred.
    expect(sfx.playCount()).toBeGreaterThanOrEqual(scored);
    expect(audio.blips).toBe(sfx.playCount());
  });
});
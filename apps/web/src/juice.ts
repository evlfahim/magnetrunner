/**
 * Juice layer for MagnetRunner (step 12).
 *
 * Everything here is presentation-only and DOM-free: the modules take plain
 * data (RunState snapshots, GameEvent batches) and return plain data, so the
 * whole layer is testable headlessly.
 *
 *  - `createTrail`      polarity-tinted player trail (world-space ring buffer)
 *  - `createShake`      force-scaled screen shake (decaying oscillator)
 *  - `createParticles`  particle bursts on shatter/collect/gate events
 *  - `createSfx`        WebAudio oscillator SFX behind a structural
 *                       AudioContext interface — no asset files, and the
 *                       headless tests inject a recording stub instead.
 *
 * The layer never imports simulation mutators from the core: it only reads
 * state snapshots and drains the event queue, which keeps the step 11
 * read-only adapter contract intact.
 */

import type { GameEvent, Polarity, RunState, Vec2 } from '@magnetrunner/core';

// ---------------------------------------------------------------------------
// Polarity-tinted trail
// ---------------------------------------------------------------------------

export interface TrailPoint {
  x: number;
  y: number;
  /** Polarity active when this point was recorded (tints the segment). */
  polarity: Polarity;
}

export interface Trail {
  /** Appends the player's current position; keeps the buffer bounded. */
  push(player: { pos: Vec2; polarity: Polarity }): void;
  /** Snapshot of the trail (oldest first). */
  points(): readonly TrailPoint[];
  /** Clears the buffer (e.g. on restart). */
  clear(): void;
}

/**
 * Creates a bounded trail buffer. `maxPoints` caps memory; the trail is
 * presentation state only and never feeds back into the simulation.
 */
export function createTrail(maxPoints = 48): Trail {
  const points: TrailPoint[] = [];
  return {
    push(player): void {
      points.push({ x: player.pos.x, y: player.pos.y, polarity: player.polarity });
      if (points.length > maxPoints) points.splice(0, points.length - maxPoints);
    },
    points(): readonly TrailPoint[] {
      return points;
    },
    clear(): void {
      points.length = 0;
    },
  };
}

// ---------------------------------------------------------------------------
// Force-scaled screen shake
// ---------------------------------------------------------------------------

export interface Shake {
  /** Adds shake energy proportional to an applied force magnitude. */
  addForce(magnitude: number): void;
  /** Adds an explicit impulse (e.g. death, gate failure). */
  add(amount: number): void;
  /** Advances the shake decay by `dt` seconds. */
  update(dt: number): void;
  /** Current shake amplitude in pixels (>= 0, decays to 0). */
  amplitude(): number;
  /** Deterministic screen offset for this frame, given a frame counter. */
  offset(frame: number): Vec2;
}

export interface ShakeOptions {
  /** Pixels of shake per unit of force magnitude (default 0.02). */
  pixelsPerForce?: number;
  /** Amplitude decay per second (exponential, default 8). */
  decayPerSecond?: number;
  /** Amplitude ceiling in pixels (default 14). */
  maxAmplitude?: number;
}

/**
 * Creates a force-scaled screen shake. Amplitude is driven by the net force
 * magnitude applied to the player each tick (the sim's `stepPhysics` return
 * value) and decays exponentially between hits, so a sustained field pull
 * rattles the camera while a coasting run stays smooth.
 */
export function createShake(options: ShakeOptions = {}): Shake {
  const pixelsPerForce = options.pixelsPerForce ?? 0.02;
  const decayPerSecond = options.decayPerSecond ?? 8;
  const maxAmplitude = options.maxAmplitude ?? 14;
  let amplitude = 0;

  return {
    addForce(magnitude: number): void {
      if (!Number.isFinite(magnitude) || magnitude <= 0) return;
      amplitude = Math.min(maxAmplitude, amplitude + magnitude * pixelsPerForce);
    },
    add(amount: number): void {
      if (!Number.isFinite(amount) || amount <= 0) return;
      amplitude = Math.min(maxAmplitude, amplitude + amount);
    },
    update(dt: number): void {
      if (dt <= 0) return;
      amplitude *= Math.exp(-decayPerSecond * dt);
      if (amplitude < 0.01) amplitude = 0;
    },
    amplitude(): number {
      return amplitude;
    },
    offset(frame: number): Vec2 {
      if (amplitude <= 0) return { x: 0, y: 0 };
      // Deterministic pseudo-random jitter from the frame counter: two runs
      // with the same frame sequence shake identically.
      const a = Math.sin(frame * 12.9898) * 43758.5453;
      const b = Math.sin(frame * 78.233) * 12543.8571;
      return {
        x: (a - Math.floor(a) - 0.5) * 2 * amplitude,
        y: (b - Math.floor(b) - 0.5) * 2 * amplitude,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Particle bursts
// ---------------------------------------------------------------------------

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Remaining life in seconds. */
  life: number;
  /** Total life span in seconds (for alpha fade). */
  maxLife: number;
  /** CSS color of the particle. */
  color: string;
  size: number;
}

export interface Particles {
  /** Spawns a burst at a world position with the given color. */
  burst(x: number, y: number, color: string, count?: number): void;
  /** Consumes the event queue, spawning bursts for shatter/collect/gate events. */
  consumeEvents(events: readonly GameEvent[], state: RunState): void;
  /** Advances particle motion and life by `dt` seconds. */
  update(dt: number): void;
  /** Snapshot of live particles. */
  list(): readonly Particle[];
  /** Total bursts spawned since creation (headless event-count assertions). */
  burstCount(): number;
  clear(): void;
}

export interface ParticlesOptions {
  /** Default particles per burst (default 12). */
  countPerBurst?: number;
  /** Deterministic RNG for burst directions (default: mulberry32-style). */
  rng?: () => number;
}

/** Small deterministic RNG (mulberry32) so headless tests are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Colors for burst particles by event type. */
export function burstColor(event: GameEvent['type'], polarity: Polarity): string {
  switch (event) {
    case 'tileShattered':
      return '#c8d6e5'; // steel shards
    case 'tileCollected':
      return '#ffb84d'; // magnet gold
    case 'gatePassed':
      return polarity === 1 ? '#38e1ff' : '#ff5ad1';
    case 'gateFailed':
      return '#ff5a5a';
    default:
      return '#ffffff';
  }
}

/**
 * Creates the particle system. `consumeEvents` maps the sim's event stream
 * onto bursts: every tileShattered/tileCollected/gatePassed/gateFailed event
 * spawns exactly one burst at the player's position (the tiles are culled on
 * consumption, so the player's location is the only stable anchor available
 * from the read-only state).
 */
export function createParticles(options: ParticlesOptions = {}): Particles {
  const countPerBurst = options.countPerBurst ?? 12;
  const rng = options.rng ?? mulberry32(0x9e3779b9);
  const particles: Particle[] = [];
  let bursts = 0;

  return {
    burst(x, y, color, count = countPerBurst): void {
      bursts += 1;
      for (let i = 0; i < count; i++) {
        const angle = rng() * Math.PI * 2;
        const speed = 80 + rng() * 240;
        const life = 0.3 + rng() * 0.4;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 60, // slight upward bias
          life,
          maxLife: life,
          color,
          size: 2 + rng() * 3,
        });
      }
    },
    consumeEvents(events, state): void {
      for (const ev of events) {
        if (
          ev.type === 'tileShattered' ||
          ev.type === 'tileCollected' ||
          ev.type === 'gatePassed' ||
          ev.type === 'gateFailed'
        ) {
          this.burst(state.player.pos.x, state.player.pos.y, burstColor(ev.type, state.player.polarity));
        }
      }
    },
    update(dt): void {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]!;
        p.life -= dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 600 * dt; // particle gravity
      }
    },
    list(): readonly Particle[] {
      return particles;
    },
    burstCount(): number {
      return bursts;
    },
    clear(): void {
      particles.length = 0;
    },
  };
}

// ---------------------------------------------------------------------------
// WebAudio oscillator SFX (no asset files)
// ---------------------------------------------------------------------------

/**
 * Structural view of the WebAudio surface the SFX layer needs. The real
 * `AudioContext` satisfies this; headless tests inject a recording stub.
 */
export interface AudioContextLike {
  createOscillator(): {
    type: string;
    frequency: { setValueAtTime(value: number, when: number): void; exponentialRampToValueAtTime(value: number, when: number): void };
    connect(node: unknown): void;
    start(when?: number): void;
    stop(when?: number): void;
  };
  createGain(): {
    gain: { setValueAtTime(value: number, when: number): void; exponentialRampToValueAtTime(value: number, when: number): void };
    connect(node: unknown): void;
  };
  /** Audio destination node (real contexts expose `destination`). */
  destination?: unknown;
  currentTime: number;
}

export interface Sfx {
  /** Plays the sound for one sim event (no-op for unmapped events). */
  play(event: GameEvent): void;
  /** Drains an event queue, playing each event once. */
  playAll(events: readonly GameEvent[]): void;
  /** Number of sounds played so far (headless event-count assertions). */
  playCount(): number;
}

export interface SfxOptions {
  /** Audio context factory; called lazily on the first sound. */
  createContext: () => AudioContextLike | null;
  /** Master volume 0..1 (default 0.5). */
  volume?: number;
}

/**
 * Creates oscillator-based SFX. Every sound is a short oscillator blip with
 * an exponential frequency sweep and gain envelope — no asset files, no
 * decoding, no network. The context is created lazily so headless use never
 * touches WebAudio.
 */
export function createSfx(options: SfxOptions): Sfx {
  const volume = options.volume ?? 0.5;
  let ctx: AudioContextLike | null = null;
  let played = 0;

  function blip(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gain: number,
  ): void {
    if (ctx === null) ctx = options.createContext();
    if (ctx === null) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t0 + duration);
    amp.gain.setValueAtTime(gain * volume, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(amp);
    amp.connect(ctx.destination ?? null);
    osc.start(t0);
    osc.stop(t0 + duration);
    played += 1;
  }

  return {
    play(event): void {
      switch (event.type) {
        case 'polarityFlipped':
          // Rising sweep; north blips higher than south.
          blip(
            event.polarity === 1 ? 320 : 220,
            event.polarity === 1 ? 720 : 440,
            0.12,
            'square',
            0.35,
          );
          break;
        case 'flipRejected':
          blip(160, 90, 0.08, 'sawtooth', 0.2);
          break;
        case 'tileShattered':
          blip(520, 180, 0.1, 'triangle', 0.4);
          break;
        case 'tileCollected':
          blip(660, 990, 0.09, 'sine', 0.35);
          break;
        case 'gatePassed':
          blip(440, 880, 0.14, 'sine', 0.4);
          break;
        case 'gateFailed':
          blip(200, 60, 0.2, 'sawtooth', 0.5);
          break;
        case 'died':
          blip(300, 40, 0.5, 'sawtooth', 0.5);
          break;
        case 'bestScoreUpdated':
          blip(880, 1320, 0.2, 'sine', 0.4);
          break;
        default:
          // flip, flipRejected handled above; tileSpawned/runStarted are silent.
          break;
      }
    },
    playAll(events): void {
      for (const ev of events) this.play(ev);
    },
    playCount(): number {
      return played;
    },
  };
}
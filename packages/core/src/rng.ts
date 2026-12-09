/**
 * Deterministic seeded RNG (mulberry32).
 *
 * Pure integer/float arithmetic — no Math.random anywhere in the core —
 * so a given seed always yields the same stream on any machine.
 */

export interface Rng {
  /** Next float in [0, 1). */
  next(): number;
  /** Next integer in [0, maxExclusive). */
  nextInt(maxExclusive: number): number;
  /** Next float in [min, max). */
  range(min: number, max: number): number;
  /** Pick a uniformly random element; throws on an empty array. */
  pick<T>(items: readonly T[]): T;
  /** Current internal state (for hashing/replay diagnostics). */
  readonly state: number;
}

/**
 * Creates a mulberry32 generator seeded with a 32-bit integer.
 * Non-integer or out-of-range seeds are folded into uint32 space so the
 * generator is always well-defined.
 */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;

  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    nextInt(maxExclusive: number): number {
      if (!Number.isFinite(maxExclusive) || maxExclusive <= 0) {
        throw new RangeError('nextInt requires a positive finite bound');
      }
      return Math.floor(next() * maxExclusive);
    },
    range(min: number, max: number): number {
      return min + next() * (max - min);
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) {
        throw new RangeError('pick requires a non-empty array');
      }
      return items[Math.floor(next() * items.length)] as T;
    },
    get state(): number {
      return a;
    },
  };
}
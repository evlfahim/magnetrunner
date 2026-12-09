/**
 * Fixed-timestep accumulator loop.
 *
 * `advance(realDt)` feeds wall-clock seconds into the loop and runs the
 * simulation callback an integer number of fixed steps, carrying the
 * remainder forward. This is what makes the simulation deterministic:
 * the same sequence of realDt values always produces the same tick count
 * and therefore the same state.
 */

export interface FixedTimestep {
  /** Feed elapsed seconds; returns how many fixed ticks ran. */
  advance(realDtSeconds: number): number;
  /** Total fixed ticks executed so far. */
  readonly ticks: number;
  /** Unconsumed time carried in the accumulator. */
  readonly accumulator: number;
}

export function createFixedTimestep(
  fixedDt: number,
  onTick: () => void,
): FixedTimestep {
  if (!Number.isFinite(fixedDt) || fixedDt <= 0) {
    throw new RangeError('fixedDt must be a positive finite number');
  }

  let accumulator = 0;
  let ticks = 0;

  return {
    advance(realDtSeconds: number): number {
      if (!Number.isFinite(realDtSeconds) || realDtSeconds < 0) {
        throw new RangeError('realDtSeconds must be a non-negative finite number');
      }
      // Clamp pathological frame gaps (tab switch, debugger pause) so the
      // sim never explodes; 250ms is ~15 ticks at 60Hz.
      const dt = Math.min(realDtSeconds, 0.25);
      accumulator += dt;
      let ran = 0;
      while (accumulator >= fixedDt) {
        accumulator -= fixedDt;
        onTick();
        ran += 1;
      }
      ticks += ran;
      return ran;
    },
    get ticks(): number {
      return ticks;
    },
    get accumulator(): number {
      return accumulator;
    },
  };
}
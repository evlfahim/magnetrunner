/**
 * Daily-seed mode (step 13).
 *
 * The daily seed is a pure function of the calendar date (UTC), so every
 * player worldwide gets the same world on the same day, and the mode is
 * fully deterministic and testable without a clock.
 */

/**
 * Derives a 32-bit seed from a UTC calendar date via a small FNV-1a-style
 * hash. Pure integer arithmetic — no Date, no Math.random — so callers
 * control what "today" means (and tests stay deterministic).
 */
export function dailySeed(year: number, month: number, day: number): number {
  // Validate the calendar date so a bad input can never silently produce a
  // seed (e.g. month 13 would otherwise hash into a valid-looking number).
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1
  ) {
    throw new RangeError('dailySeed requires an integer year, month 1..12, day >= 1');
  }
  const daysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const maxDay = month === 2 && isLeap ? 29 : daysInMonth;
  if (day > maxDay) {
    throw new RangeError(`day ${day} is out of range for ${year}-${month}`);
  }

  // FNV-1a 32-bit over the packed date components.
  let hash = 0x811c9dc5;
  for (const part of [year, month, day]) {
    let value = part;
    for (let i = 0; i < 4; i++) {
      hash ^= value & 0xff;
      hash = Math.imul(hash, 0x01000193);
      value >>>= 8;
    }
  }
  return hash >>> 0;
}

/**
 * The daily seed for a Date, interpreted in UTC. This is the only place
 * the core touches a clock; the simulation itself never does.
 */
export function dailySeedForDate(date: Date): number {
  return dailySeed(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}
/**
 * Storage adapter interface (step 10).
 *
 * The core never touches localStorage (or any other concrete store)
 * directly: persistence of the best score goes through this interface, so
 * the DOM-free core stays testable with an in-memory adapter and the web
 * shell can plug in a localStorage-backed one without changing core logic.
 */

/** Key used for the persisted best score. */
export const BEST_SCORE_KEY = 'magnetrunner.bestScore';

/**
 * Minimal key/value persistence contract. Implementations must be
 * synchronous and side-effect free apart from their own store.
 */
export interface StorageAdapter {
  /** Reads a string value; returns null when the key is absent. */
  get(key: string): string | null;
  /** Writes a string value, overwriting any previous one. */
  set(key: string, value: string): void;
}

/**
 * In-memory adapter for tests and headless runs. Not exported from the
 * core entry point on purpose: production code should inject a real
 * adapter, while tests construct this one directly.
 */
export function createMemoryStorage(): StorageAdapter & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get(key: string): string | null {
      return data.has(key) ? (data.get(key) as string) : null;
    },
    set(key: string, value: string): void {
      data.set(key, value);
    },
  };
}
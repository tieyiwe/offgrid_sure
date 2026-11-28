/**
 * Tiny JSON store on top of localStorage for personal data that must stay on the device
 * (emergency card, contacts, home, trail, settings). Every access is guarded: private
 * windows or blocked storage just mean nothing persists, never a crash (SPEC §8).
 * The native build (Phase 3) moves these into on-device SQLite behind the same functions.
 */
export function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`offgridsure.${key}`);
    return raw ? ({ ...fallback, ...JSON.parse(raw) } as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(`offgridsure.${key}`, JSON.stringify(value));
  } catch {
    /* storage unavailable or full */
  }
}

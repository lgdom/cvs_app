/**
 * Caché local aislada por usuario para resistencia a caídas de red.
 * Ningún usuario ve ni sobrescribe los datos de otro.
 */

export function readUserCache<T>(userId: number | undefined, key: string): T | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(`cvs_u${userId}_${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeUserCache<T>(userId: number | undefined, key: string, value: T): void {
  if (!userId) return;
  try {
    localStorage.setItem(`cvs_u${userId}_${key}`, JSON.stringify(value));
  } catch {
    // quota exceeded
  }
}

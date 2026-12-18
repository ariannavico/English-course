/**
 * What she has already learned, kept on her own device.
 *
 * Only ids are stored, and only here: the selection stays pure and is handed
 * this list, so the choosing can be tested without a browser in the room.
 */

const KEY = "daily-words-learned";

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // a browser with storage switched off is not a crash
  }
}

export function learnedIds(): string[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function isLearned(id: string): boolean {
  return learnedIds().includes(id);
}

/** Mark one word learned, or take the mark back. Returns the whole list. */
export function setLearned(id: string, learned: boolean): string[] {
  const current = new Set(learnedIds());
  if (learned) current.add(id);
  else current.delete(id);
  const next = [...current];
  const store = storage();
  try {
    store?.setItem(KEY, JSON.stringify(next));
  } catch {
    // Out of room, or private browsing: the day still works, it just forgets.
  }
  return next;
}

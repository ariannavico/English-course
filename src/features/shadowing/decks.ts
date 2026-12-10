/**
 * Storage for shadowing decks. Goes through the StorageService abstraction like
 * every other service, so the texts a learner pastes ride along with the rest
 * of their profile (per-user namespace, cloud sync when signed in).
 */

import { storage } from "@/services/storage/LocalStorageService";
import { STORAGE_KEYS, type StorageService } from "@/services/storage/StorageService";
import { segment } from "./segment";
import { CLEARED_AT, type DeckProgress, type ShadowDeck, type ShadowStore } from "./types";

/** A fresh store every time — a shared literal would be mutated by `add`. */
function emptyStore(): ShadowStore {
  return { decks: [], progress: {} };
}

function emptyProgress(): DeckProgress {
  return { index: 0, best: {}, attempts: 0, updatedAt: Date.now() };
}

export class ShadowDeckService {
  constructor(private storage: StorageService) {}

  private read(): ShadowStore {
    const raw = this.storage.get<ShadowStore>(STORAGE_KEYS.shadowDecks);
    if (!raw || !Array.isArray(raw.decks)) return emptyStore();
    return { decks: raw.decks, progress: raw.progress ?? {} };
  }

  private write(store: ShadowStore): void {
    this.storage.set(STORAGE_KEYS.shadowDecks, store);
  }

  /** Newest first — the text you just pasted is the one you want to open. */
  list(): ShadowDeck[] {
    return [...this.read().decks].sort((a, b) => b.createdAt - a.createdAt);
  }

  get(id: string): ShadowDeck | undefined {
    return this.read().decks.find((d) => d.id === id);
  }

  /** Split a text and save it. Returns the deck, or null if nothing speakable. */
  add(input: { title: string; text: string; source?: string }): ShadowDeck | null {
    const lines = segment(input.text);
    if (lines.length === 0) return null;

    const deck: ShadowDeck = {
      id: `sd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      title: input.title.trim() || `Testo del ${new Date().toLocaleDateString("it-IT")}`,
      source: input.source?.trim() || undefined,
      text: input.text,
      lines,
      createdAt: Date.now(),
    };
    const store = this.read();
    store.decks.push(deck);
    store.progress[deck.id] = emptyProgress();
    this.write(store);
    return deck;
  }

  remove(id: string): void {
    const store = this.read();
    store.decks = store.decks.filter((d) => d.id !== id);
    delete store.progress[id];
    this.write(store);
  }

  progressOf(id: string): DeckProgress {
    return this.read().progress[id] ?? emptyProgress();
  }

  /** Record one attempt on a line, keeping only the learner's best accuracy. */
  recordAttempt(deckId: string, lineIndex: number, accuracy: number): DeckProgress {
    const store = this.read();
    const current = store.progress[deckId] ?? emptyProgress();
    const best = { ...current.best };
    if (accuracy > (best[lineIndex] ?? 0)) best[lineIndex] = accuracy;

    const next: DeckProgress = {
      ...current,
      best,
      attempts: current.attempts + 1,
      updatedAt: Date.now(),
    };
    store.progress[deckId] = next;
    this.write(store);
    return next;
  }

  /** Remember where to pick the deck up next time. */
  setIndex(deckId: string, index: number): void {
    const store = this.read();
    const current = store.progress[deckId] ?? emptyProgress();
    store.progress[deckId] = { ...current, index, updatedAt: Date.now() };
    this.write(store);
  }

  /** Start the deck over: the best scores stay as a record of past work. */
  restart(deckId: string): void {
    this.setIndex(deckId, 0);
  }
}

/* ------------------------------ pure helpers ------------------------------ */

/** How many of a deck's lines have been said back cleanly at least once. */
export function clearedCount(progress: DeckProgress): number {
  return Object.values(progress.best).filter((a) => a >= CLEARED_AT).length;
}

/** 0–100, for the progress bar on a deck card. */
export function deckPercent(deck: ShadowDeck, progress: DeckProgress): number {
  if (deck.lines.length === 0) return 0;
  return Math.round((clearedCount(progress) / deck.lines.length) * 100);
}

/**
 * The lines still worth working on: never cleared, weakest first. Used by
 * "ripassa le frasi difficili" at the end of a run.
 */
export function weakLines(deck: ShadowDeck, progress: DeckProgress): number[] {
  return deck.lines
    .map((_, index) => index)
    .filter((index) => (progress.best[index] ?? 0) < CLEARED_AT)
    .sort((a, b) => (progress.best[a] ?? 0) - (progress.best[b] ?? 0));
}

/**
 * The app-wide instance. Built here rather than in the services composition
 * root so the dependency runs feature → service, never the other way round.
 */
export const shadowDeckService = new ShadowDeckService(storage);

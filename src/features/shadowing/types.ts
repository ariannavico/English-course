/**
 * Shadowing: the learner brings their own English — a text, a transcript, the
 * lyrics of a song — and works through it line by line, hearing each line and
 * saying it back. A "deck" is one such text, kept so it can be resumed and
 * repeated over days.
 */

export interface ShadowDeck {
  id: string;
  title: string;
  /** Where it came from, free text: a URL, "canzone", the name of a podcast. */
  source?: string;
  /** The text as pasted, so the lines can be rebuilt if segmentation changes. */
  text: string;
  /** The repeatable chunks, in order. */
  lines: string[];
  createdAt: number;
}

export interface DeckProgress {
  /** The line to start on next time. */
  index: number;
  /** Best accuracy (0–1) reached on each line, keyed by line index. */
  best: Record<number, number>;
  /** How many attempts have been recorded in total. */
  attempts: number;
  updatedAt: number;
}

export interface ShadowStore {
  decks: ShadowDeck[];
  progress: Record<string, DeckProgress>;
}

/** A line counts as cleared once it has been said back almost entirely. */
export const CLEARED_AT = 0.9;

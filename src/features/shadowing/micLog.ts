import { speechService } from "@/services/speech/SpeechService";
import { storage } from "@/services/storage/LocalStorageService";
import { STORAGE_KEYS } from "@/services/storage/StorageService";

/**
 * What one hands-free run did to the microphone.
 *
 * It exists because the failures that matter happen on a phone, in a car, with
 * nobody able to look at a console — and because being told "it doesn't hear
 * me" is not enough to fix anything. This travels with the rest of her data,
 * so a run done on the phone can be read later on anything else she signs in
 * on.
 */
export interface MicRun {
  /** When the run ended, ISO. */
  at: string;
  device: string;
  /** Lines the run got through. */
  lines: number;
  /** Microphone sessions opened during the run. */
  sessions: number;
  /** Of those, the ones that closed without hearing a single word. */
  empty: number;
  /** The browser's own word for why recognition stopped. The whole diagnosis. */
  lastError: string | null;
  /** The last thing recognition did manage to hear, if any. */
  lastHeard: string | null;
  /** Whether the voice actually spoke during the run. */
  spoke: boolean;
}

/** Runs kept. Enough to see a pattern, few enough to stay small in her data. */
export const MIC_LOG_LIMIT = 20;

/** Newest first, capped. Pure, so the capping can be stated in a test. */
export function withRun(runs: MicRun[], run: MicRun): MicRun[] {
  return [run, ...runs].slice(0, MIC_LOG_LIMIT);
}

/** A snapshot to subtract from, so a run reports ITS OWN counts, not all time. */
export function snapshot(): { sessions: number; empty: number } {
  const d = speechService.diagnostics();
  return { sessions: d.recognition.sessions, empty: d.recognition.emptySessions };
}

export function readRuns(): MicRun[] {
  return storage.get<MicRun[]>(STORAGE_KEYS.micLog) ?? [];
}

/** Close a run and keep it. Writing through `storage` is what syncs it. */
export function recordRun(before: { sessions: number; empty: number }, lines: number): void {
  const d = speechService.diagnostics();
  const run: MicRun = {
    at: new Date().toISOString(),
    device: typeof navigator === "undefined" ? "—" : navigator.userAgent,
    lines,
    sessions: d.recognition.sessions - before.sessions,
    empty: d.recognition.emptySessions - before.empty,
    lastError: d.recognition.lastError,
    lastHeard: d.recognition.lastHeard,
    spoke: d.lastEvent === "start" || d.lastEvent === "end",
  };
  storage.set(STORAGE_KEYS.micLog, withRun(readRuns(), run));
}

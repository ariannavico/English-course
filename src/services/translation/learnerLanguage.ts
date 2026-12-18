/**
 * The one place that knows what language the learner thinks in.
 *
 * Everything English in this app is the SUBJECT — the thing being learned —
 * and it stays English for everyone. What changes from person to person is
 * the language a translation should come back in. Keeping that in a single
 * place is what makes the app re-creatable for someone whose own language is
 * Spanish, or for an Italian learning Spanish, instead of a rewrite.
 *
 * Pure except for the stored choice; no DOM, no network.
 */

import { storage } from "@/services/storage/LocalStorageService";

export interface Language {
  /** The two-letter code the translator wants, e.g. "it". */
  code: string;
  /** Its name in its own language, for a menu that explains itself. */
  name: string;
}

/** The languages a translation can come back in today. */
export const LANGUAGES: Language[] = [
  { code: "it", name: "Italiano" },
  { code: "es", name: "Español" },
  { code: "fr", name: "Français" },
  { code: "de", name: "Deutsch" },
  { code: "pt", name: "Português" },
  { code: "nl", name: "Nederlands" },
  { code: "pl", name: "Polski" },
  { code: "ro", name: "Română" },
];

const KEY = "learner-language";
/** Italian, because that is whose app this is until someone says otherwise. */
const FALLBACK = "it";

export function knownLanguage(code: string): boolean {
  return LANGUAGES.some((l) => l.code === code);
}

/**
 * Her choice, or the browser's own language when it is one we offer, or
 * Italian. A first visit from Madrid should not have to go hunting in
 * settings to be understood.
 */
export function learnerLanguage(): string {
  const saved = storage.get<string>(KEY);
  if (saved && knownLanguage(saved)) return saved;
  const fromBrowser = typeof navigator === "undefined" ? "" : (navigator.language ?? "");
  const code = fromBrowser.slice(0, 2).toLowerCase();
  return knownLanguage(code) ? code : FALLBACK;
}

export function setLearnerLanguage(code: string): void {
  if (!knownLanguage(code)) return;
  storage.set(KEY, code);
}

export function languageName(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.name ?? code;
}

/** What MyMemory wants: English in, her language out. */
export function langPair(code: string = learnerLanguage()): string {
  return `en|${knownLanguage(code) ? code : FALLBACK}`;
}

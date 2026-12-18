/**
 * Sentence translation, the one part of this app that leaves the device.
 * Shared: the shadowing trainer and the lexical sections both use it.
 *
 * The built-in word list explains words it knows and nothing else, which is no
 * help exactly when help is needed — an unknown word like "soaked" is the one
 * missing from the dictionary. So a line can be sent to MyMemory, a free
 * translation service that needs no key and no account.
 *
 * Three rules hold here, because this is the only outbound traffic in an
 * otherwise offline app:
 *   · nothing is sent until the learner has agreed, once, in the interface;
 *   · nothing is sent on its own — only when they ask for that line;
 *   · nothing personal is ever attached. MyMemory raises the daily allowance
 *     for requests carrying an email address; we do not send one.
 * Every translation is kept on the device, so a line already looked up costs
 * nothing and still works offline.
 */

import { storage } from "@/services/storage/LocalStorageService";
import { langPair, learnerLanguage } from "./learnerLanguage";
import { STORAGE_KEYS } from "@/services/storage/StorageService";

const ENDPOINT = "https://api.mymemory.translated.net/get";

/** The service's name, shown wherever a translation of its is displayed. */
export const TRANSLATOR_NAME = "MyMemory";

/** Keep the device copy from growing without end. */
const CACHE_LIMIT = 400;

export type TranslateFailure = "offline" | "quota" | "failed";

export type TranslateResult =
  | { ok: true; text: string; fromCache: boolean }
  | { ok: false; reason: TranslateFailure };

interface TranslationStore {
  consent: boolean;
  cache: Record<string, string>;
  /** The day the free allowance ran out, as YYYY-MM-DD. */
  quotaDay?: string;
}

function read(): TranslationStore {
  const raw = storage.get<TranslationStore>(STORAGE_KEYS.translations);
  return { consent: raw?.consent === true, cache: raw?.cache ?? {}, quotaDay: raw?.quotaDay };
}

/** Local date, not UTC: the learner's "today" is the one that matters. */
export function today(now: Date = new Date()): string {
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Has the free allowance already run out today? Once it has, there is nothing
 * to gain by asking again and again — the app says so instead, and the lines
 * already on the device keep working.
 */
export function isQuotaExhausted(now?: Date): boolean {
  return read().quotaDay === today(now);
}

function rememberQuotaHit(): void {
  write({ ...read(), quotaDay: today() });
}

/** For a new day, or when the learner wants to try anyway. */
export function clearQuotaMark(): void {
  const store = read();
  delete store.quotaDay;
  write(store);
}

function write(store: TranslationStore): void {
  storage.set(STORAGE_KEYS.translations, store);
}

export function hasTranslationConsent(): boolean {
  return read().consent;
}

/** Record the learner's answer to the one-off question about the service. */
export function setTranslationConsent(consent: boolean): void {
  write({ ...read(), consent });
}

/** A line already translated, if we have it — this is what makes it offline. */
export function cachedTranslation(text: string): string | undefined {
  return read().cache[cacheKey(text)];
}

/**
 * Case and surrounding space shouldn't cause a second request — but the
 * language must, or a learner who switches would be handed yesterday's
 * Italian for her Spanish.
 */
export function cacheKey(text: string, lang: string = learnerLanguage()): string {
  return `${lang}:${text.trim().replace(/\s+/g, " ").toLowerCase()}`;
}

function remember(text: string, translation: string): void {
  const store = read();
  const cache = { ...store.cache, [cacheKey(text)]: translation };
  const keys = Object.keys(cache);
  if (keys.length > CACHE_LIMIT) {
    // Oldest insertion first — object key order is insertion order here.
    for (const old of keys.slice(0, keys.length - CACHE_LIMIT)) delete cache[old];
  }
  write({ ...store, cache });
}


interface MyMemoryResponse {
  responseStatus?: number | string;
  responseData?: { translatedText?: string };
  quotaFinished?: boolean;
}



/**
 * Turn the service's answer into our own result. Separated out so the awkward
 * cases — a quota message delivered with a 200, a body that isn't what we
 * expect — are testable without the network.
 */
export function parseResponse(body: unknown): TranslateResult {
  const data = body as MyMemoryResponse | null;
  if (!data || typeof data !== "object") return { ok: false, reason: "failed" };
  if (data.quotaFinished) return { ok: false, reason: "quota" };

  const status = Number(data.responseStatus ?? 200);
  const text = data.responseData?.translatedText?.trim();
  if (status === 429) return { ok: false, reason: "quota" };
  if (status !== 200 || !text) return { ok: false, reason: "failed" };
  // The service reports its own limits inside the translated text.
  if (/MYMEMORY WARNING|QUERY LENGTH LIMIT|USAGE LIMIT/i.test(text)) {
    return { ok: false, reason: "quota" };
  }
  return { ok: true, text, fromCache: false };
}


/**
 * Translate one line into Italian — a whole sentence, which is what this
 * service is good at. Answers from the device copy when it can, and never
 * reaches the network without consent having been given first.
 */
export async function translateLine(
  text: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TranslateResult> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, reason: "failed" };

  const known = cachedTranslation(trimmed);
  if (known) return { ok: true, text: known, fromCache: true };

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, reason: "offline" };
  }
  if (isQuotaExhausted()) return { ok: false, reason: "quota" };

  try {
    const url = `${ENDPOINT}?q=${encodeURIComponent(trimmed)}&langpair=${encodeURIComponent(langPair())}`;
    const response = await fetchImpl(url);
    if (!response.ok) {
      if (response.status !== 429) return { ok: false, reason: "failed" };
      rememberQuotaHit();
      return { ok: false, reason: "quota" };
    }
    const result = parseResponse(await response.json());
    if (result.ok) remember(trimmed, result.text);
    else if (result.reason === "quota") rememberQuotaHit();
    return result;
  } catch {
    // A refused connection and no connection look the same from here.
    return { ok: false, reason: "offline" };
  }
}

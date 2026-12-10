import type { LexItem } from "@/features/lexis/types";
import type { SectionKind } from "@/types";

/**
 * The lexical registry, loaded a section at a time.
 *
 * Holding every section's words in one module meant opening any section
 * downloaded all of them — the phrasal-verb A-Z alone is the biggest piece of
 * content in the app. Each section's words now live behind a dynamic import,
 * so a section costs only its own words, and the rest is never fetched unless
 * the learner goes there.
 *
 * Lookups stay synchronous: a caller loads what it needs first (`loadLexis`),
 * then reads it. Reading a section that was never loaded gives nothing rather
 * than an error, which is also what an unauthored unit gives.
 */

/** Which source file holds each section's words. */
const LOADERS: Record<string, () => Promise<LexItem[]>> = {
  adjectives: () => import("./adjectives").then((m) => m.adjectiveItems),
  adverbs: () => import("./adverbs").then((m) => m.adverbItems),
  vocabulary: () => import("./vocabulary").then((m) => m.vocabularyItems),
  verbs: () => import("./verbs").then((m) => m.verbItems),
  irregular: () => import("./irregular").then((m) => m.irregularItems),
  // The curated set and the A-Z reference are both phrasal verbs.
  phrasal: () =>
    Promise.all([
      import("./phrasalVerbs").then((m) => m.phrasalItems),
      import("./phrasalReference").then((m) => m.phrasalReferenceItems),
    ]).then(([curated, reference]) => [...curated, ...reference]),
};

/** Sections that have lexical content of their own. */
const LEXICAL_SECTIONS = Object.keys(LOADERS) as SectionKind[];

const byId = new Map<string, LexItem>();
const byUnit = new Map<string, LexItem[]>();
const loaded = new Map<string, Promise<void>>();

function register(items: LexItem[]): void {
  for (const item of items) {
    if (byId.has(item.id)) continue;
    byId.set(item.id, item);
    const list = byUnit.get(item.unitId);
    if (list) list.push(item);
    else byUnit.set(item.unitId, [item]);
  }
}

/**
 * Fetch one section's words, or every section's when given none. Repeat calls
 * share the first one's promise, so a section is fetched once per session.
 */
export function loadLexis(section?: SectionKind): Promise<void> {
  if (!section) return Promise.all(LEXICAL_SECTIONS.map((s) => loadLexis(s))).then(() => undefined);

  const started = loaded.get(section);
  if (started) return started;

  const loader = LOADERS[section];
  if (!loader) return Promise.resolve();

  const run = loader().then(register);
  loaded.set(section, run);
  return run;
}


export function getLexItem(id: string): LexItem | undefined {
  return byId.get(id);
}

/** The authored words for a catalog Unit (empty if not loaded or not authored). */
export function lexItemsForUnit(unitId: string): LexItem[] {
  return byUnit.get(unitId) ?? [];
}


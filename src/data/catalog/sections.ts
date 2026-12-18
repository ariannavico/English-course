import type { SectionKind } from "@/types";

/**
 * The Second-Release section registry (feat/second-release, Phase 2). The eight
 * content sections that own studiable Units, in navigation order. Display-only
 * metadata; the Units themselves live in the per-section catalog files.
 */
export interface SectionMeta {
  kind: SectionKind;
  label: string;
  blurb: string;
}

export const SECTIONS: SectionMeta[] = [
  { kind: "grammar", label: "Chapters / Grammar", blurb: "Grammar by level, A1 → C2." },
  { kind: "irregular", label: "Irregular Verbs", blurb: "Irregular verbs grouped by pattern." },
  { kind: "verbs", label: "Verbs", blurb: "Verbs by meaning, growing harder." },
  { kind: "phrasal", label: "Phrasal Verbs", blurb: "Phrasal verbs by level and family." },
  { kind: "vocabulary", label: "Vocabulary", blurb: "Vocabulary in themed units." },
  { kind: "adjectives", label: "Adjectives", blurb: "Adjectives by theme and job." },
  { kind: "adverbs", label: "Adverbs", blurb: "Adverbs by type." },
  { kind: "connectors", label: "Connectors", blurb: "Connectors by function, for writing." },
];

export const SECTION_LABEL: Record<SectionKind, string> = Object.fromEntries(
  SECTIONS.map((s) => [s.kind, s.label]),
) as Record<SectionKind, string>;

import { describe, expect, it } from "vitest";
import {
  dayKey,
  phrasalPool,
  pickDaily,
  nextSpare,
  softenCaps,
  tidySentence,
  wordPool,
  type DailyWord,
} from "../features/daily/dailyWords";

const phrasal: DailyWord[] = Array.from({ length: 10 }, (_, i) => ({
  id: `phrasal:p${i}`,
  word: `take ${i}`,
  kind: "phrasal",
  it: `senso ${i}`,
  example: `He takes ${i}.`,
}));

const words: DailyWord[] = Array.from({ length: 10 }, (_, i) => ({
  id: `word:w${i}`,
  word: `word${i}`,
  kind: "word",
  it: `parola ${i}`,
  example: `A word${i} a day.`,
}));

describe("five a day — the same five all day, new ones tomorrow", () => {
  it("gives five, three of them phrasal verbs", () => {
    const { words: picked } = pickDaily({ day: "2026-12-18", phrasal, words });
    expect(picked).toHaveLength(5);
    expect(picked.filter((w) => w.kind === "phrasal")).toHaveLength(3);
    expect(picked.filter((w) => w.kind === "word")).toHaveLength(2);
  });

  it("gives the same five however often she opens it", () => {
    const once = pickDaily({ day: "2026-12-18", phrasal, words });
    const twice = pickDaily({ day: "2026-12-18", phrasal, words });
    expect(twice.words.map((w) => w.id)).toEqual(once.words.map((w) => w.id));
  });

  it("gives a different five tomorrow", () => {
    const today = pickDaily({ day: "2026-12-18", phrasal, words });
    const tomorrow = pickDaily({ day: "2026-12-19", phrasal, words });
    expect(tomorrow.words.map((w) => w.id)).not.toEqual(today.words.map((w) => w.id));
  });

  it("does not teach again what she has already learned", () => {
    const learned = phrasal.slice(0, 5).map((w) => w.id);
    const { words: picked } = pickDaily({ day: "2026-12-18", phrasal, words, learned });
    for (const w of picked) expect(learned).not.toContain(w.id);
  });

  it("still gives five when she has learned nearly everything", () => {
    const learned = [...phrasal, ...words].slice(0, 18).map((w) => w.id);
    const { words: picked } = pickDaily({ day: "2026-12-18", phrasal, words, learned });
    // A short day would quietly punish her for getting on with it.
    expect(picked).toHaveLength(5);
  });

  it("can be asked for a different mix", () => {
    const { words: picked } = pickDaily({
      day: "2026-12-18",
      phrasal,
      words,
      phrasalCount: 2,
      wordCount: 3,
    });
    expect(picked.filter((w) => w.kind === "phrasal")).toHaveLength(2);
  });
});

describe("five a day — the words themselves", () => {
  it("stops the reference shouting the phrasal verb at her", () => {
    expect(softenCaps("He TAKES AFTER his mother.")).toBe("He takes after his mother.");
  });

  it("leaves a single capital alone, since that is just a word starting a sentence", () => {
    expect(softenCaps("I went out.")).toBe("I went out.");
  });

  it("offers only phrasal verbs it can explain in Italian", () => {
    const pool = phrasalPool();
    expect(pool.length).toBeGreaterThan(300);
    for (const w of pool.slice(0, 50)) {
      expect(w.it.trim()).not.toBe("");
      expect(w.example.trim()).not.toBe("");
    }
  });

  it("draws ordinary words from the whole studied lexicon, not a handful", () => {
    const pool = wordPool();
    // A year of mornings is 730 words; the pool has to be worth the habit.
    expect(pool.length).toBeGreaterThan(500);
    for (const w of pool) {
      expect(w.word.trim()).not.toBe("");
      expect(w.it.trim()).not.toBe("");
      expect(w.example.trim()).not.toBe("");
    }
  });

  it("keeps the hand-written Italian sentence where we have one", () => {
    expect(wordPool().some((w) => w.exampleIt)).toBe(true);
  });

  it("never offers the same word twice in one pool", () => {
    const ids = wordPool().map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("reads the day from her own calendar, not from UTC", () => {
    expect(dayKey(new Date(2026, 11, 18, 0, 30))).toBe("2026-12-18");
  });
});


describe("five a day — spending five slots where they pay", () => {
  it("teaches the everyday phrasal verbs before the rare ones", () => {
    const common: DailyWord[] = Array.from({ length: 4 }, (_, i) => ({
      id: `phrasal:common${i}`,
      word: `give up ${i}`,
      kind: "phrasal",
      it: "arrendersi",
      example: "Don't give up.",
      tier: 1,
    }));
    const rare: DailyWord[] = Array.from({ length: 20 }, (_, i) => ({
      id: `phrasal:rare${i}`,
      word: `rack out ${i}`,
      kind: "phrasal",
      it: "dormire",
      example: "I'm going to rack out.",
      tier: 2,
    }));
    const { words: picked } = pickDaily({
      day: "2026-12-18",
      phrasal: [...rare, ...common],
      words: [],
      wordCount: 0,
    });
    for (const w of picked) expect(w.tier).toBe(1);
  });

  it("falls back to the wider reference once the common ones are known", () => {
    const common: DailyWord[] = [
      { id: "phrasal:c1", word: "give up", kind: "phrasal", it: "arrendersi", example: "x", tier: 1 },
    ];
    const rare: DailyWord[] = Array.from({ length: 10 }, (_, i) => ({
      id: `phrasal:r${i}`,
      word: `rare ${i}`,
      kind: "phrasal",
      it: "raro",
      example: "x",
      tier: 2,
    }));
    const { words: picked } = pickDaily({
      day: "2026-12-18",
      phrasal: [...common, ...rare],
      words: [],
      wordCount: 0,
      learned: ["phrasal:c1"],
    });
    expect(picked).toHaveLength(3);
    for (const w of picked) expect(w.id).not.toBe("phrasal:c1");
  });

  it("marks the curated phrasal verbs as the everyday ones", () => {
    const pool = phrasalPool();
    const everyday = pool.filter((w) => w.tier === 1);
    expect(everyday.length).toBeGreaterThan(30);
    expect(everyday.some((w) => w.word === "give up" || w.word === "take off")).toBe(true);
  });

  it("heals the printed source's broken dash", () => {
    expect(tidySentence("I'm tired- I'm going to rest.")).toBe("I'm tired — I'm going to rest.");
  });

  it("leaves a real hyphenated word alone", () => {
    expect(tidySentence("a well-known writer")).toBe("a well-known writer");
  });
});

describe("five a day — “questa la so già”", () => {
  const pool: DailyWord[] = Array.from({ length: 8 }, (_, i) => ({
    id: `phrasal:p${i}`,
    word: `phrase ${i}`,
    kind: "phrasal",
    it: `senso ${i}`,
    example: "x",
    tier: 1,
  }));

  it("hands back a word she has not got in front of her", () => {
    const onScreen = pool.slice(0, 3).map((w) => w.id);
    const spare = nextSpare({ day: "2026-12-18", pool, salt: "phrasal", away: onScreen });
    expect(spare).not.toBeNull();
    expect(onScreen).not.toContain(spare?.id);
  });

  it("never hands back one she already knows", () => {
    const known = pool.slice(0, 6).map((w) => w.id);
    const spare = nextSpare({ day: "2026-12-18", pool, salt: "phrasal", away: known });
    expect(known).not.toContain(spare?.id);
  });

  it("says plainly when there is nothing left to offer", () => {
    const all = pool.map((w) => w.id);
    expect(nextSpare({ day: "2026-12-18", pool, salt: "phrasal", away: all })).toBeNull();
  });

  it("offers an everyday one before a rare one, as the day's list does", () => {
    const mixed: DailyWord[] = [
      { id: "phrasal:rare", word: "rack out", kind: "phrasal", it: "dormire", example: "x", tier: 2 },
      { id: "phrasal:common", word: "give up", kind: "phrasal", it: "arrendersi", example: "x", tier: 1 },
    ];
    const spare = nextSpare({ day: "2026-12-18", pool: mixed, salt: "phrasal", away: [] });
    expect(spare?.id).toBe("phrasal:common");
  });

  it("keeps the day's order, so the swap is not a reroll of everything", () => {
    const first = nextSpare({ day: "2026-12-18", pool, salt: "phrasal", away: [] });
    const again = nextSpare({ day: "2026-12-18", pool, salt: "phrasal", away: [] });
    expect(again?.id).toBe(first?.id);
  });
});

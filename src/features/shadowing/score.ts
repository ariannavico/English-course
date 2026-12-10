/**
 * Compares what the learner said with the line they were meant to repeat, word
 * by word. Speech recognition gives us plain text, so the comparison has to be
 * forgiving about spelling of the same sound: punctuation, casing, digits
 * ("7" vs "seven") and contractions ("dont" vs "don't") are all levelled out
 * before matching. Pure — no DOM, no speech API.
 */

const NUMBER_WORDS: Record<string, string> = {
  "0": "zero",
  "1": "one",
  "2": "two",
  "3": "three",
  "4": "four",
  "5": "five",
  "6": "six",
  "7": "seven",
  "8": "eight",
  "9": "nine",
  "10": "ten",
  "11": "eleven",
  "12": "twelve",
  "13": "thirteen",
  "14": "fourteen",
  "15": "fifteen",
  "16": "sixteen",
  "17": "seventeen",
  "18": "eighteen",
  "19": "nineteen",
  "20": "twenty",
  "30": "thirty",
  "40": "forty",
  "50": "fifty",
  "60": "sixty",
  "70": "seventy",
  "80": "eighty",
  "90": "ninety",
  "100": "hundred",
  "1000": "thousand",
};

/**
 * Words written as they are sung or spoken, with a sound dropped. Recognition
 * spells them out in full, so a learner who says them correctly would other-
 * wise be marked wrong on every line of a song.
 */
const ELIDED: Record<string, string> = {
  "'em": "them",
  "'cause": "because",
  "cos": "because",
  "'til": "until",
  "'round": "around",
  "ol'": "old",
  "y'all": "you all",
};

/** "nothin'" is "nothing": the apostrophe stands for the dropped g. */
function expand(word: string): string {
  const known = ELIDED[word];
  if (known) return known;
  return /[a-z]in'$/.test(word) ? `${word.slice(0, -1)}g` : word;
}

/** The comparable form of one word: no punctuation, no case, digits spelled out. */
export function canon(word: string): string {
  const kept = word
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9']/g, "");
  const bare = expand(kept).replace(/^'+|'+$/g, "");
  if (NUMBER_WORDS[bare]) return NUMBER_WORDS[bare];
  // "don't" and "dont" are the same attempt; so are "o'clock" and "oclock".
  return bare.replace(/'/g, "");
}

/** Split a line into display words, keeping the original spelling for the UI. */
export function words(text: string): string[] {
  return text.split(/\s+/).filter((w) => canon(w).length > 0);
}

export type WordStatus = "hit" | "missed";

export interface ScoredWord {
  /** The word as written in the target line, punctuation included. */
  text: string;
  status: WordStatus;
}

export interface LineScore {
  /** Every target word, in order, marked hit or missed. */
  target: ScoredWord[];
  /** Words heard that aren't in the target, in the order they were said. */
  extra: string[];
  /** Share of the target words that were said, 0–1. */
  accuracy: number;
  verdict: Verdict;
}

export type Verdict = "great" | "close" | "again";

/** Thresholds chosen so a single slipped article still counts as a good take. */
export function verdictFor(accuracy: number): Verdict {
  if (accuracy >= 0.9) return "great";
  if (accuracy >= 0.55) return "close";
  return "again";
}

/**
 * Longest common subsequence over the canonical words, so a missing or added
 * word shifts nothing after it: the rest of the line still matches in order.
 * Returns, for each side, whether that position took part in the match.
 */
function alignLCS(a: readonly string[], b: readonly string[]): { aHit: boolean[]; bHit: boolean[] } {
  const n = a.length;
  const m = b.length;
  // table[i][j] = LCS length of a[i..] and b[j..]
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const aHit = new Array<boolean>(n).fill(false);
  const bHit = new Array<boolean>(m).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      aHit[i] = true;
      bHit[j] = true;
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return { aHit, bHit };
}

/**
 * Score one attempt. `target` is the line to repeat, `heard` the recogniser's
 * transcript. An empty transcript scores zero rather than throwing, so the UI
 * can show "non ho sentito nulla" through the same path.
 */
export function scoreAttempt(target: string, heard: string): LineScore {
  const targetWords = words(target);
  const heardWords = words(heard);
  const { aHit, bHit } = alignLCS(targetWords.map(canon), heardWords.map(canon));

  const scored: ScoredWord[] = targetWords.map((text, idx) => ({
    text,
    status: aHit[idx] ? "hit" : "missed",
  }));
  const extra = heardWords.filter((_, idx) => !bHit[idx]);
  const hits = aHit.filter(Boolean).length;
  const accuracy = targetWords.length === 0 ? 0 : hits / targetWords.length;

  return { target: scored, extra, accuracy, verdict: verdictFor(accuracy) };
}

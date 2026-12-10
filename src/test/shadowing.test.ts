import { describe, expect, it } from "vitest";
import { estimateMinutes, segment } from "@/features/shadowing/segment";
import { canon, scoreAttempt, verdictFor, words } from "@/features/shadowing/score";
import {
  ShadowDeckService,
  clearedCount,
  deckPercent,
  weakLines,
} from "@/features/shadowing/decks";

describe("shadowing · segment", () => {
  it("splits prose into sentences", () => {
    expect(segment("I got up early. Then I had breakfast! Was it worth it?")).toEqual([
      "I got up early.",
      "Then I had breakfast!",
      "Was it worth it?",
    ]);
  });

  it("does not break on abbreviations or initials", () => {
    expect(segment("Dr. Smith met J. R. Hall at 9. They talked for an hour.")).toEqual([
      "Dr. Smith met J. R. Hall at 9.",
      "They talked for an hour.",
    ]);
  });

  it("keeps lyrics line by line and drops section markers", () => {
    const lyrics = "[Chorus]\nI can see clearly now\nthe rain has gone\n\n(Verse 2)\nIt's gonna be a bright day";
    expect(segment(lyrics)).toEqual([
      "I can see clearly now",
      "the rain has gone",
      "It's gonna be a bright day",
    ]);
  });

  it("strips transcript timestamps and speaker labels", () => {
    const transcript = "00:12 So here is the thing.\n[00:01:30] ANNA: I disagree with that.";
    expect(segment(transcript)).toEqual(["So here is the thing.", "I disagree with that."]);
  });

  it("breaks an over-long sentence at a natural pause", () => {
    const long =
      "When I finally got to the station the train had already left, so I waited for almost an hour in the cold before another one arrived.";
    const chunks = segment(long, { maxChars: 80 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(Math.max(...chunks.map((c) => c.length))).toBeLessThanOrEqual(80);
    expect(chunks.join(" ")).toBe(long);
  });

  it("merges a fragment into a line still in mid-sentence", () => {
    expect(segment("The sky was grey\nand cold.")).toEqual(["The sky was grey and cold."]);
  });

  it("leaves a short utterance of its own on its own line", () => {
    // This used to come back as one chunk, "That was amazing. Yeah!". Judging a
    // real transcript showed that gluing a fragment onto a finished sentence
    // buries a beat the speaker meant to leave ("...a dog." / "Right?"), and
    // makes a chunk of two sentences where every other chunk is one. Short is
    // not a problem to fix: "Yeah!" is a perfectly good thing to say back.
    expect(segment("That was amazing. Yeah!")).toEqual(["That was amazing.", "Yeah!"]);
  });

  it("ignores blank lines and punctuation-only noise", () => {
    expect(segment("\n\n   \n---\nHello there\n")).toEqual(["Hello there"]);
  });

  it("estimates at least a minute for any text", () => {
    expect(estimateMinutes(["Hello there"])).toBe(1);
    expect(estimateMinutes([new Array(260).fill("word").join(" ")])).toBe(4);
  });
});

describe("shadowing · score", () => {
  it("levels out punctuation, casing, contractions and digits", () => {
    expect(canon("Don’t,")).toBe("dont");
    expect(canon("dont")).toBe("dont");
    expect(canon("7")).toBe("seven");
    expect(words("Hello, world —")).toEqual(["Hello,", "world"]);
  });

  it("scores a perfect repetition", () => {
    const score = scoreAttempt("I can see clearly now.", "i can see clearly now");
    expect(score.accuracy).toBe(1);
    expect(score.verdict).toBe("great");
    expect(score.extra).toEqual([]);
    expect(score.target.every((w) => w.status === "hit")).toBe(true);
  });

  it("marks the words that were not said", () => {
    const score = scoreAttempt("The rain has gone away", "the rain gone away");
    expect(score.target.map((w) => w.status)).toEqual(["hit", "hit", "missed", "hit", "hit"]);
    expect(score.accuracy).toBeCloseTo(0.8);
    expect(score.verdict).toBe("close");
  });

  it("reports words that were added", () => {
    const score = scoreAttempt("I had breakfast", "I had a big breakfast");
    expect(score.accuracy).toBe(1);
    expect(score.extra).toEqual(["a", "big"]);
  });

  it("keeps the rest of the line aligned after an inserted word", () => {
    const score = scoreAttempt("she works in a bank", "she really works in a bank");
    expect(score.target.every((w) => w.status === "hit")).toBe(true);
    expect(score.extra).toEqual(["really"]);
  });

  it("treats an empty transcript as a zero attempt", () => {
    const score = scoreAttempt("Say something", "");
    expect(score.accuracy).toBe(0);
    expect(score.verdict).toBe("again");
    expect(score.target.every((w) => w.status === "missed")).toBe(true);
  });

  it("uses forgiving verdict thresholds", () => {
    expect(verdictFor(1)).toBe("great");
    expect(verdictFor(0.9)).toBe("great");
    expect(verdictFor(0.6)).toBe("close");
    expect(verdictFor(0.4)).toBe("again");
  });
});

describe("shadowing · decks", () => {
  /** In-memory StorageService — the service must not touch localStorage itself. */
  function fakeStorage() {
    const map = new Map<string, unknown>();
    return {
      get: <T,>(k: string) => (map.has(k) ? (map.get(k) as T) : null),
      set: <T,>(k: string, v: T) => void map.set(k, v),
      remove: (k: string) => void map.delete(k),
      clearAll: () => map.clear(),
      keys: () => [...map.keys()],
    };
  }

  it("segments a pasted text into a deck and remembers it", () => {
    const service = new ShadowDeckService(fakeStorage());
    const deck = service.add({
      title: "Prova",
      text: "I got up early today. Then I had some breakfast.",
    });
    expect(deck?.lines).toEqual(["I got up early today.", "Then I had some breakfast."]);
    expect(service.list().map((d) => d.id)).toEqual([deck?.id]);
    expect(service.get(deck!.id)?.title).toBe("Prova");
  });

  it("refuses a text with nothing to say", () => {
    const service = new ShadowDeckService(fakeStorage());
    expect(service.add({ title: "Vuoto", text: "  \n\n--- \n" })).toBeNull();
    expect(service.list()).toEqual([]);
  });

  it("falls back to a dated title", () => {
    const service = new ShadowDeckService(fakeStorage());
    expect(service.add({ title: "   ", text: "Hello there, how are you?" })?.title).toMatch(/^Testo del /);
  });

  it("keeps only the best accuracy per line", () => {
    const service = new ShadowDeckService(fakeStorage());
    const deck = service.add({
      title: "T",
      text: "I got up early today. Then I had some breakfast. The rain never stopped.",
    })!;
    service.recordAttempt(deck.id, 0, 0.5);
    service.recordAttempt(deck.id, 0, 1);
    service.recordAttempt(deck.id, 0, 0.3);
    const progress = service.progressOf(deck.id);
    expect(progress.best[0]).toBe(1);
    expect(progress.attempts).toBe(3);
    expect(clearedCount(progress)).toBe(1);
    expect(deckPercent(deck, progress)).toBe(33);
  });

  it("lists the lines still worth working on, weakest first", () => {
    const service = new ShadowDeckService(fakeStorage());
    const deck = service.add({
      title: "T",
      text: "I got up early today. Then I had some breakfast. The rain never stopped.",
    })!;
    service.recordAttempt(deck.id, 0, 1); // cleared
    service.recordAttempt(deck.id, 1, 0.8);
    service.recordAttempt(deck.id, 2, 0.2);
    expect(weakLines(deck, service.progressOf(deck.id))).toEqual([2, 1]);
  });

  it("resumes where the learner left off, and forgets it on restart", () => {
    const service = new ShadowDeckService(fakeStorage());
    const deck = service.add({
      title: "T",
      text: "I got up early today. Then I had some breakfast.",
    })!;
    service.setIndex(deck.id, 1);
    expect(service.progressOf(deck.id).index).toBe(1);
    service.restart(deck.id);
    expect(service.progressOf(deck.id).index).toBe(0);
  });

  it("deletes a deck with its progress", () => {
    const service = new ShadowDeckService(fakeStorage());
    const deck = service.add({ title: "T", text: "I got up early today." })!;
    service.recordAttempt(deck.id, 0, 1);
    service.remove(deck.id);
    expect(service.list()).toEqual([]);
    expect(service.progressOf(deck.id).best).toEqual({});
  });
});





describe("shadowing · the two attempts that were scored wrongly", () => {
  // Both of these were seen in the app: the learner repeated the line
  // correctly, but the score had been taken from a part-heard transcript.
  it("gives full marks to a line repeated exactly", () => {
    const whole = scoreAttempt("Why don't we leave it at that?", "Why don't we leave it at that");
    expect(whole.accuracy).toBe(1);
    expect(whole.verdict).toBe("great");
    expect(whole.target.every((w) => w.status === "hit")).toBe(true);
  });

  it("shows what a part-heard transcript used to cost", () => {
    // Missing only the last word, this scored 86% and marked "that?" unsaid.
    const partial = scoreAttempt("Why don't we leave it at that?", "Why don't we leave it at");
    expect(Math.round(partial.accuracy * 100)).toBe(86);
    expect(partial.target[partial.target.length - 1].status).toBe("missed");
  });

  it("counts an elided ending as the word it stands for", () => {
    // "Nothin'" sung, "Nothing" heard: the learner said it right.
    const sung = scoreAttempt("Nothin' to say", "Nothing to say");
    expect(sung.target.map((w) => w.status)).toEqual(["hit", "hit", "hit"]);
    expect(sung.extra).toEqual([]);
  });
});

describe("shadowing · words written as they are sung", () => {
  it("hears a dropped g as the full ending", () => {
    expect(canon("Nothin'")).toBe(canon("nothing"));
    expect(canon("goin'")).toBe(canon("going"));
    expect(canon("doin'")).toBe(canon("doing"));
  });

  it("knows the common short forms", () => {
    expect(canon("'em")).toBe(canon("them"));
    expect(canon("'cause")).toBe(canon("because"));
    expect(canon("ol'")).toBe(canon("old"));
  });

  it("leaves an ordinary apostrophe alone", () => {
    expect(canon("don't")).toBe("dont");
    expect(canon("o'clock")).toBe("oclock");
    expect(canon("in")).toBe("in"); // not turned into "ing"
  });
});

describe("shadowing · un trascritto incollato da YouTube", () => {
  /** Exactly what YouTube's "Show transcript" panel copies out. */
  const CAPTIONS = `0:00
Hello and welcome back to the
0:02
channel. Today I want to talk about
0:05
something that changed how I work.
0:09
It wasn't obvious at first, but
0:12
it saved me hours every week.`;

  it("ricuce le frasi spezzate dai sottotitoli", () => {
    expect(segment(CAPTIONS)).toEqual([
      "Hello and welcome back to the channel.",
      "Today I want to talk about something that changed how I work.",
      "It wasn't obvious at first, but it saved me hours every week.",
    ]);
  });

  it("ricuce anche con l'orario sulla stessa riga del testo", () => {
    // The panel copies out both ways, depending on how you select.
    const inline = CAPTIONS.replace(/\n(?=[A-Za-z])/g, " ").replace(/(\d:\d\d)\n/g, "$1 ");
    expect(segment(inline)).toEqual(segment(CAPTIONS));
  });

  it("toglie comunque i tempi", () => {
    expect(segment(CAPTIONS).some((l) => /\d:\d\d/.test(l))).toBe(false);
  });

  it("regge i sottotitoli automatici, che non hanno punteggiatura", () => {
    const noPunctuation = Array.from({ length: 12 }, (_, i) => `0:${`${i * 3}`.padStart(2, "0")}\nand then the next thing happened quite quickly after that`).join("\n");
    const lines = segment(noPunctuation);
    // No full stops to split on: it must still come out in sayable pieces,
    // never as one unrepeatable block.
    expect(lines.length).toBeGreaterThan(1);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(150);
  });
});

describe("shadowing · il trascritto vero, come esce da YouTube", () => {
  /**
   * Copied straight from the transcript panel with an Italian interface: the
   * time, then how long the caption lasts, then the words with no space at all
   * between the label and the first one ("secondiIf").
   */
  const TED = `0:088 secondiIf in rush-hour traffic, you can remain perfectly calm; if you can see your neighbors travel to fantastic places
0:1717 secondiwithout a twinge of jealousy; if you can love everyone around you unconditionally;
0:2424 secondiand if you can always find contentment just where you are, then you're probably ... a dog.
0:3131 secondi(Laughter) Right?
0:3434 secondiWe hold ourselves to these unrealistic standards of perfection, and then we judge ourselves when we don't live up to them.`;

  it("non lascia né orari né durate nel parlato", () => {
    for (const line of segment(TED)) {
      expect(line).not.toMatch(/\d:\d\d|second[io]|^\d+\s/);
    }
  });

  it("toglie le annotazioni di chi trascrive", () => {
    expect(segment(TED).join(" ")).not.toContain("Laughter");
    expect(segment(TED)).toContain("Right?");
  });

  it("esce in righe da un fiato, tagliate dove si respira", () => {
    expect(segment(TED)).toEqual([
      "If in rush-hour traffic, you can remain perfectly calm;",
      "if you can see your neighbors travel to fantastic places",
      "without a twinge of jealousy;",
      "if you can love everyone around you unconditionally;",
      "and if you can always find contentment just where you are,",
      "then you're probably ...",
      "a dog.",
      "Right?",
      "We hold ourselves to these unrealistic standards of perfection,",
      "and then we judge ourselves when we don't live up to them.",
    ]);
  });

  it("nessuna riga più lunga di un respiro", () => {
    for (const line of segment(TED)) {
      expect(line.split(/\s+/).length).toBeLessThanOrEqual(12);
    }
  });

  it("lascia la battuta sul suo tempo", () => {
    // "...then you're probably ..." / "a dog." — the pause is the joke.
    expect(segment(TED)).toContain("a dog.");
  });

  it("non perde una parola di quello che è stato detto", () => {
    const said = segment(TED).join(" ").replace(/\s+/g, " ");
    expect(said).toContain("unrealistic standards of perfection");
    expect(said).toContain("love everyone around you unconditionally");
  });
});

describe("shadowing · durate composte e titoli di capitolo", () => {
  /** A talk with chapters: the title row carries no time of its own. */
  const WITH_CHAPTER = `0:000 secondiWelcome back to the series.
Capitolo 2: The challenge of presence
1:081 minuto e 8 secondiMy own journey into mindfulness was unexpected
1:2525 secondiI had always thought of it as something
1:3030 secondifor other people, not for me.`;

  it("toglie una durata scritta per intero", () => {
    // "1 minuto e 8 secondi" — the tail used to survive as "e 8 secondi".
    expect(segment(WITH_CHAPTER).join(" ")).not.toMatch(/second[io]|minut/);
    expect(segment(WITH_CHAPTER)).toContain(
      "Capitolo 2: The challenge of presence",
    );
  });

  it("lascia il titolo del capitolo intero e per conto suo", () => {
    const lines = segment(WITH_CHAPTER);
    const title = lines.indexOf("Capitolo 2: The challenge of presence");
    expect(title).toBeGreaterThan(-1);
    // The talk resumes after the title; it never runs into it.
    expect(lines[title + 1]).toMatch(/^My own journey/);
  });

  it("riconosce una durata composta in inglese", () => {
    const english = `0:000 secondsFirst line here.
1:081 minute and 8 secondsSecond line here.
1:2525 secondsThird line here.`;
    expect(segment(english)).toEqual([
      "First line here.",
      "Second line here.",
      "Third line here.",
    ]);
  });

  it("non tocca dei secondi che fanno parte del discorso", () => {
    // No timestamp on this line, so the number is something that was said.
    expect(segment("30 seconds later, the whole room went quiet.")).toEqual([
      "30 seconds later, the whole room went quiet.",
    ]);
  });
});

describe("shadowing · una canzone resta una canzone", () => {
  // The same text with no timestamps: every line break is the writer's own.
  const LYRICS = `Hold me closer
Don't let go
Nothin' to say
Just let it flow`;

  it("non ricuce i versi", () => {
    expect(segment(LYRICS)).toEqual([
      "Hold me closer",
      "Don't let go",
      "Nothin' to say",
      "Just let it flow",
    ]);
  });

  it("tiene i versi separati anche con i marcatori in mezzo", () => {
    const withChorus = `[Verse 1]\nHold me closer\nDon't let go\n\n[Chorus]\nNothin' to say`;
    expect(segment(withChorus)).toEqual(["Hold me closer", "Don't let go", "Nothin' to say"]);
  });
});

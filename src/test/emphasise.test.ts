import { describe, expect, it } from "vitest";
import { anchorsFrom, emphasise, stemOf } from "@/services/translation/emphasise";

/** What MyMemory really returned for these, checked against the live service. */
const REAL = [
  { en: "We travel abroad every summer.", gloss: "viaggiare", it: "Viaggiamo all'estero ogni estate.", expect: "Viaggiamo" },
  { en: "The train arrives at noon.", gloss: "arrivare", it: "Il treno arriva a mezzogiorno.", expect: "arriva" },
  { en: "We leave for Rome tomorrow.", gloss: "partire/lasciare", it: "Partiamo per Roma domani.", expect: "Partiamo" },
  { en: "I booked a room near the station.", gloss: "prenotare", it: "Ho prenotato una stanza vicino alla stazione.", expect: "prenotato" },
];

describe("emphasis · finding the word in its translation", () => {
  it.each(REAL)("finds $expect in «$it»", ({ gloss, it: sentence, expect: wanted }) => {
    expect(emphasise(sentence, gloss)?.match).toBe(wanted);
  });

  it("puts the sentence back together exactly as it was", () => {
    for (const { gloss, it: sentence } of REAL) {
      const e = emphasise(sentence, gloss)!;
      expect(e.before + e.match + e.after).toBe(sentence);
    }
  });

  it("emphasises nothing when the translator chose another word", () => {
    // Both are real: "fare i bagagli" came back as "Fece", "salire a bordo"
    // as "imbarcarsi". A wrong highlight would be worse than none.
    expect(emphasise("Fece una piccola valigia.", "fare i bagagli")).toBeNull();
    expect(emphasise("I passeggeri possono ora imbarcarsi sull'aereo.", "salire a bordo")).toBeNull();
  });

  it("ignores grammar words in a multi-word gloss", () => {
    // "a" and "i" must not match "ancora" or any stray word.
    expect(anchorsFrom("salire a bordo")).toEqual(["salir", "bord"]);
    expect(anchorsFrom("fare i bagagli")).toEqual(["fare", "bagagl"]);
  });

  it("reads both sides of an either/or gloss", () => {
    expect(anchorsFrom("partire/lasciare")).toContain("part");
    expect(anchorsFrom("partire/lasciare")).toContain("lasci");
  });

  it("cuts a dictionary ending down to a stem", () => {
    expect(stemOf("viaggiare")).toBe("viaggi");
    expect(stemOf("prenotare")).toBe("prenot");
    expect(stemOf("imbarcarsi")).toBe("imbarc");
    expect(stemOf("bordo")).toBe("bord");
    expect(stemOf("fare")).toBe("fare"); // too short to cut and stay recognisable
  });

  it("does not mistake a longer, unrelated word for the entry", () => {
    // "part" must not light up "particolare".
    expect(emphasise("È un caso particolare.", "partire")).toBeNull();
  });

  it("ignores accents and apostrophes when comparing", () => {
    expect(emphasise("Però arrivò tardi.", "arrivare")?.match).toBe("arrivò");
  });

  it("says nothing for an empty gloss or a translation without it", () => {
    expect(emphasise("Il treno arriva.", "")).toBeNull();
    expect(emphasise("", "viaggiare")).toBeNull();
  });
});

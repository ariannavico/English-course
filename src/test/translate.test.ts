import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cacheKey,
  cachedTranslation,
  clearQuotaMark,
  isQuotaExhausted,
  hasTranslationConsent,
  parseResponse,
  setTranslationConsent,
  today,
  translateLine,
} from "@/services/translation/TranslationService";
import {
  langPair,
  learnerLanguage,
  setLearnerLanguage,
} from "@/services/translation/learnerLanguage";

/** A reply shaped like the service's own, so the parsing is exercised for real. */
function reply(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

const GOOD = {
  responseStatus: 200,
  responseData: { translatedText: "Ero completamente fradicia." },
};

beforeEach(() => {
  localStorage.clear();
});

describe("translate · reading the service's answer", () => {
  it("takes the translation out of a good reply", () => {
    expect(parseResponse(GOOD)).toEqual({
      ok: true,
      text: "Ero completamente fradicia.",
      fromCache: false,
    });
  });

  it("reports the daily limit, however the service words it", () => {
    expect(parseResponse({ quotaFinished: true, responseData: { translatedText: "x" } })).toEqual({
      ok: false,
      reason: "quota",
    });
    expect(parseResponse({ responseStatus: 429 })).toEqual({ ok: false, reason: "quota" });
    // The limit sometimes arrives as the translation itself.
    expect(
      parseResponse({
        responseStatus: 200,
        responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE..." },
      }),
    ).toEqual({ ok: false, reason: "quota" });
  });

  it("does not mistake a broken reply for a translation", () => {
    expect(parseResponse(null)).toEqual({ ok: false, reason: "failed" });
    expect(parseResponse("nonsense")).toEqual({ ok: false, reason: "failed" });
    expect(parseResponse({ responseStatus: 200, responseData: {} })).toEqual({
      ok: false,
      reason: "failed",
    });
  });
});

describe("translate · asking for a line", () => {
  it("translates, then keeps the answer on the device", async () => {
    const fetchImpl = vi.fn(() => reply(GOOD));
    const first = await translateLine("I was completely soaked.", fetchImpl as never);
    expect(first).toEqual({ ok: true, text: "Ero completamente fradicia.", fromCache: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const again = await translateLine("I was completely soaked.", fetchImpl as never);
    expect(again).toEqual({ ok: true, text: "Ero completamente fradicia.", fromCache: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1); // the network was not touched twice
  });

  it("sends the line to the right service, and nothing else with it", async () => {
    const fetchImpl = vi.fn((_url: string) => reply(GOOD));
    await translateLine("Hello there.", fetchImpl as never);
    const url = String(fetchImpl.mock.calls[0][0]);
    expect(url).toContain("api.mymemory.translated.net");
    expect(url).toContain("langpair=en%7Cit");
    expect(url).toContain(encodeURIComponent("Hello there."));
    // No email, no key, no identifier of any kind rides along.
    expect(url).not.toMatch(/de=|key=|user|mail/i);
  });

  it("ignores case and spacing when looking for a line it already has", async () => {
    const fetchImpl = vi.fn(() => reply(GOOD));
    await translateLine("I was completely soaked.", fetchImpl as never);
    expect(cachedTranslation("  I WAS   completely soaked.  ")).toBe("Ero completamente fradicia.");
    // The language rides in the key: the same line in Spanish is a different
    // answer, and must not be served from an Italian lookup.
    expect(cacheKey(" The  Dog ")).toBe("it:the dog");
    expect(cacheKey("The dog", "es")).toBe("es:the dog");
  });

  it("says it is offline rather than failing, and still answers from the device", async () => {
    const dead = vi.fn(() => Promise.reject(new Error("no network")));
    expect(await translateLine("Something new.", dead as never)).toEqual({
      ok: false,
      reason: "offline",
    });

    // A line translated earlier keeps working with no network at all.
    await translateLine("I was completely soaked.", (() => reply(GOOD)) as never);
    expect(await translateLine("I was completely soaked.", dead as never)).toEqual({
      ok: true,
      text: "Ero completamente fradicia.",
      fromCache: true,
    });
  });

  it("reads a refusal for the daily limit as such", async () => {
    const limited = vi.fn(() => reply({}, 429));
    expect(await translateLine("A line.", limited as never)).toEqual({
      ok: false,
      reason: "quota",
    });
  });

  it("reads a broken service as a failure, not as the limit", async () => {
    const broken = vi.fn(() => reply({}, 500));
    expect(await translateLine("Another line.", broken as never)).toEqual({
      ok: false,
      reason: "failed",
    });
    // A fault at their end must not convince us the day's allowance is gone.
    expect(isQuotaExhausted()).toBe(false);
  });

  it("asks nothing of the network for an empty line", async () => {
    const fetchImpl = vi.fn(() => reply(GOOD));
    expect(await translateLine("   ", fetchImpl as never)).toEqual({ ok: false, reason: "failed" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("translate · consent", () => {
  it("starts with no consent given", () => {
    expect(hasTranslationConsent()).toBe(false);
  });

  it("remembers the answer, either way", () => {
    setTranslationConsent(true);
    expect(hasTranslationConsent()).toBe(true);
    setTranslationConsent(false);
    expect(hasTranslationConsent()).toBe(false);
  });

  it("keeps the translations already on the device when consent is withdrawn", async () => {
    setTranslationConsent(true);
    await translateLine("I was completely soaked.", (() => reply(GOOD)) as never);
    setTranslationConsent(false);
    expect(cachedTranslation("I was completely soaked.")).toBe("Ero completamente fradicia.");
  });
});

describe("translate · the daily limit", () => {
  it("is not reached to begin with", () => {
    expect(isQuotaExhausted()).toBe(false);
  });

  it("remembers the limit and stops asking for the rest of the day", async () => {
    const limited = vi.fn(() => reply({ quotaFinished: true }));
    expect(await translateLine("A line.", limited as never)).toEqual({
      ok: false,
      reason: "quota",
    });
    expect(isQuotaExhausted()).toBe(true);

    // A second line does not even try.
    const second = vi.fn(() => reply(GOOD));
    expect(await translateLine("Another line.", second as never)).toEqual({
      ok: false,
      reason: "quota",
    });
    expect(second).not.toHaveBeenCalled();
  });

  it("still answers from the device while the limit holds", async () => {
    await translateLine("I was completely soaked.", (() => reply(GOOD)) as never);
    const limited = vi.fn(() => reply({}, 429));
    await translateLine("Something else.", limited as never);
    expect(isQuotaExhausted()).toBe(true);

    const dead = vi.fn(() => Promise.reject(new Error("never called")));
    expect(await translateLine("I was completely soaked.", dead as never)).toEqual({
      ok: true,
      text: "Ero completamente fradicia.",
      fromCache: true,
    });
  });

  it("lifts the limit when the day turns", async () => {
    await translateLine("A line.", (() => reply({ quotaFinished: true })) as never);
    expect(isQuotaExhausted(new Date("2026-12-09T10:00:00"))).toBe(
      today() === today(new Date("2026-12-09T10:00:00")),
    );
    clearQuotaMark();
    expect(isQuotaExhausted()).toBe(false);
  });

  it("reads the day in local time, not UTC", () => {
    // 00:30 local on the 9th is still the 8th in UTC; the learner's day wins.
    expect(today(new Date(2026, 11, 9, 0, 30))).toBe("2026-12-09");
  });
});


describe("whose language the answer comes back in", () => {
  it("asks English into her own language", () => {
    expect(langPair("es")).toBe("en|es");
    expect(langPair("it")).toBe("en|it");
  });

  it("falls back rather than asking for a language nobody offers", () => {
    expect(langPair("xx")).toBe("en|it");
  });

  it("keeps the choice once she makes it", () => {
    setLearnerLanguage("es");
    expect(learnerLanguage()).toBe("es");
    setLearnerLanguage("it");
    expect(learnerLanguage()).toBe("it");
  });

  it("refuses a language it cannot actually translate into", () => {
    setLearnerLanguage("it");
    setLearnerLanguage("klingon");
    expect(learnerLanguage()).toBe("it");
  });
});

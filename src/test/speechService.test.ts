import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpeechService } from "@/services/speech/SpeechService";

/** The DOM types want an event object; the service ignores it. */
const EVENT = {} as SpeechSynthesisEvent;

/**
 * A stand-in for a browser speech engine that ACCEPTS text and never speaks it
 * — the state Chrome and embedded webviews fall into, where `speaking` goes
 * true but no `start` event ever arrives. Cancelling fires `error: canceled` on
 * a later tick, which is what made the first version of the retry silently die.
 */
class StuckSynth {
  speaking = false;
  pending = false;
  spoken: SpeechSynthesisUtterance[] = [];
  cancelled = 0;
  private queue: SpeechSynthesisUtterance[] = [];

  voices: { name: string; lang: string; localService: boolean }[] = [
    { name: "Daniel", lang: "en-GB", localService: true },
  ];
  private listeners: (() => void)[] = [];

  getVoices() {
    return this.voices;
  }
  paused = false;
  pauseCalls = 0;
  resumeCalls = 0;

  pause() {
    this.paused = true;
    this.pauseCalls++;
  }
  resume() {
    this.paused = false;
    this.resumeCalls++;
  }
  addEventListener(_type: string, fn: () => void) {
    this.listeners.push(fn);
  }
  removeEventListener(_type: string, fn: () => void) {
    this.listeners = this.listeners.filter((l) => l !== fn);
  }
  /** Chrome fills the list later and announces it. */
  deliverVoices() {
    this.voices = [{ name: "Daniel", lang: "en-GB", localService: true }];
    for (const fn of [...this.listeners]) fn();
  }
  speak(u: SpeechSynthesisUtterance) {
    this.speaking = true;
    this.spoken.push(u);
    this.queue.push(u);
  }
  cancel() {
    this.cancelled++;
    const dropped = this.queue;
    this.queue = [];
    this.speaking = false;
    // The real engine reports the cancellation asynchronously.
    setTimeout(() => {
      for (const u of dropped) u.onerror?.({ error: "canceled" } as SpeechSynthesisErrorEvent);
    }, 0);
  }
}

class FakeUtterance {
  lang = "";
  rate = 1;
  voice: unknown = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(public text: string) {}
}

let synth: StuckSynth;

beforeEach(() => {
  vi.useFakeTimers();
  synth = new StuckSynth();
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("SpeechService — an engine that never speaks", () => {
  it("warns about the silence without ever cancelling the utterance", () => {
    const service = new SpeechService();
    const onStall = vi.fn();
    const onStart = vi.fn();

    service.speak("hello there", { onStall, onStart });
    vi.advanceTimersByTime(1);
    expect(synth.spoken).toHaveLength(1);
    expect(onStall).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1600);
    expect(onStall).toHaveBeenCalledTimes(1);
    expect(onStart).not.toHaveBeenCalled();
    // The crucial part: nothing was cancelled and nothing was spoken twice, so
    // an engine that is merely slow still gets to be heard.
    expect(synth.cancelled).toBe(0);
    expect(synth.spoken).toHaveLength(1);
  });

  it("lets a slow engine through: a late start is still a start", () => {
    const service = new SpeechService();
    const onStall = vi.fn();
    const onStart = vi.fn();

    service.speak("hello there", { onStall, onStart });
    vi.advanceTimersByTime(900); // slower than a snappy engine, still fine
    synth.spoken[0].onstart?.(EVENT);

    vi.advanceTimersByTime(3000);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStall).not.toHaveBeenCalled();
    expect(synth.cancelled).toBe(0);
  });

  it("says nothing about a stall when the engine starts at once", () => {
    const service = new SpeechService();
    const onStall = vi.fn();
    const onEnd = vi.fn();

    service.speak("hello there", { onStall, onEnd });
    vi.advanceTimersByTime(1);
    synth.spoken[0].onstart?.(EVENT);

    vi.advanceTimersByTime(3000);
    expect(onStall).not.toHaveBeenCalled();

    synth.spoken[0].onend?.(EVENT);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("clears a wedged queue on the next attempt, so pressing play again recovers", () => {
    const service = new SpeechService();
    service.speak("first");
    vi.advanceTimersByTime(2000); // stuck: speaking, never started

    service.speak("second");
    expect(synth.cancelled).toBe(1);
    // Chrome drops an utterance spoken in the same tick as the cancel, so the
    // second one waits a moment.
    expect(synth.spoken).toHaveLength(1);
    vi.advanceTimersByTime(200);
    expect(synth.spoken).toHaveLength(2);
  });

  it("ignores a cancelled utterance reporting back after another took over", () => {
    const service = new SpeechService();
    const firstEnd = vi.fn();
    service.speak("first", { onEnd: firstEnd });
    vi.advanceTimersByTime(1);
    const first = synth.spoken[0];

    service.speak("second");
    vi.advanceTimersByTime(200);
    first.onerror?.({ error: "canceled" } as SpeechSynthesisErrorEvent);
    expect(firstEnd).not.toHaveBeenCalled();
  });

  it("prefers a British on-device voice over whatever comes first", () => {
    const service = new SpeechService();
    service.speak("hello");
    vi.advanceTimersByTime(1);
    expect((synth.spoken[0].voice as { name: string }).name).toBe("Daniel");
    // The lang is taken from the voice: a mismatch can silence Chrome.
    expect(synth.spoken[0].lang).toBe("en-GB");
  });

  it("waits for Chrome's voice list instead of speaking into the void", () => {
    synth.voices = []; // Chrome before `voiceschanged`
    const service = new SpeechService();

    service.speak("hello");
    vi.advanceTimersByTime(200);
    expect(synth.spoken).toHaveLength(0);

    synth.deliverVoices();
    vi.advanceTimersByTime(1);
    expect(synth.spoken).toHaveLength(1);
    expect((synth.spoken[0].voice as { name: string }).name).toBe("Daniel");
  });

  it("speaks anyway if the voice list never turns up", () => {
    synth.voices = [];
    const service = new SpeechService();

    service.speak("hello");
    vi.advanceTimersByTime(1200);
    expect(synth.spoken).toHaveLength(1);
    expect(synth.spoken[0].lang).toBe("en-GB");
  });
});

describe("SpeechService — holding a line and picking it up", () => {
  /** Speak and let the engine actually start, as a working browser would. */
  function speakAndStart(service: SpeechService) {
    service.speak("a line to hold");
    vi.advanceTimersByTime(1);
    synth.spoken[synth.spoken.length - 1].onstart?.(EVENT);
  }

  it("pauses the engine and reports it", () => {
    const service = new SpeechService();
    speakAndStart(service);

    service.pauseSpeaking();
    expect(synth.paused).toBe(true);
    expect(service.isPaused()).toBe(true);
  });

  it("leaves a deliberate pause alone — the keepalive must not restart it", () => {
    const service = new SpeechService();
    speakAndStart(service);
    service.pauseSpeaking();
    const resumesWhenPaused = synth.resumeCalls;

    vi.advanceTimersByTime(40_000); // several keepalive ticks
    expect(synth.resumeCalls).toBe(resumesWhenPaused);
    expect(synth.paused).toBe(true);
    expect(service.isPaused()).toBe(true);
  });

  it("picks the line up again where it stopped", () => {
    const service = new SpeechService();
    speakAndStart(service);
    service.pauseSpeaking();

    service.resumeSpeaking();
    expect(synth.paused).toBe(false);
    expect(service.isPaused()).toBe(false);
    // Resumed, not re-spoken: the engine was never handed the text twice.
    expect(synth.spoken).toHaveLength(1);
  });

  it("does nothing when there is nothing to pause or resume", () => {
    const service = new SpeechService();
    service.pauseSpeaking();
    expect(service.isPaused()).toBe(false);
    service.resumeSpeaking();
    expect(service.isPaused()).toBe(false);
  });

  it("clears the pause when another line is asked for", () => {
    const service = new SpeechService();
    speakAndStart(service);
    service.pauseSpeaking();
    expect(service.isPaused()).toBe(true);

    service.speak("the next line");
    expect(service.isPaused()).toBe(false);
  });

  it("clears the pause when speech is stopped outright", () => {
    const service = new SpeechService();
    speakAndStart(service);
    service.pauseSpeaking();

    service.stopSpeaking();
    expect(service.isPaused()).toBe(false);
  });

  it("keeps nudging an engine that is merely playing", () => {
    const service = new SpeechService();
    speakAndStart(service);
    const before = synth.pauseCalls;

    vi.advanceTimersByTime(11_000);
    expect(synth.pauseCalls).toBeGreaterThan(before);
    expect(synth.paused).toBe(false); // nudged, then let go again
  });
});

/**
 * A recogniser that revises what it heard as the learner keeps talking, which
 * is how the real one behaves: several partial transcripts, then the whole.
 */
class ChattyRecognition {
  static last: ChattyRecognition | null = null;
  lang = "";
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onresult: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  started = false;

  constructor() {
    ChattyRecognition.last = this;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.onend?.();
  }
  /** Deliver one more word, as the engine would. */
  hear(words: string[], isFinal = false) {
    this.onresult?.({
      results: words.map((w) => Object.assign([{ transcript: w }], { isFinal })),
    });
  }
}

describe("SpeechService — judging what was actually said", () => {
  beforeEach(() => {
    vi.stubGlobal("SpeechRecognition", ChattyRecognition);
    vi.stubGlobal("webkitSpeechRecognition", ChattyRecognition);
  });

  it("settles on the whole sentence, not on the part heard first", () => {
    const service = new SpeechService();
    const seen: string[] = [];
    let settled: string | null = null;
    service.listen({
      onResult: (t) => seen.push(t),
      onSettled: (t) => {
        settled = t;
      },
    });

    const rec = ChattyRecognition.last!;
    rec.hear(["Why don't we ", "leave it at "]);
    rec.hear(["Why don't we ", "leave it at ", "that"], true);
    rec.stop();

    expect(seen).toEqual(["Why don't we leave it at", "Why don't we leave it at that"]);
    // The score must be taken from this, or "that" is marked as never said.
    expect(settled).toBe("Why don't we leave it at that");
  });

  it("settles even when no result was ever marked final", () => {
    const service = new SpeechService();
    let settled: string | null = null;
    service.listen({ onResult: () => {}, onSettled: (t) => (settled = t) });

    const rec = ChattyRecognition.last!;
    rec.hear(["Nothing to "]);
    rec.hear(["Nothing to ", "say"]);
    rec.stop();

    expect(settled).toBe("Nothing to say");
  });

  it("settles on nothing when the learner said nothing", () => {
    const service = new SpeechService();
    let settled: string | null = null;
    service.listen({ onResult: () => {}, onSettled: (t) => (settled = t) });
    ChattyRecognition.last!.stop();
    expect(settled).toBe("");
  });
});

/**
 * An engine that behaves the way an iPhone does: a `stop()` we asked for comes
 * back as `error: aborted` before the session ends. The browser is not
 * complaining — it is describing what we just did to it.
 */
class AbortingRecognition {
  static last: AbortingRecognition | null = null;
  lang = "";
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onresult: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onaudiostart: (() => void) | null = null;
  stopped = false;

  constructor() {
    AbortingRecognition.last = this;
  }
  start() {}
  stop() {
    this.stopped = true;
    this.onerror?.({ error: "aborted" });
    this.onend?.();
  }
  /** A failure that genuinely comes from outside, with nobody having stopped it. */
  failWith(code: string) {
    this.onerror?.({ error: code });
    this.onend?.();
  }
}

describe("SpeechService — not blaming the learner for our own stop", () => {
  beforeEach(() => {
    AbortingRecognition.last = null;
    vi.stubGlobal("SpeechRecognition", AbortingRecognition);
    vi.stubGlobal("webkitSpeechRecognition", AbortingRecognition);
  });

  it("stays quiet when the abort is the one we asked for", () => {
    const service = new SpeechService();
    const errors: string[] = [];
    const handle = service.listen({ onResult: () => {}, onError: (c) => errors.push(c) });
    // The listening window closes and we stop it ourselves, as every round does.
    handle?.stop();
    expect(errors).toEqual([]);
  });

  it("still ends the session, so the attempt is scored", () => {
    const service = new SpeechService();
    let settled: string | null = null;
    let ended = false;
    const handle = service.listen({
      onResult: () => {},
      onSettled: (t) => (settled = t),
      onEnd: () => (ended = true),
    });
    handle?.stop();
    expect(settled).toBe("");
    expect(ended).toBe(true);
  });

  it("reports an abort nobody asked for, which is a real failure", () => {
    const service = new SpeechService();
    const errors: string[] = [];
    service.listen({ onResult: () => {}, onError: (c) => errors.push(c) });
    AbortingRecognition.last?.failWith("aborted");
    expect(errors).toEqual(["aborted"]);
  });

  it("never hides a different failure, stopped or not", () => {
    const service = new SpeechService();
    const errors: string[] = [];
    service.listen({ onResult: () => {}, onError: (c) => errors.push(c) });
    AbortingRecognition.last?.failWith("not-allowed");
    expect(errors).toEqual(["not-allowed"]);
  });

  it("keeps the code for the diagnostics even when it says nothing to her", () => {
    const service = new SpeechService();
    const handle = service.listen({ onResult: () => {} });
    handle?.stop();
    expect(service.diagnostics().recognition.lastError).toBe("aborted");
  });
});

describe("SpeechService — one live session, and no ghosts", () => {
  beforeEach(() => {
    AbortingRecognition.last = null;
    vi.stubGlobal("SpeechRecognition", AbortingRecognition);
    vi.stubGlobal("webkitSpeechRecognition", AbortingRecognition);
  });

  it("closes the session already open instead of leaving the microphone held", () => {
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    const first = AbortingRecognition.last;
    service.listen({ onResult: () => {} });
    expect(first?.stopped).toBe(true);
  });

  it("ignores a dead session's events, which used to tear down the live one", () => {
    vi.stubGlobal("SpeechRecognition", StubbornRecognition);
    vi.stubGlobal("webkitSpeechRecognition", StubbornRecognition);
    const service = new SpeechService();
    const heard: string[] = [];
    service.listen({ onResult: () => {}, onEnd: () => heard.push("first ended") });
    const rec = StubbornRecognition.last;
    // The second turn is waiting for a microphone the first has not let go of,
    // so the handlers still answer for the turn that is over.
    service.listen({ onResult: () => {}, onEnd: () => heard.push("second ended") });
    rec?.letGo();
    expect(heard).toEqual([]);
  });

  it("leaves the newest session working after the old one dies", () => {
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    const first = AbortingRecognition.last;
    let ended = false;
    const handle = service.listen({ onResult: () => {}, onEnd: () => (ended = true) });
    first?.failWith("aborted");
    // This is the round after the microphone lapsed: it must still be heard.
    handle?.stop();
    expect(ended).toBe(true);
  });

  it("never reports a dead session's failure as the learner's problem", () => {
    vi.stubGlobal("SpeechRecognition", StubbornRecognition);
    vi.stubGlobal("webkitSpeechRecognition", StubbornRecognition);
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    const rec = StubbornRecognition.last;
    const errors: string[] = [];
    service.listen({ onResult: () => {}, onError: (c) => errors.push(c) });
    rec?.onerror?.({ error: "not-allowed" });
    expect(errors).toEqual([]);
  });
});

describe("SpeechService — not deafening the phone on the way in", () => {
  let synth: StuckSynth;

  beforeEach(() => {
    synth = new StuckSynth();
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  });

  it("does not cancel an engine that is already silent", () => {
    const service = new SpeechService();
    // Every listening turn stops the voice first. On a phone a cancel fired
    // at silence moves the audio session to playback and the microphone that
    // follows hears nothing at all.
    service.stopSpeaking();
    expect(synth.cancelled).toBe(0);
  });

  it("still cancels a voice that is actually speaking", () => {
    const service = new SpeechService();
    synth.speaking = true;
    service.stopSpeaking();
    expect(synth.cancelled).toBe(1);
  });

  it("stays silent across a whole round of turns with nothing to stop", () => {
    const service = new SpeechService();
    for (let i = 0; i < 5; i++) service.stopSpeaking();
    expect(synth.cancelled).toBe(0);
  });
});

describe("SpeechService — telling silence apart from a silent learner", () => {
  beforeEach(() => {
    AbortingRecognition.last = null;
    vi.stubGlobal("SpeechRecognition", AbortingRecognition);
    vi.stubGlobal("webkitSpeechRecognition", AbortingRecognition);
  });

  it("counts a session as having sound only when sound arrived", () => {
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    expect(service.diagnostics().recognition.sessionsWithSound).toBe(0);
    AbortingRecognition.last?.onaudiostart?.();
    expect(service.diagnostics().recognition.sessionsWithSound).toBe(1);
  });
});

describe("SpeechService — asking a phone for what it can actually do", () => {
  const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
  const DESKTOP =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36";

  beforeEach(() => {
    AbortingRecognition.last = null;
    vi.stubGlobal("SpeechRecognition", AbortingRecognition);
    vi.stubGlobal("webkitSpeechRecognition", AbortingRecognition);
  });

  it("does not ask an iPhone for continuous listening, which it cannot keep up", () => {
    vi.stubGlobal("navigator", { userAgent: IPHONE, maxTouchPoints: 5 });
    new SpeechService().listen({ onResult: () => {} });
    expect(AbortingRecognition.last?.continuous).toBe(false);
  });

  it("still asks for it where it works, so nothing is lost on a computer", () => {
    vi.stubGlobal("navigator", { userAgent: DESKTOP, maxTouchPoints: 0 });
    new SpeechService().listen({ onResult: () => {} });
    expect(AbortingRecognition.last?.continuous).toBe(true);
  });

  it("sees through an iPad that calls itself a Mac", () => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/27.2 Safari/605.1.15",
      maxTouchPoints: 5,
    });
    new SpeechService().listen({ onResult: () => {} });
    expect(AbortingRecognition.last?.continuous).toBe(false);
  });

  it("keeps interim results everywhere: they are what the attempt is judged on", () => {
    vi.stubGlobal("navigator", { userAgent: IPHONE, maxTouchPoints: 5 });
    new SpeechService().listen({ onResult: () => {} });
    expect(AbortingRecognition.last?.interimResults).toBe(true);
  });
});

/** An engine that takes a stop and says nothing, as hers evidently does. */
class StubbornRecognition {
  static last: StubbornRecognition | null = null;
  lang = "";
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onresult: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onaudiostart: (() => void) | null = null;
  stopped = false;
  /** How many times it was asked to listen: a reused one is still a new turn. */
  starts = 0;

  constructor() {
    StubbornRecognition.last = this;
  }
  start() {
    this.starts += 1;
  }
  stop() {
    this.stopped = true;
  }
  /** The engine finally admitting it has let the microphone go. */
  letGo() {
    this.onend?.();
  }
}

describe("SpeechService — handing the microphone over, not snatching it", () => {
  beforeEach(() => {
    StubbornRecognition.last = null;
    vi.stubGlobal("SpeechRecognition", StubbornRecognition);
    vi.stubGlobal("webkitSpeechRecognition", StubbornRecognition);
    vi.stubGlobal("navigator", { userAgent: "iPhone", maxTouchPoints: 5 });
  });

  it("does not open a second session while the first still holds it", () => {
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    const first = StubbornRecognition.last;
    service.listen({ onResult: () => {} });
    // Starting here is exactly what her second tap did, and it was aborted.
    expect(StubbornRecognition.last).toBe(first);
    expect(first?.stopped).toBe(true);
  });

  it("opens it the moment the engine says it has let go", () => {
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    const first = StubbornRecognition.last;
    expect(first?.starts).toBe(1);
    service.listen({ onResult: () => {} });
    // Still the one recogniser her phone answers, so the turn is counted by
    // the asking, not by a new object.
    expect(first?.starts).toBe(1);
    first?.letGo();
    expect(StubbornRecognition.last?.starts).toBe(2);
  });

  it("goes ahead anyway if the engine never admits it, rather than stranding her", () => {
    vi.useFakeTimers();
    try {
      const service = new SpeechService();
      service.listen({ onResult: () => {} });
      const first = StubbornRecognition.last;
      service.listen({ onResult: () => {} });
      expect(first?.starts).toBe(1);
      vi.advanceTimersByTime(1600);
      expect(StubbornRecognition.last?.starts).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a start that was called off while it waited", () => {
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    const first = StubbornRecognition.last;
    const second = service.listen({ onResult: () => {} });
    second?.stop();
    first?.letGo();
    // Nothing should have opened behind her back after she stopped it.
    expect(StubbornRecognition.last).toBe(first);
  });
});

describe("SpeechService — not speaking over the microphone, nor rushing it after", () => {
  beforeEach(() => {
    StubbornRecognition.last = null;
    vi.stubGlobal("SpeechRecognition", StubbornRecognition);
    vi.stubGlobal("webkitSpeechRecognition", StubbornRecognition);
    vi.stubGlobal("navigator", { userAgent: "iPhone", maxTouchPoints: 5 });
  });

  it("closes the microphone before saying a word", () => {
    const synth = new StuckSynth();
    vi.stubGlobal("speechSynthesis", synth);
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    const open = StubbornRecognition.last;
    expect(open?.stopped).toBe(false);
    service.speak("hello");
    // Speaking over an open microphone is the fault itself.
    expect(open?.stopped).toBe(true);
  });

  it("leaves the phone a moment after the voice stops, before listening again", () => {
    vi.useFakeTimers();
    try {
      const synth = new StuckSynth();
      vi.stubGlobal("speechSynthesis", synth);
      const service = new SpeechService();
      let ended = false;
      service.speak("hello", { onEnd: () => (ended = true) });
      vi.advanceTimersByTime(1); // the engine is handed the line a tick later
      synth.speaking = false;
      synth.spoken[0].onend?.(EVENT);
      expect(ended).toBe(true);
      StubbornRecognition.last = null;
      service.listen({ onResult: () => {} });
      // Opening it inside that moment is what goes silent for the rest of the run.
      expect(StubbornRecognition.last).toBeNull();
      vi.advanceTimersByTime(1000);
      expect(StubbornRecognition.last).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("makes a desktop wait for nothing, since nothing there is broken", () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh)", maxTouchPoints: 0 });
      const synth = new StuckSynth();
      vi.stubGlobal("speechSynthesis", synth);
      const service = new SpeechService();
      service.speak("hello");
      vi.advanceTimersByTime(1);
      synth.speaking = false;
      synth.spoken[0].onend?.(EVENT);
      StubbornRecognition.last = null;
      service.listen({ onResult: () => {} });
      expect(StubbornRecognition.last).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("will not open the microphone while the voice is still going", () => {
    vi.useFakeTimers();
    try {
      const synth = new StuckSynth();
      vi.stubGlobal("speechSynthesis", synth);
      const service = new SpeechService();
      service.speak("a long line to read aloud");
      synth.speaking = true;
      StubbornRecognition.last = null;
      service.listen({ onResult: () => {} });
      vi.advanceTimersByTime(400);
      expect(StubbornRecognition.last).toBeNull();
      synth.speaking = false;
      vi.advanceTimersByTime(1500);
      expect(StubbornRecognition.last).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("SpeechService — one recogniser, on every machine", () => {
  beforeEach(() => {
    StubbornRecognition.last = null;
    vi.stubGlobal("SpeechRecognition", StubbornRecognition);
    vi.stubGlobal("webkitSpeechRecognition", StubbornRecognition);
    vi.stubGlobal("speechSynthesis", new StuckSynth());
  });

  it("keeps the same one across turns on her iPhone", () => {
    vi.stubGlobal("navigator", { userAgent: "iPhone", maxTouchPoints: 5 });
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    const first = StubbornRecognition.last;
    first?.letGo();
    service.listen({ onResult: () => {} });
    // Building a new one per line is the thing her phone does not answer.
    expect(StubbornRecognition.last).toBe(first);
  });

  it("keeps the same one on a desktop too, which used to go deaf after a few lines", () => {
    // The desktop built a new one per line, because it had never shown the
    // fault — and then it did: after a handful of lines it stopped hearing,
    // and only a reload brought it back. A reload throws away the pile of
    // recognisers; one object never makes a pile.
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh)", maxTouchPoints: 0 });
    const service = new SpeechService();
    service.listen({ onResult: () => {} });
    const first = StubbornRecognition.last;
    first?.letGo();
    service.listen({ onResult: () => {} });
    expect(StubbornRecognition.last).toBe(first);
    expect(first?.starts).toBe(2);
  });

  it("gives the reused one this turn's ears, not the last turn's", () => {
    vi.stubGlobal("navigator", { userAgent: "iPhone", maxTouchPoints: 5 });
    const service = new SpeechService();
    const older: string[] = [];
    const newer: string[] = [];
    service.listen({ onResult: (text) => older.push(text) });
    const rec = StubbornRecognition.last;
    rec?.letGo();
    service.listen({ onResult: (text) => newer.push(text) });
    rec?.onresult?.({ results: [Object.assign([{ transcript: "hello" }], { isFinal: true })] });
    expect(newer).toEqual(["hello"]);
    expect(older).toEqual([]);
  });
});

/**
 * A recogniser that refuses to start while it is still running — which is what
 * the one shared recogniser does when a turn ended without the engine saying
 * so. Refusing is not a broken microphone, and must not be shown as one.
 */
class BusyRecognition {
  static last: BusyRecognition | null = null;
  lang = "";
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onresult: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onaudiostart: (() => void) | null = null;
  live = false;
  starts = 0;

  constructor() {
    BusyRecognition.last = this;
  }
  start() {
    if (this.live) throw new Error("InvalidStateError");
    this.live = true;
    this.starts += 1;
  }
  stop() {
    this.live = false;
  }
  abort() {
    this.live = false;
  }
  letGo() {
    this.live = false;
    this.onend?.();
  }
}

describe("SpeechService — a recogniser that is still busy is not a broken microphone", () => {
  beforeEach(() => {
    BusyRecognition.last = null;
    vi.stubGlobal("SpeechRecognition", BusyRecognition);
    vi.stubGlobal("webkitSpeechRecognition", BusyRecognition);
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh)", maxTouchPoints: 0 });
    vi.stubGlobal("speechSynthesis", new StuckSynth());
  });

  it("shuts the stuck one and comes back, rather than crying start-failed", () => {
    vi.useFakeTimers();
    try {
      const service = new SpeechService();
      const errors: string[] = [];
      service.listen({ onResult: () => {}, onError: (c) => errors.push(c) });
      const rec = BusyRecognition.last;
      // The turn is over for us, but the engine never said so: the slot looks
      // free, and the next start lands on a recogniser that is still running.
      service.listen({ onResult: () => {}, onError: (c) => errors.push(c) });
      vi.advanceTimersByTime(1500); // the wait for a goodbye that never comes
      vi.advanceTimersByTime(400); // and the one retry after forcing it shut
      expect(errors).toEqual([]);
      expect(rec?.starts).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("SpeechService — saying when the microphone is actually open", () => {
  beforeEach(() => {
    StubbornRecognition.last = null;
    vi.stubGlobal("SpeechRecognition", StubbornRecognition);
    vi.stubGlobal("webkitSpeechRecognition", StubbornRecognition);
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh)", maxTouchPoints: 0 });
    vi.stubGlobal("speechSynthesis", new StuckSynth());
  });

  it("passes the moment sound starts reaching it, so nobody speaks into the gap", () => {
    const service = new SpeechService();
    let open = false;
    service.listen({ onResult: () => {}, onAudioStart: () => (open = true) });
    expect(open).toBe(false); // asked for, not yet given
    StubbornRecognition.last?.onaudiostart?.();
    expect(open).toBe(true);
  });
});

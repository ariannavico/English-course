/**
 * Thin wrapper over the browser Web Speech API: text-to-speech for Listening and
 * speech recognition for Speaking (spec §19, §29). Everything degrades: if the
 * API is missing (Firefox recognition, private modes), callers fall back to text.
 * No backend, no network — consistent with the offline-first design.
 */

export type RecognitionHandle = { stop: () => void };

/** What the engine last did, so a silent browser can be asked why. */
export interface SpeechDiagnostics {
  supported: boolean;
  voiceCount: number;
  englishVoices: string[];
  chosenVoice: string | null;
  lastSpoken: string | null;
  lastEvent: "none" | "start" | "end" | "error";
  lastError: string | null;
  engine: { speaking: boolean; pending: boolean; paused: boolean };
  /**
   * The listening side. Its error code is the one word that says why a
   * microphone stopped — "not-allowed", "service-not-allowed",
   * "audio-capture", "no-speech" — and without it a silent microphone is
   * indistinguishable from a quiet learner.
   */
  recognition: {
    supported: boolean;
    sessions: number;
    /** Sessions that opened and closed without hearing a single word. */
    emptySessions: number;
    /**
     * Sessions where sound reached the microphone at all. Zero here, with
     * sessions above zero, is a microphone that was opened on silence — a
     * different fault from a learner who said nothing.
     */
    sessionsWithSound: number;
    lastError: string | null;
    lastHeard: string | null;
  };
}

/** How long to wait for `start` before warning that nothing is coming out. Long
 * enough that an engine warming up its voice is not accused of being broken. */
const SPEECH_START_TIMEOUT_MS = 1500;

/** Chrome drops an utterance spoken in the same tick as a cancel(). */
const AFTER_CANCEL_DELAY_MS = 150;

/** Chrome's longest wait for its voice list before we give up and speak anyway. */
const VOICES_TIMEOUT_MS = 1000;

/** Chrome stops mid-sentence after ~15s unless the engine is nudged. */
/**
 * How long to leave the microphone alone after the voice stops.
 *
 * WebKit 321436: on iOS, recognition started after the page has played audio
 * goes silent — no result, no error, no end. The reports around it fit: the
 * spoken voice holds the audio session for about a second after it finishes,
 * and recognition does not always hand the session back when it stops. Our
 * trainer says the line and then listens, which is exactly that sequence, and
 * it has failed her after the first line every single time.
 */
const SPEECH_SETTLE_MS = 900;

/** How long to wait for a closing session to report that it has let go. */
const RECOGNITION_RELEASE_MS = 1500;

/** How long to leave a recogniser that refused to start before trying again. */
const RESTART_AFTER_BUSY_MS = 300;

const KEEPALIVE_MS = 10_000;

/** Stop an utterance we have given up on from reporting back. */
function detach(u: SpeechSynthesisUtterance): void {
  u.onstart = null;
  u.onend = null;
  u.onerror = null;
}

export class SpeechService {
  private synth: SpeechSynthesis | null =
    typeof window !== "undefined" ? window.speechSynthesis ?? null : null;

  /** Kept so the utterance isn't garbage-collected mid-speech (a Chrome bug that
   * otherwise cuts playback short or stops it starting at all). */
  private current: SpeechSynthesisUtterance | null = null;

  /** Pending "did it actually start?" check for the utterance in `current`. */
  private watchdog: ReturnType<typeof setTimeout> | null = null;

  /** Keeps Chrome from parking the engine in the middle of a long sentence. */
  private keepalive: ReturnType<typeof setInterval> | null = null;
  /** Which listening session is the live one; older ones are ignored. */
  private recSession = 0;
  /** Sessions where sound actually reached the microphone. */
  private recAudio = 0;
  /**
   * The session that currently holds the microphone, tagged with its number.
   *
   * The tag says WHICH microphone a report is about. Without it, a goodbye
   * arriving late from a finished turn emptied the slot while a later turn
   * was using it — and the turn after that, seeing the slot free, opened a
   * second microphone over a live one instead of waiting its go.
   */
  private recOpen: (RecognitionHandle & { session: number }) | null = null;
  /** A start that is waiting for the microphone to come free. */
  private recWaiting: (() => void) | null = null;
  /** No microphone before this moment: the voice has only just stopped. */
  private recQuietUntil = 0;
  /**
   * The one recogniser, kept for the whole visit, on every machine.
   *
   * Measured on her iPhone, not reasoned: five listens reusing one recogniser
   * were heard, and five listens each building a fresh one were not — which
   * is what the trainer did, once per line, and why it heard her first
   * sentence and then nothing all day. The blogs say the opposite; her phone
   * outranks them.
   *
   * The desktop was left building one per line, because it had never shown the
   * fault. Then it did: after a handful of lines it stopped hearing, and only
   * a reload brought it back. A reload is the clue — what it throws away is
   * the pile of recognisers we left behind. One object cannot pile up, and it
   * cannot be started a second time over itself without saying so.
   */
  private recShared: SpeechRecognitionLike | null = null;

  /** A queued start, cancelled if another line is asked for first. */
  private pendingStart: ReturnType<typeof setTimeout> | null = null;

  /* What happened last, kept only so the UI can report a silent engine. */
  private lastEvent: SpeechDiagnostics["lastEvent"] = "none";
  private lastError: string | null = null;
  private lastSpoken: string | null = null;
  private chosenVoice: string | null = null;

  /** The learner pressed pause: the keepalive must not undo that. */
  private userPaused = false;

  /* The listening side, kept only so a phone can report what went wrong. */
  private recSessions = 0;
  private recEmpty = 0;
  private recLastError: string | null = null;
  private recLastHeard: string | null = null;

  constructor() {
    // Voices load lazily in some browsers; prime the list so the first click can
    // pick an English voice instead of falling back silently.
    if (this.synth) {
      this.synth.getVoices();
      this.synth.addEventListener?.("voiceschanged", () => this.synth?.getVoices());
    }
  }

  canSpeak(): boolean {
    return this.synth !== null;
  }


  canListen(): boolean {
    return (
      typeof window !== "undefined" &&
      (window.SpeechRecognition != null || window.webkitSpeechRecognition != null)
    );
  }

  /**
   * Pick the voice to read English with. Two traps on real machines: Chrome's
   * remote "Google" voices stream from the network and can stay silent, and
   * macOS ships novelty voices (bells, bubbles, "bad news") that are also
   * tagged English — taking the first local English voice can land on one of
   * those. So we ask for known-good speakers by name first, and only then fall
   * back to whatever English voice exists.
   */
  private pickVoice(): SpeechSynthesisVoice | undefined {
    const en = (this.synth?.getVoices() ?? []).filter((v) =>
      v.lang.toLowerCase().startsWith("en"),
    );
    if (en.length === 0) return undefined;
    const byName = (name: string) =>
      en.find((v) => v.name.toLowerCase().startsWith(name) && v.localService);
    return (
      // British first — the app teaches en-GB.
      byName("daniel") ??
      byName("serena") ??
      byName("kate") ??
      byName("arthur") ??
      // Then dependable en-US system voices.
      byName("samantha") ??
      byName("alex") ??
      byName("allison") ??
      en.find((v) => v.lang === "en-GB" && v.localService) ??
      en.find((v) => v.localService) ??
      en.find((v) => v.lang === "en-GB") ??
      en[0]
    );
  }

  /**
   * Speak text with an English voice. Interrupts anything already playing.
   *
   * `speechSynthesis` looks simple and behaves badly, differently per browser.
   * Safari just works. Chrome needs all of the following, and goes silent —
   * with no error — if any is missing:
   *   · its voice list loads asynchronously, and speaking before it arrives can
   *     be dropped, so we wait (briefly) for `voiceschanged`;
   *   · an utterance spoken in the same tick as a `cancel()` is swallowed, so a
   *     cancel is followed by a short pause;
   *   · `lang` and `voice` must agree — an en-GB lang with an en-US voice can
   *     produce nothing, so the lang is taken FROM the chosen voice;
   *   · it parks the engine mid-sentence after about fifteen seconds, hence the
   *     `resume()` keepalive while speaking.
   *
   * The start watch is PASSIVE: it never cancels. An earlier version retried by
   * cancelling, which silenced engines that were merely slow to warm up — the
   * worse failure by far, since a late start is still heard and a cancelled one
   * never is. A silent engine only reports itself through `onStall`, and
   * `onStart` lets the caller take that warning back if sound arrives late.
   */
  speak(
    text: string,
    opts: {
      rate?: number;
      onEnd?: () => void;
      onStart?: () => void;
      /** The engine took the text but was still silent after a second and a half. */
      onStall?: () => void;
    } = {},
  ): void {
    const synth = this.synth;
    if (!synth) {
      opts.onEnd?.();
      return;
    }

    // Speaking over an open microphone is what silences recognition for the
    // rest of the run, so the microphone is closed here, by us, before a word
    // is said — rather than left to be run over.
    // The slot is NOT cleared here: the session's own goodbye clears it, and
    // until it arrives the next listen must wait rather than open a second
    // microphone over this one.
    this.recOpen?.stop();

    // Drop anything already queued up by us, then clear the engine.
    this.userPaused = false;
    this.cancelPendingStart();
    this.clearWatchdog();
    this.stopKeepalive();
    if (this.current) detach(this.current); // the previous utterance is done with
    this.current = null;

    try {
      synth.resume(); // Chrome can leave synthesis paused after inactivity.
    } catch {
      /* not all engines implement resume */
    }

    const hadToCancel = synth.speaking || synth.pending;
    if (hadToCancel) synth.cancel();

    this.whenVoicesReady(() => {
      const delay = hadToCancel ? AFTER_CANCEL_DELAY_MS : 0;
      this.pendingStart = setTimeout(() => {
        this.pendingStart = null;
        this.start(synth, text, opts);
      }, delay);
    });
  }

  /** Build the utterance and hand it to the engine. */
  private start(
    synth: SpeechSynthesis,
    text: string,
    opts: { rate?: number; onEnd?: () => void; onStart?: () => void; onStall?: () => void },
  ): void {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = opts.rate ?? 1;
    const voice = this.pickVoice();
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang; // must match the voice, or Chrome may say nothing
      this.chosenVoice = `${voice.name} (${voice.lang})`;
    } else {
      u.lang = "en-GB";
      this.chosenVoice = null;
    }
    this.lastSpoken = text;
    this.lastEvent = "none";
    this.lastError = null;

    const done = () => {
      // A cancelled utterance can report back late, once another has the slot.
      if (this.current !== u) return;
      this.clearWatchdog();
      this.stopKeepalive();
      this.current = null;
      // The voice has stopped, but the phone has not finished with the audio
      // yet. Opening the microphone inside that moment is the failure itself.
      if (this.onApplePhone()) this.recQuietUntil = Date.now() + SPEECH_SETTLE_MS;
      opts.onEnd?.();
    };
    u.onstart = () => {
      this.lastEvent = "start";
      this.clearWatchdog();
      this.startKeepalive();
      opts.onStart?.();
    };
    u.onend = () => {
      if (this.current === u) this.lastEvent = "end";
      done();
    };
    u.onerror = (e) => {
      if (this.current === u) {
        this.lastEvent = "error";
        this.lastError = (e as SpeechSynthesisErrorEvent).error ?? "sconosciuto";
      }
      done();
    };

    this.current = u; // retain against garbage collection until it finishes
    synth.speak(u);

    this.watchdog = setTimeout(() => {
      this.watchdog = null;
      if (this.current === u) opts.onStall?.();
    }, SPEECH_START_TIMEOUT_MS);
  }

  /**
   * Run `go` once the voice list exists. Chrome fills it asynchronously and
   * reports it through `voiceschanged`; if it never arrives we go ahead anyway
   * rather than leaving the learner with a dead button.
   */
  private whenVoicesReady(go: () => void): void {
    const synth = this.synth;
    if (!synth || synth.getVoices().length > 0) {
      go();
      return;
    }
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      synth.removeEventListener?.("voiceschanged", run);
      go();
    };
    synth.addEventListener?.("voiceschanged", run);
    setTimeout(run, VOICES_TIMEOUT_MS);
  }

  private startKeepalive(): void {
    this.stopKeepalive();
    this.keepalive = setInterval(() => {
      const synth = this.synth;
      if (!synth || !synth.speaking) {
        this.stopKeepalive();
        return;
      }
      // Nudging a deliberately paused engine would restart it under the
      // learner's hands, so a pause they asked for is left strictly alone.
      if (this.userPaused) return;
      try {
        synth.pause();
        synth.resume();
      } catch {
        /* engines that don't implement it don't need it */
      }
    }, KEEPALIVE_MS);
  }

  /** Safari on an iPhone or iPad — including an iPad that calls itself a Mac. */
  private onApplePhone(): boolean {
    const ua = navigator?.userAgent ?? "";
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return /Macintosh/.test(ua) && (navigator?.maxTouchPoints ?? 0) > 1;
  }

  private stopKeepalive(): void {
    if (this.keepalive != null) {
      clearInterval(this.keepalive);
      this.keepalive = null;
    }
  }

  private cancelPendingStart(): void {
    if (this.pendingStart != null) {
      clearTimeout(this.pendingStart);
      this.pendingStart = null;
    }
  }

  /** Hold the current line where it is; `resumeSpeaking` picks it up there. */
  pauseSpeaking(): void {
    const synth = this.synth;
    if (!synth || !synth.speaking || this.userPaused) return;
    try {
      synth.pause();
      this.userPaused = true;
    } catch {
      /* an engine that can't pause simply keeps going */
    }
  }

  resumeSpeaking(): void {
    const synth = this.synth;
    if (!synth || !this.userPaused) return;
    this.userPaused = false;
    try {
      synth.resume();
    } catch {
      /* nothing to resume */
    }
  }

  isPaused(): boolean {
    return this.userPaused;
  }

  /**
   * A snapshot of what the engine is doing. Chrome can stay silent without
   * raising anything, so when the UI reports a stall it shows this instead of
   * asking the learner to open a developer console.
   */
  diagnostics(): SpeechDiagnostics {
    const synth = this.synth;
    const voices = synth?.getVoices() ?? [];
    const english = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
    return {
      supported: synth !== null,
      voiceCount: voices.length,
      englishVoices: english
        .slice(0, 12)
        .map((v) => `${v.name} ${v.lang}${v.localService ? " locale" : " rete"}`),
      chosenVoice: this.chosenVoice,
      lastSpoken: this.lastSpoken,
      lastEvent: this.lastEvent,
      lastError: this.lastError,
      recognition: {
        supported: Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition),
        sessions: this.recSessions,
        emptySessions: this.recEmpty,
        sessionsWithSound: this.recAudio,
        lastError: this.recLastError,
        lastHeard: this.recLastHeard,
      },
      engine: {
        speaking: synth?.speaking ?? false,
        pending: synth?.pending ?? false,
        paused: synth?.paused ?? false,
      },
    };
  }

  private clearWatchdog(): void {
    if (this.watchdog != null) {
      clearTimeout(this.watchdog);
      this.watchdog = null;
    }
  }

  stopSpeaking(): void {
    this.userPaused = false;
    this.cancelPendingStart();
    this.clearWatchdog();
    this.stopKeepalive();
    if (this.current) detach(this.current);
    this.current = null;
    this.cancelSpeech();
  }

  /**
   * Cancel only when there is something to cancel.
   *
   * On a phone this matters more than it looks. Cancelling moves the audio
   * session to playback, and the microphone opened next then receives
   * silence — so a cancel fired at a silent engine, which costs nothing on a
   * computer, is exactly what left her unheard after the first line. We stop
   * the voice before every listening turn, so this ran every single round.
   */
  private cancelSpeech(): void {
    const synth = this.synth;
    if (!synth) return;
    if (!synth.speaking && !synth.pending) return;
    synth.cancel();
  }

  /**
   * Start recognition.
   *
   * `onResult` fires repeatedly while the learner speaks, with the transcript
   * so far — the engine revises it as it hears more, so an early call holds
   * only part of what was said. `onSettled` fires once at the end with the
   * last and fullest version: that is the one to judge an attempt by. Scoring
   * an interim transcript marks words wrong that the learner did say.
   */
  listen(handlers: {
    onResult: (transcript: string, isFinal: boolean) => void;
    /** The complete transcript, once recognition has stopped. */
    onSettled?: (transcript: string) => void;
    /**
     * Sound is reaching the microphone NOW. A few hundred milliseconds pass
     * between asking for the microphone and the microphone existing, and words
     * said inside that gap are not recorded anywhere — which is why a line
     * came back missing exactly its first word. Only the caller can turn that
     * into something useful: it is what tells the learner when to begin.
     */
    onAudioStart?: () => void;
    onEnd?: () => void;
    onError?: (message: string) => void;
  }): RecognitionHandle | null {
    const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Ctor) return null;

    // A session opened over a live one makes the browser abort the first — and
    // the dying session's events then tear down the session that replaced it,
    // which is how one microphone that lapsed stopped her being heard for the
    // rest of the run. Each session is numbered, and only the newest is
    // listened to; the one before it is closed deliberately, so its abort is
    // ours and stays quiet.
    const mySession = ++this.recSession;
    const mine = () => this.recSession === mySession;

    let rec: SpeechRecognitionLike | null = null;
    let heardSomething = false;
    /** One retry spent on a recogniser that was still busy. */
    let retriedStart = false;
    // Set when the stop came from us, so the abort it causes stays quiet.
    let weStopped = false;
    let abandoned = false;
    // The fullest transcript seen so far, which is what the attempt is judged on.
    let settled = "";

    const begin = (): void => {
      if (abandoned || !mine()) return;
      // One recogniser for the whole visit — see `recShared` for why.
      this.recShared = this.recShared ?? new Ctor();
      rec = this.recShared;
      this.recSessions += 1;
      rec.lang = "en-GB";
    rec.interimResults = true;
    // Continuous listening is what breaks her iPhone, and we have the
    // measurement rather than a theory: the test page, which never asks for
    // it, opened four sessions in a row with 400ms between them and survived
    // every one. The trainer, which did ask for it, was cut down after the
    // first line every single time. A turn covers one line, so continuous
    // buys us nothing here and costs her the whole run.
    rec.continuous = !this.onApplePhone();
    rec.maxAlternatives = 1;

    rec.onaudiostart = () => {
      if (!mine()) return;
      this.recAudio += 1;
      handlers.onAudioStart?.();
    };
    rec.onresult = (e) => {
      let transcript = "";
      let isFinal = false;
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        transcript += r[0].transcript;
        if (r.isFinal) isFinal = true;
      }
      if (!mine()) return;
      settled = transcript.trim();
      if (settled) {
        heardSomething = true;
        this.recLastHeard = settled;
      }
      handlers.onResult(settled, isFinal);
    };
    // Keep the code itself. Throwing it away left every failure looking the
    // same, which is how a microphone blocked by the browser and a learner who
    // said nothing became the same event.
    rec.onerror = (e) => {
      const code = e?.error ?? "unknown";
      this.recLastError = code;
      // An abort we asked for is not a fault. iOS reports our own stop() as
      // "aborted", and passing that on told the learner her microphone had
      // broken at the exact moment it had finished doing its job. The code is
      // still recorded, so a real abort is not lost — it just isn't blamed on
      // her when we are the ones who caused it.
      if (!mine()) return;
      if (code === "aborted" && weStopped) return;
      handlers.onError?.(code);
    };
    rec.onend = () => {
      if (!heardSomething) this.recEmpty += 1;
      // Whatever is waiting for the microphone may have it now, and only now:
      // this is the engine itself saying it has let go. Only the session that
      // actually holds it may hand it on — a goodbye arriving late from an
      // older one must not sign away a microphone that is open and working.
      if (this.recOpen?.session === mySession) this.releaseRecognition();
      if (!mine()) return;
      handlers.onSettled?.(settled);
      handlers.onEnd?.();
    };

      try {
        rec.start();
        this.recOpen = {
          session: mySession,
          stop: () => {
            weStopped = true;
            try {
              rec?.stop();
            } catch {
              /* already on its way out */
            }
          },
        };
      } catch {
        // The one recogniser is still running from a turn that never reported
        // closing. That is not a broken microphone and must not be shown as
        // one: force it shut and come back once, which is all it needs.
        if (!retriedStart && !abandoned && mine()) {
          retriedStart = true;
          try {
            rec.abort();
          } catch {
            /* nothing to abort */
          }
          window.setTimeout(begin, RESTART_AFTER_BUSY_MS);
          return;
        }
        if (mine()) handlers.onError?.("start-failed");
      }
    };

    this.startWhenSettled(begin);

    return {
      stop: () => {
        abandoned = true;
        weStopped = true;
        if (this.recWaiting === begin) this.recWaiting = null;
        try {
          rec?.stop();
        } catch {
          /* it never started, which is stop enough */
        }
      },
    };
  }

  /**
   * Hand the microphone over only once the engine says it has let go.
   *
   * Her second tap proved this on a page with no voice in it at all: a
   * session started while the one before it is still open is aborted on the
   * spot. Waiting a fixed time and hoping was what we did before, and hoping
   * is what failed every line after the first.
   */
  private startWhenFree(go: () => void): void {
    const closing = this.recOpen;
    if (!closing) {
      go();
      return;
    }
    // The slot stays filled until the engine's own goodbye empties it: that is
    // what tells a late report which microphone it is talking about.
    this.recWaiting = go;
    closing.stop();
    window.setTimeout(() => {
      // An engine that never reports closing must not strand her either.
      if (this.recWaiting === go) {
        this.recWaiting = null;
        this.recOpen = null;
        go();
      }
    }, RECOGNITION_RELEASE_MS);
  }

  private releaseRecognition(): void {
    this.recOpen = null;
    const go = this.recWaiting;
    if (go) {
      this.recWaiting = null;
      this.runWhenSettled(go);
    }
  }

  /**
   * Hold anything that wants the microphone until the voice is done and the
   * phone has settled after it. Waiting while it still speaks matters as much
   * as waiting after: both are the same audio session.
   */
  private runWhenSettled(go: () => void, tries = 0): void {
    // Only her phone waits. The desktop has never had this fault, and some
    // engines there leave "speaking" set long after they have gone quiet,
    // which would turn a cure into a stutter on the machine that works.
    const speaking = this.onApplePhone() && (this.synth?.speaking || this.synth?.pending);
    if (speaking && tries < 40) {
      window.setTimeout(() => this.runWhenSettled(go, tries + 1), 200);
      return;
    }
    const wait = this.recQuietUntil - Date.now();
    if (wait > 0) {
      window.setTimeout(go, wait);
      return;
    }
    go();
  }

  private startWhenSettled(go: () => void): void {
    this.runWhenSettled(() => this.startWhenFree(go));
  }
}

export const speechService = new SpeechService();

/**
 * The hands-free loop: hear a line, say it back, be judged, carry on — with
 * nothing to tap and, just as important, nothing to read. Someone driving
 * cannot look at the screen, so every answer this makes is spoken.
 *
 * The decisions live here as pure functions, apart from the player that works
 * the microphone and the voice, because a loop that runs in a moving car is
 * exactly the kind that cannot be tried out by hand.
 */

import { scoreAttempt } from "./score";

/**
 * How well a line must come out before the loop moves on. Deliberately below
 * the screen's own "Ottimo" (0.9): hands-free the line is heard once, often
 * over noise, and a bar that is nearly perfect keeps her on one line instead
 * of moving her through the text.
 */
export const PASS_MARK = 0.8;

/** Rounds of hearing nothing at all before we conclude the microphone is deaf. */
export const DEAF_AFTER = 3;

/** Said aloud rather than shown. Short, and in English: it is a lesson too. */
export const SPOKEN = {
  pass: "Good.",
  retry: "Again.",
  unheard: "I didn't hear you.",
  deaf: "I can't hear you. I'll keep reading, so repeat after me.",
  skipped: "Skipping.",
  finished: "That's the end. Well done.",
} as const;

/** Words that work the loop by voice, since the hands are busy. */
const COMMANDS: Record<string, "next" | "stop"> = {
  next: "next",
  skip: "next",
  "skip it": "next",
  "go on": "next",
  "move on": "next",
  stop: "stop",
  "stop it": "stop",
  quit: "stop",
  enough: "stop",
};

/** Strip a spoken phrase down to bare words, for comparing. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Did she work the loop by voice rather than repeat the line? Only a short
 * utterance counts, and never one whose word is in the line itself — on a line
 * about stopping, "stop" is the exercise, not an instruction.
 */
export function commandIn(transcript: string, line: string): "next" | "stop" | null {
  const said = plain(transcript);
  if (!said || said.split(" ").length > 2) return null;

  const command = COMMANDS[said];
  if (!command) return null;

  const inTheLine = plain(line).split(" ");
  return said.split(" ").some((word) => inTheLine.includes(word)) ? null : command;
}

/**
 * How long to leave the microphone open for one attempt: long enough to say
 * the line unhurried, plus room to draw breath and think. Recognition does not
 * always close itself when a car is quiet, so the loop closes it.
 */
export function listeningWindowMs(line: string): number {
  const words = line.split(/\s+/).filter(Boolean).length;
  // Around two words a second when repeating, and never less than four seconds.
  return Math.max(4000, Math.round(words * 500 + 3000));
}

/**
 * How long to let the audio settle after the app stops speaking, before the
 * microphone is opened. On WebKit the session is reported not to return to
 * recording cleanly when the two are back to back, which would fit an iPhone
 * that hears the first line and nothing after it.
 */
export const MIC_SETTLE_MS = 400;

/** How many times a sleeping microphone is woken inside one listening window. */
export const MAX_RESTARTS = 3;

/**
 * Recognition has closed. Is that her answer, or did the microphone give up?
 *
 * Chrome ends a recognition session on its own after a few seconds of quiet,
 * well before the window she was given runs out. Treating that as an answer
 * told her "I didn't hear you" while she was still drawing breath — and it did
 * so only SOMETIMES, because it depended on how quickly she started speaking.
 *
 * So the window decides when an attempt is over, not the browser's patience.
 * An empty close that we did not ask for means listen again. Bounded, because
 * a microphone that is genuinely dead must not be woken forever.
 */
export function afterRecognitionClosed(input: {
  /** What recognition settled on when it closed. */
  transcript: string;
  /** True when the window ran out and we closed it deliberately. */
  weAskedItToStop: boolean;
  /** Restarts already spent inside this window. */
  restarts: number;
}): "judge" | "listen-again" {
  if (input.transcript.trim()) return "judge";
  if (input.weAskedItToStop) return "judge";
  if (input.restarts >= MAX_RESTARTS) return "judge";
  return "listen-again";
}

/**
 * The browser's error code, said plainly.
 *
 * The code itself is the useful part — it is what decides whether anything can
 * be done — but it means nothing to the person reading it, and she is the one
 * holding the phone where the failure happens.
 */
export function micErrorInItalian(code: string | null): string | null {
  if (!code) return null;
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Il browser non concede il microfono: in questa modalità la richiesta non parte da un tuo tocco.";
    case "no-speech":
      return "Il microfono si è aperto ma non ha sentito nulla.";
    case "audio-capture":
      return "Il microfono del dispositivo non è disponibile.";
    case "network":
      return "Il riconoscimento vocale ha perso la connessione.";
    case "aborted":
      return "L'ascolto è stato interrotto.";
    default:
      return "Il microfono si è fermato.";
  }
}

/** What the page can tell about where it is running. */
export interface Surroundings {
  ios: boolean;
  /** Opened from the Home screen, as an installed app. */
  standalone: boolean;
  /** A browser inside another app, rather than the browser itself. */
  inApp: boolean;
}

export function surroundings(): Surroundings {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return { ios: false, standalone: false, inApp: false };
  }
  const ua = navigator.userAgent;
  const ios =
    /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone =
    (navigator as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches === true;
  // On iOS every real browser is WebKit and says "Safari"; a view embedded in
  // another app does not.
  const inApp = ios && !standalone && !/Safari/.test(ua);
  return { ios, standalone, inApp };
}

/**
 * Why this browser offers no speech recognition, as far as it can be told.
 *
 * "This browser doesn't recognise speech" is true and useless: it names no
 * cause, and two of the causes are things she can undo in a second. On iOS the
 * recogniser is withheld from a page opened off the Home screen, and from a
 * browser living inside another app — in both cases Safari itself still has it.
 */
export function whyNoRecognition(env: Surroundings): string {
  if (env.ios && env.standalone) {
    return "Hai aperto l'app dalla schermata Home: lì iOS toglie il riconoscimento vocale. Aprila in Safari e torna il controllo della pronuncia.";
  }
  if (env.inApp) {
    return "Stai usando un browser dentro un'altra app, dove il microfono non è disponibile. Apri la pagina direttamente in Safari.";
  }
  if (env.ios) {
    // Safari leans on Apple's own speech stack, so it hands out the recogniser
    // only where that stack is switched on. Both of these are her settings —
    // unlike the iOS version, which is the cause she could do nothing about
    // and the one this used to name.
    return "Safari usa il riconoscimento di Apple, che qui risulta spento. Accendi Siri (Impostazioni → Siri) e la dettatura (Impostazioni → Generale → Tastiera → Dettatura), con l'inglese tra le lingue, poi riapri la pagina.";
  }
  return "Questo browser non riconosce la voce.";
}

export interface AttemptInput {
  /** The line she was asked to say. */
  line: string;
  /** What the microphone settled on; empty means it heard nothing. */
  transcript: string;
  /** How many rounds in a row have come back empty, before this one. */
  silences: number;
  /** The bar to clear. */
  passMark?: number;
}

export interface AttemptOutcome {
  /** Spoken before anything else happens. */
  say: string;
  /**
   * repeat: say the line again and listen again.
   * read-only: the microphone is not answering — go on through the deck
   * reading each line and leaving a gap, without judging anything.
   */
  then: "repeat" | "next" | "stop" | "read-only";
  /** The score, when there was something to score. */
  accuracy: number | null;
  /** Rounds of silence after this one. */
  silences: number;
}

/**
 * What the loop does with an attempt. It keeps her on a line until she clears
 * the bar, as she asked — so the way out of a line is to say "next", and the
 * way out of the session is "stop". Hearing nothing is not a failed attempt
 * but a broken ear, and after a few of those the loop stops rather than
 * leaving her talking to a microphone that is not listening.
 */
export function afterAttempt(input: AttemptInput): AttemptOutcome {
  const { line, transcript, silences } = input;
  const passMark = input.passMark ?? PASS_MARK;

  const command = commandIn(transcript, line);
  if (command === "stop") {
    return { say: "", then: "stop", accuracy: null, silences: 0 };
  }
  if (command === "next") {
    return { say: SPOKEN.skipped, then: "next", accuracy: null, silences: 0 };
  }

  if (!transcript.trim()) {
    const now = silences + 1;
    // A microphone that has stopped answering used to end the session. But
    // the lines are still worth hearing and repeating, and she may be somewhere
    // she cannot stop to fix anything, so the mode carries on WITHOUT judging
    // instead of leaving her in silence.
    return now >= DEAF_AFTER
      ? { say: SPOKEN.deaf, then: "read-only", accuracy: null, silences: now }
      : { say: SPOKEN.unheard, then: "repeat", accuracy: null, silences: now };
  }

  const { accuracy } = scoreAttempt(line, transcript);
  return accuracy >= passMark
    ? { say: SPOKEN.pass, then: "next", accuracy, silences: 0 }
    : { say: SPOKEN.retry, then: "repeat", accuracy, silences: 0 };
}

/**
 * Keep the screen awake for the session. A phone that locks mid-line takes the
 * microphone with it, and reaching for it is the one thing this mode exists to
 * avoid. Absent on some browsers, so never let it break the loop.
 */
export async function keepAwake(): Promise<{ release: () => void }> {
  try {
    const anyNav = navigator as Navigator & {
      wakeLock?: { request: (kind: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    const lock = await anyNav.wakeLock?.request("screen");
    return { release: () => void lock?.release().catch(() => {}) };
  } catch {
    return { release: () => {} };
  }
}

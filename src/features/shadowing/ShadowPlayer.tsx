import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Icon, ProgressBar, type IconName } from "@/components/ui";
import {
  TRANSLATOR_NAME,
  hasTranslationConsent,
  isQuotaExhausted,
  setTranslationConsent,
  translateLine,
  type TranslateFailure,
} from "@/services/translation/TranslationService";
import { useSpeech } from "@/hooks/useSpeech";
import { clearedCount, deckPercent, shadowDeckService, weakLines } from "./decks";
import {
  PASS_MARK,
  SPOKEN,
  afterAttempt,
  keepAwake,
  afterRecognitionClosed,
  listeningWindowMs,
  micErrorInItalian,
  surroundings,
  whyNoRecognition,
  MIC_SETTLE_MS,
} from "./handsFree";
import { scoreAttempt, type LineScore } from "./score";
import { dictationHint, onPhone, readyToJudge } from "./dictation";
import { CLEARED_AT, type DeckProgress, type ShadowDeck } from "./types";
import styles from "./shadowing.module.css";

const VERDICT = {
  great: { label: "Ottimo — l'hai detta tutta", cls: styles.great },
  close: { label: "Ci sei quasi", cls: styles.close },
  again: { label: "Riascolta e riprova", cls: styles.again },
} as const;

/** Playback speeds, slowest first. 1 is the voice's own pace. */
const RATES = [0.5, 0.7, 0.85, 1, 1.2, 1.5] as const;
const DEFAULT_RATE_INDEX = RATES.indexOf(1);

function formatRate(rate: number): string {
  return `${rate.toString().replace(".", ",")}×`;
}

type Tone = "plain" | "lead" | "record" | "recording";

/**
 * One round control in the transport bar, with its name under it: the glyphs
 * alone read as a media player, but a learner shouldn't have to guess which
 * circle records.
 */
function TransportButton({
  icon,
  caption,
  title,
  onClick,
  disabled,
  tone = "plain",
  big = false,
}: {
  icon: IconName;
  caption: string;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: Tone;
  big?: boolean;
}) {
  return (
    <div className={styles.transportItem}>
      <button
        type="button"
        className={`${styles.round} ${styles[tone]} ${big ? styles.roundBig : ""}`}
        onClick={onClick}
        disabled={disabled}
        title={title}
        aria-label={title}
      >
        <Icon name={icon} size={big ? 24 : 19} />
      </button>
      <span className={styles.transportCaption}>{caption}</span>
    </div>
  );
}

interface ShadowPlayerProps {
  deck: ShadowDeck;
  onExit: () => void;
}

/**
 * One line at a time: hear it, say it back, see exactly which words came out.
 * The learner drives — nothing advances on its own — but the line is spoken as
 * soon as it appears, so the loop is two clicks (mic on, mic off) per line.
 */
export function ShadowPlayer({ deck, onExit }: ShadowPlayerProps) {
  const {
    canSpeak,
    canListen,
    speak,
    stopSpeaking,
    speaking,
    paused,
    pauseSpeaking,
    resumeSpeaking,
    listening,
    transcript,
    finalTranscript,
    settled,
    micError,
    startListening,
    stopListening,
  } = useSpeech();

  const [progress, setProgress] = useState<DeckProgress>(() =>
    shadowDeckService.progressOf(deck.id),
  );
  /** The run's own order of lines — the whole deck, or just the hard ones. */
  const [order, setOrder] = useState<number[]>(() => deck.lines.map((_, i) => i));
  const [position, setPosition] = useState(() => {
    const saved = shadowDeckService.progressOf(deck.id).index;
    return saved < deck.lines.length ? saved : 0;
  });
  const [score, setScore] = useState<LineScore | null>(null);
  /** True from the moment the mic opens until the attempt has been scored. The
   * transcript outlives the attempt, so without this the next line would be
   * scored against whatever was said on the previous one. */
  const [attempting, setAttempting] = useState(false);
  const [hideText, setHideText] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [finished, setFinished] = useState(false);
  /** Has this line been played yet? Nothing speaks on its own — a browser won't
   * play audio the learner didn't ask for — so "Ascolta" leads until it has. */
  const [heard, setHeard] = useState(false);
  const [audioStalled, setAudioStalled] = useState(false);
  const [rateIndex, setRateIndex] = useState(DEFAULT_RATE_INDEX);
  const [translation, setTranslation] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<TranslateFailure | null>(null);
  const [askConsent, setAskConsent] = useState(false);
  const [quotaOver, setQuotaOver] = useState(() => isQuotaExhausted());

  const lineIndex = order[position];
  const line = deck.lines[lineIndex] ?? "";

  function play(rate = RATES[rateIndex]) {
    setHeard(true);
    setAudioStalled(false);
    speak(line, {
      rate,
      // A late start means the engine was only slow: take the warning back.
      onStart: () => setAudioStalled(false),
      onStall: () => setAudioStalled(true),
    });
  }

  /** Send this one line to the translator and show what comes back. */
  const runTranslation = useCallback(async () => {
    setAskConsent(false);
    setTranslating(true);
    setTranslateError(null);
    const result = await translateLine(line);
    setTranslating(false);
    if (result.ok) setTranslation(result.text);
    else {
      setTranslateError(result.reason);
      if (result.reason === "quota") setQuotaOver(true);
    }
  }, [line]);


  function askToTranslate() {
    if (translation) {
      setTranslation(null); // a second press puts it away
      return;
    }
    if (hasTranslationConsent()) void runTranslation();
    else setAskConsent(true);
  }

  function agreeAndTranslate() {
    setTranslationConsent(true);
    void runTranslation();
  }

  /** Is a line coming out of the speaker right now (as opposed to held)? */
  const playing = speaking && !paused;

  /**
   * One button for the whole playback state: play from the top, hold where it
   * is, then pick up at the same word. Pausing uses the engine's own pause, so
   * nothing is re-read.
   */
  function togglePlay() {
    if (playing) {
      pauseSpeaking();
    } else if (paused) {
      resumeSpeaking();
    } else {
      play();
    }
  }

  /** Step the speed and play again at once, so the change can be heard. */
  function changeRate(step: number) {
    const next = Math.min(RATES.length - 1, Math.max(0, rateIndex + step));
    if (next === rateIndex) return;
    setRateIndex(next);
    if (canSpeak) play(RATES[next]);
  }

  /** Score the attempt as soon as recognition stops with something in hand. */
  useEffect(() => {
    // Judge the settled transcript, never a part-heard one.
    if (!attempting || listening || !finalTranscript) return;
    setAttempting(false);
    const result = scoreAttempt(line, finalTranscript);
    setScore(result);
    setRevealed(true);
    setProgress(shadowDeckService.recordAttempt(deck.id, lineIndex, result.accuracy));
  }, [attempting, listening, finalTranscript, line, deck.id, lineIndex]);

  const goTo = useCallback(
    (raw: number) => {
      const next = Math.max(0, raw);
      stopSpeaking(); // never carry a half-said (or paused) line into the next
      setTranslation(null);
      setTranslateError(null);
      setAskConsent(false);
      setScore(null);
      setAttempting(false);
      setRevealed(false);
      setHeard(false);
      if (next >= order.length) {
        setFinished(true);
        return;
      }
      setPosition(next);
      // Only a straight run through the deck is worth resuming from.
      if (order.length === deck.lines.length) shadowDeckService.setIndex(deck.id, order[next]);
    },
    [order, deck.id, deck.lines.length, stopSpeaking],
  );

  // ——— Repeating by dictation: the way that works on her phone ———
  //
  // Her iPhone gives this page silence at the lowest level there is, so the
  // microphone road is closed there however it is driven. The keyboard's own
  // dictation is a different machine and still open, and the scoring never
  // cared where the words came from.
  const device = {
    userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent,
    maxTouchPoints: typeof navigator === "undefined" ? 0 : navigator.maxTouchPoints,
  };
  const phone = onPhone(device);
  const [dictated, setDictated] = useState("");

  // A new line deserves an empty box, never the last line's words.
  useEffect(() => {
    setDictated("");
  }, [lineIndex]);

  const feedbackRef = useRef<HTMLDivElement | null>(null);

  function judgeDictated() {
    const said = dictated.trim();
    if (!readyToJudge(said)) return;
    stopSpeaking();
    setAttempting(false);
    const result = scoreAttempt(line, said);
    setScore(result);
    setRevealed(true);
    setProgress(shadowDeckService.recordAttempt(deck.id, lineIndex, result.accuracy));
    // Dictating means the keyboard is up, and the verdict lands behind it.
    // Putting it away and bringing the verdict to her is the difference
    // between an answer and an answer she has to go looking for.
    if (typeof document !== "undefined") {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement) focused.blur();
    }
    window.setTimeout(() => {
      feedbackRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 60);
  }

  function toggleMic() {
    if (listening) {
      stopListening();
    } else {
      // Silence the speaker first, or the microphone records the app reading.
      stopSpeaking();
      setScore(null);
      setAttempting(true);
      startListening();
    }
  }

  // ——— Hands-free: the whole loop with nothing to tap and nothing to read ———

  type Phase = "off" | "say" | "listen" | "judge";
  const [phase, setPhase] = useState<Phase>("off");
  // Bumped to re-enter a phase for the same line, so a retry starts afresh.
  const [turn, setTurn] = useState(0);
  const [spoken, setSpoken] = useState("");
  /**
   * The last attempt judged, kept across the move to the next line: at the
   * hands busy she cannot watch the moment it happens, so it has to still be
   * there at the next glance.
   */
  const [lastAttempt, setLastAttempt] = useState<{ percent: number; heard: string } | null>(null);
  const silences = useRef(0);
  const timer = useRef<number | null>(null);
  const wakeLock = useRef<{ release: () => void } | null>(null);
  // The settle count when this round of listening began. Recognition hands over
  // what it heard a moment after it closes, so the loop waits for this to move
  // rather than for the microphone to go quiet.
  const settledAtStart = useRef(0);
  const backstop = useRef<number | null>(null);
  /** True once the window is up and we have closed the microphone ourselves. */
  const closing = useRef(false);
  /** Wake-ups spent on a microphone that fell asleep inside this window. */
  const restarts = useRef(0);
  /** The microphone stopped answering: read the rest of the deck instead. */
  const [micDead, setMicDead] = useState(false);

  // The loop reads these rather than closing over them, so a step that starts
  // now still acts on where we are when it finishes.
  const lineRef = useRef(line);
  lineRef.current = line;
  const positionRef = useRef(position);
  positionRef.current = position;
  const heardRef = useRef(finalTranscript);
  heardRef.current = finalTranscript;
  const rateRef = useRef(rateIndex);
  rateRef.current = rateIndex;
  const settledRef = useRef(settled);
  settledRef.current = settled;

  const clearTimer = useCallback(() => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const stopHandsFree = useCallback(() => {
    clearTimer();
    setPhase("off");
    setSpoken("");
    stopListening();
    stopSpeaking();
    wakeLock.current?.release();
    wakeLock.current = null;
  }, [clearTimer, stopListening, stopSpeaking]);

  const startHandsFree = useCallback(() => {
    silences.current = 0;
    setMicDead(false);
    setScore(null);
    setLastAttempt(null);
    setAttempting(false);
    void keepAwake().then((lock) => {
      wakeLock.current = lock;
    });
    setTurn((t) => t + 1);
    setPhase("say");
  }, []);

  /** Say this line again from the top (a retry, or the next line). */
  const sayAgain = useCallback(() => {
    setTurn((t) => t + 1);
    setPhase("say");
  }, []);

  /**
   * Leave this line. The end of the deck is announced rather than shown: she
   * is driving, and silence would leave her waiting for a line that never comes.
   */
  const moveOn = useCallback(() => {
    if (positionRef.current + 1 >= order.length) {
      // Say goodbye BEFORE leaving the line behind. Moving first tears down the
      // view that is speaking, and the farewell was swallowed — which left her
      // waiting in silence for a line that was never coming.
      setSpoken(SPOKEN.finished);
      speak(SPOKEN.finished, {
        rate: 1,
        onEnd: () => {
          goTo(order.length);
          stopHandsFree();
        },
      });
      return;
    }
    goTo(positionRef.current + 1);
    sayAgain();
  }, [order.length, goTo, speak, stopHandsFree, sayAgain]);

  /** Say the line, then open the microphone for the answer. */
  useEffect(() => {
    if (phase !== "say") return;
    setSpoken(lineRef.current);
    speak(lineRef.current, {
      rate: RATES[rateRef.current],
      // A mode she is not watching must not fail in silence: if the engine
      // takes the line and stays mute, say so on screen. Sound arriving late
      // takes the warning back.
      onStart: () => setAudioStalled(false),
      onStall: () => setAudioStalled(true),
      onEnd: () => setPhase("listen"),
    });
  }, [phase, turn, speak]);

  /** Listen for one window's worth, then close the microphone ourselves. */
  useEffect(() => {
    if (phase !== "listen") return;
    settledAtStart.current = settledRef.current;
    closing.current = false;
    restarts.current = 0;
    // Never record the app's own voice.
    stopSpeaking();
    if (!canListen || micDead) {
      // No recognition here (an iPhone, say): leave a gap to repeat into, then
      // carry on. Nothing can be judged, so nothing keeps her on a line.
      timer.current = window.setTimeout(moveOn, listeningWindowMs(lineRef.current));
      return clearTimer;
    }
    // Let the audio settle before opening the microphone: see MIC_SETTLE_MS.
    // Her window starts after it, so the pause costs her no speaking time.
    timer.current = window.setTimeout(() => {
      startListening();
      timer.current = window.setTimeout(() => {
        closing.current = true;
        stopListening();
        // If recognition never reports back at all, judge anyway rather than
        // leaving her talking into a loop that has quietly stalled.
        backstop.current = window.setTimeout(() => setPhase("judge"), 2500);
      }, listeningWindowMs(lineRef.current));
    }, MIC_SETTLE_MS);
    return () => {
      clearTimer();
      if (backstop.current != null) window.clearTimeout(backstop.current);
      backstop.current = null;
    };
  }, [
    phase,
    turn,
    canListen,
    micDead,
    startListening,
    stopListening,
    stopSpeaking,
    clearTimer,
    moveOn,
  ]);

  /** Recognition has handed over what it heard: now it can be judged. */
  useEffect(() => {
    if (phase !== "listen" || !canListen || micDead) return;
    if (settled === settledAtStart.current) return; // nothing reported yet
    // A microphone that closed itself on silence has not answered anything.
    if (
      afterRecognitionClosed({
        transcript: heardRef.current,
        weAskedItToStop: closing.current,
        restarts: restarts.current,
      }) === "listen-again"
    ) {
      restarts.current += 1;
      settledAtStart.current = settled; // this report is spent
      startListening();
      return;
    }
    clearTimer();
    if (backstop.current != null) window.clearTimeout(backstop.current);
    backstop.current = null;
    setPhase("judge");
  }, [phase, settled, canListen, micDead, clearTimer, startListening]);

  /** Say how it went, then either stay on this line or move on. */
  useEffect(() => {
    if (phase !== "judge") return;

    const said = heardRef.current;
    const outcome = afterAttempt({
      line: lineRef.current,
      transcript: said,
      silences: silences.current,
    });
    silences.current = outcome.silences;

    if (outcome.accuracy != null) {
      const result = scoreAttempt(lineRef.current, said);
      setScore(result);
      setRevealed(true);
      setLastAttempt({ percent: Math.round(result.accuracy * 100), heard: said });
      setProgress(shadowDeckService.recordAttempt(deck.id, order[positionRef.current], result.accuracy));
    }

    const carryOn = () => {
      if (outcome.then === "stop") stopHandsFree();
      else if (outcome.then === "read-only") {
        setMicDead(true);
        moveOn();
      }
      else if (outcome.then === "next") moveOn();
      else sayAgain(); // stay on this line, as she asked
    };

    if (!outcome.say) {
      carryOn();
      return;
    }
    setSpoken(outcome.say);
    speak(outcome.say, { rate: 1, onEnd: carryOn });
  }, [phase, speak, stopHandsFree, moveOn, sayAgain, order, deck.id]);

  /** Leaving the page, or the deck, must not leave a microphone open. */
  useEffect(() => stopHandsFree, [stopHandsFree]);

  /** Re-run only the lines that are still shaky, weakest first. */
  function practiseWeak() {
    stopSpeaking();
    const weak = weakLines(deck, progress);
    if (weak.length === 0) return;
    setOrder(weak);
    setPosition(0);
    setScore(null);
    setAttempting(false);
    setRevealed(false);
    setHeard(false);
    setFinished(false);
  }

  function restartAll() {
    stopSpeaking();
    setOrder(deck.lines.map((_, i) => i));
    setPosition(0);
    setScore(null);
    setAttempting(false);
    setRevealed(false);
    setHeard(false);
    setFinished(false);
    shadowDeckService.restart(deck.id);
  }

  if (finished) {
    const cleared = clearedCount(progress);
    const weak = weakLines(deck, progress);
    return (
      <div className={styles.player}>
        <button type="button" className={styles.back} onClick={onExit}>
          ← Tutti i testi
        </button>
        <div className={styles.summary}>
          <h2>Fine del giro</h2>
          {/* A dead microphone reads the deck to the end, so THIS is the screen
              she lands on when it fails. The reason has to be here too, or it
              is shown only where she never arrives. */}
          {micError && (
            <p className={styles.micWhy}>
              <strong>Microfono:</strong> {micErrorInItalian(micError)}{" "}
              <code className={styles.micCode}>{micError}</code>
            </p>
          )}
          <p className={styles.summaryStat}>
            <strong>{cleared}</strong> {cleared === 1 ? "frase" : "frasi"} su {deck.lines.length}{" "}
            {cleared === 1 ? "detta" : "dette"} per intero ({deckPercent(deck, progress)}%)
          </p>
          <ProgressBar value={deckPercent(deck, progress)} label="Frasi completate" />
          {weak.length > 0 ? (
            <>
              <p className={styles.muted}>
                {weak.length}{" "}
                {weak.length === 1 ? "frase è ancora incerta" : "frasi sono ancora incerte"}.
              </p>
              <ul className={styles.weakList}>
                {weak.slice(0, 5).map((i) => (
                  <li key={i}>
                    <span className={styles.weakPct}>
                      {Math.round((progress.best[i] ?? 0) * 100)}%
                    </span>
                    {deck.lines[i]}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className={styles.muted}>Tutto il testo è stato ripetuto per intero. Bravissima.</p>
          )}
          <div className={styles.summaryActions}>
            {weak.length > 0 && (
              <Button variant="primary" onClick={practiseWeak}>
                Allena le frasi difficili
              </Button>
            )}
            <Button onClick={restartAll}>Ricomincia da capo</Button>
          </div>
        </div>
      </div>
    );
  }

  const showText = !hideText || revealed;
  const best = progress.best[lineIndex] ?? 0;

  if (phase !== "off") {
    const shown = spoken || line;
    // Long lines step down a size or two, so the whole thing is always on
    // screen at once: scrolling needs a hand, which is the whole point here.
    const lineSize =
      shown.length > 80 ? styles.drivingLineS : shown.length > 40 ? styles.drivingLineM : "";
    return (
      <div
        className={`${styles.player} ${styles.driving} ${
          phase === "listen" ? styles.drivingSpeak : ""
        }`}
      >
        <span className={styles.drivingState} aria-live="polite">
          {phase === "say" && "Ascolta"}
          {phase === "listen" && (canListen ? "Parla ora" : "Ripeti ad alta voce")}
          {phase === "judge" && "Controllo"}
        </span>
        <p className={`${styles.drivingLine} ${lineSize}`}>{shown}</p>
        <span className={styles.drivingCount}>
          frase {position + 1} di {order.length}
        </span>

        {lastAttempt && (
          <div className={styles.drivingHeard}>
            <span
              className={`${styles.drivingPercent} ${
                lastAttempt.percent >= Math.round(PASS_MARK * 100) ? styles.drivingPass : ""
              }`}
            >
              {lastAttempt.percent}%
            </span>
            <span className={styles.drivingHeardText}>
              {lastAttempt.heard ? `“${lastAttempt.heard}”` : "non ho sentito nulla"}
            </span>
          </div>
        )}

        <button type="button" className={styles.drivingStop} onClick={stopHandsFree}>
          Torna ai comandi
        </button>
        {audioStalled && (
          <span className={styles.drivingMute}>
            Non esce audio. Controlla il tasto silenzioso e il volume.
          </span>
        )}
        {micDead && micError && (
          <span className={styles.drivingMute}>
            {micErrorInItalian(micError)} <code>{micError}</code>
          </span>
        )}
        <span className={styles.drivingHint}>
          Di' <em>next</em> per saltare, <em>stop</em> per chiudere
        </span>
      </div>
    );
  }

  return (
    <div className={styles.player}>
      <div className={styles.playerHead}>
        <button type="button" className={styles.back} onClick={onExit}>
          ← Tutti i testi
        </button>
        <span className={styles.counter}>
          {order.length === deck.lines.length ? "Frase" : "Frase difficile"} {position + 1} di{" "}
          {order.length}
        </span>
      </div>
      <ProgressBar
        value={((position + 1) / order.length) * 100}
        label={`Frase ${position + 1} di ${order.length}`}
      />

      <div className={styles.lineBox}>
        {showText ? (
          score ? (
            <p className={styles.line}>
              {score.target.map((w, i) => (
                <span key={i} className={w.status === "hit" ? styles.hit : styles.missed}>
                  {w.text}{" "}
                </span>
              ))}
            </p>
          ) : (
            <p className={styles.line}>{line}</p>
          )
        ) : (
          <button type="button" className={styles.hidden} onClick={() => setRevealed(true)}>
            Testo nascosto — ascolta e ripeti, oppure tocca per vederlo
          </button>
        )}
        {best >= CLEARED_AT && <span className={styles.clearedTag}>già detta per intero</span>}
      </div>

      <div className={styles.wordsRow}>
        <button
          type="button"
          className={styles.wordsToggle}
          onClick={askToTranslate}
          disabled={translating}
        >
          {translating ? "Traduco…" : translation ? "Nascondi la traduzione" : "Traduci la frase"}
        </button>
      </div>

      {askConsent && (
        <div className={styles.consent}>
          <p className={styles.consentText}>
            Per tradurre la frase intera serve un servizio esterno: la frase viene inviata a{" "}
            {TRANSLATOR_NAME} (gratuito, senza account). Tutto il resto dell'app resta sul tuo
            dispositivo, e la traduzione parte solo quando la chiedi tu.
          </p>
          <div className={styles.consentButtons}>
            <button type="button" className={styles.consentYes} onClick={agreeAndTranslate}>
              Va bene, traduci
            </button>
            <button
              type="button"
              className={styles.consentNo}
              onClick={() => setAskConsent(false)}
            >
              No, lascia stare
            </button>
          </div>
        </div>
      )}

      {translation && (
        <div className={styles.translation}>
          <p className={styles.translationText}>{translation}</p>
          <p className={styles.wordsNote}>traduzione automatica · {TRANSLATOR_NAME}</p>
        </div>
      )}

      {quotaOver && (
        <p className={styles.quotaBanner}>
          Hai raggiunto il limite giornaliero di traduzioni gratuite di {TRANSLATOR_NAME}. Riprende
          domani; le frasi già tradotte restano disponibili, e il vocabolario dell'app funziona
          come sempre.
        </p>
      )}

      {translateError && !quotaOver && (
        <p className={styles.translateError}>
          {translateError === "offline"
            ? "Senza connessione non posso tradurre. Le frasi già tradotte restano disponibili."
            : translateError === "quota"
              ? `${TRANSLATOR_NAME} ha finito le traduzioni gratuite per oggi. Riprova domani.`
              : "La traduzione non è riuscita. Riprova fra poco."}
        </p>
      )}


      <div className={styles.transport}>
        <TransportButton
          icon="prev"
          caption="Precedente"
          title="Torna alla frase prima e riascoltala"
          onClick={() => goTo(position - 1)}
          disabled={position === 0}
        />
        <TransportButton
          icon={playing ? "pause" : "play"}
          caption={playing ? "Pausa" : paused ? "Riprendi" : "Ascolta"}
          title={
            playing
              ? "Metti in pausa"
              : paused
                ? "Riprendi da dove si era fermata"
                : "Riproduci questa frase"
          }
          onClick={togglePlay}
          disabled={!canSpeak}
          tone={heard && !paused ? "plain" : "lead"}
          big
        />
        {canListen && (
          <TransportButton
            icon="mic"
            caption={listening ? "Ho finito" : "Ripeti"}
            title={listening ? "Tocca quando hai finito di parlare" : "Registra la tua ripetizione"}
            onClick={toggleMic}
            tone={listening ? "recording" : "record"}
            big
          />
        )}
        <TransportButton
          icon="next"
          caption={position + 1 >= order.length ? "Fine" : "Avanti"}
          title={position + 1 >= order.length ? "Chiudi il giro" : "Passa alla frase dopo"}
          onClick={() => goTo(position + 1)}
          tone={score ? "lead" : "plain"}
        />
      </div>

      <div className={styles.speed}>
        <button
          type="button"
          className={styles.speedStep}
          onClick={() => changeRate(-1)}
          disabled={rateIndex === 0}
          title="Più lento"
          aria-label="Più lento"
        >
          <Icon name="rewind" size={15} />
        </button>
        <span className={styles.speedValue} aria-live="polite">
          {formatRate(RATES[rateIndex])}
        </span>
        <button
          type="button"
          className={styles.speedStep}
          onClick={() => changeRate(1)}
          disabled={rateIndex === RATES.length - 1}
          title="Più veloce"
          aria-label="Più veloce"
        >
          <Icon name="forward" size={15} />
        </button>
      </div>

      <div className={styles.dictate}>
        <p className={styles.dictateHint}>
          <strong>Ripeti dettando</strong>
          <span>{dictationHint(device)}</span>
        </p>
        <textarea
          className={styles.dictateBox}
          value={dictated}
          onChange={(e) => setDictated(e.target.value)}
          placeholder={phone ? "🎤 poi parla…" : "quello che hai ripetuto…"}
          rows={2}
          aria-label="Quello che hai ripetuto"
        />
        <button
          type="button"
          className={styles.dictateGo}
          onClick={judgeDictated}
          disabled={!readyToJudge(dictated)}
        >
          Correggi quello che ho detto
        </button>
      </div>

      <button type="button" className={styles.hfStart} onClick={startHandsFree}>
        <Icon name="repeat" size={24} />
        <span>
          <strong>Mani libere</strong>
          <span className={styles.hfSub}>quando non vuoi toccare i pulsanti</span>
        </span>
      </button>

      {micError && (
        <p className={styles.micWhy}>
          <strong>Microfono:</strong> {micErrorInItalian(micError)}{" "}
          <code className={styles.micCode}>{micError}</code>
        </p>
      )}

      <details className={styles.hfHow}>
        <summary>Come funziona</summary>
        <p>
          L'app dice la frase, ti ascolta, ti risponde a voce e va avanti da sé: non devi
          toccare né guardare lo schermo. Resta sulla stessa frase finché non la ripeti
          abbastanza bene — soglia {Math.round(PASS_MARK * 100)}%. Per passare oltre di'{" "}
          <em>next</em>; per chiudere, <em>stop</em>.
        </p>
      </details>

      {audioStalled && (
        <div className={styles.warnBox}>
          <p className={styles.warn}>
            Il browser ha accettato la frase ma non l'ha pronunciata. Premi di nuovo Ascolta:
            spesso basta a sbloccare il motore vocale. Se resta muto, controlla il volume e prova
            in Chrome
            o Safari — nei browser incorporati in un'altra app la voce non funziona.
          </p>
        </div>
      )}

      {!canListen && (
        <p className={styles.note}>
          {whyNoRecognition(surroundings())} Puoi comunque ascoltare e ripetere ad alta voce, poi
          passare avanti.
        </p>
      )}

      {score && (
        <div className={styles.feedback} ref={feedbackRef}>
          <div className={`${styles.verdict} ${VERDICT[score.verdict].cls}`}>
            {VERDICT[score.verdict].label} · {Math.round(score.accuracy * 100)}%
          </div>
          {(finalTranscript || transcript) && (
            <p className={styles.heard}>Ho sentito: “{finalTranscript || transcript}”</p>
          )}
          {score.extra.length > 0 && (
            <p className={styles.extra}>In più: {score.extra.join(" · ")}</p>
          )}
        </div>
      )}

      <div className={styles.options}>
        <label>
          <input
            type="checkbox"
            checked={hideText}
            onChange={(e) => {
              setHideText(e.target.checked);
              setRevealed(false);
            }}
          />
          Nascondi il testo (solo ascolto)
        </label>
      </div>
    </div>
  );
}

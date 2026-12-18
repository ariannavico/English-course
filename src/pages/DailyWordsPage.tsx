import { useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Icon } from "@/components/ui";
import {
  TRANSLATOR_NAME,
  hasTranslationConsent,
  isQuotaExhausted,
  setTranslationConsent,
  translateLine,
  type TranslateFailure,
} from "@/services/translation/TranslationService";
import { useSpeech } from "@/hooks/useSpeech";
import {
  dayKey,
  nextSpare,
  phrasalPool,
  pickDaily,
  wordPool,
  type DailyWord,
} from "@/features/daily/dailyWords";
import { learnedIds, setLearned } from "@/features/daily/dailyStore";
import styles from "./daily.module.css";

const DAYS = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const MONTHS = [
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
];

function inItalian(now: Date): string {
  return `${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`;
}

/**
 * Five new words a day: three phrasal verbs and two other words.
 *
 * The same five all day, a new five tomorrow, and the ones she has marked as
 * learned step aside for ones she has not met. Each carries its meaning, a
 * sentence that uses it, a voice to hear it in, and a translation of that
 * sentence when she wants one.
 */
export function DailyWordsPage() {
  const now = new Date();
  const day = dayKey(now);
  const { canSpeak, speak } = useSpeech();

  const [learned, setLearnedList] = useState<string[]>(() => learnedIds());
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translating, setTranslating] = useState<string | null>(null);
  const [failures, setFailures] = useState<Record<string, TranslateFailure>>({});
  const [askFor, setAskFor] = useState<DailyWord | null>(null);
  // The Italian of the word itself is out of sight by default: the point is
  // to reach the meaning through English and through the sentence, not to
  // read a label. It is one tap away for when that genuinely fails.
  const [showIt, setShowIt] = useState<string[]>([]);
  const [quotaOver, setQuotaOver] = useState(() => isQuotaExhausted());

  // Reading the whole reference is not free, and nothing about it changes
  // while she studies.
  const phrasal = useMemo(() => phrasalPool(), []);
  const plain = useMemo(() => wordPool(), []);

  // The day's five are chosen once: marking one learned must not reshuffle the
  // morning under her hands, so the list is not recomputed as she works.
  const [picked, setPicked] = useState(() => {
    const atOpening = learnedIds();
    return pickDaily({ day, phrasal: phrasalPool(), words: wordPool(), learned: atOpening }).words;
  });
  const [nothingLeft, setNothingLeft] = useState(false);

  const doneToday = useMemo(
    () => picked.filter((w) => learned.includes(w.id)).length,
    [picked, learned],
  );

  function toggleLearned(word: DailyWord) {
    setLearnedList(setLearned(word.id, !learned.includes(word.id)));
  }

  /**
   * She already knew this one. It is put away for good, and the slot is filled
   * at once — a morning has five places and a word she knows is not worth one
   * of them.
   */
  function alreadyKnown(word: DailyWord) {
    const known = setLearned(word.id, true);
    setLearnedList(known);
    const spare = nextSpare({
      day,
      pool: word.kind === "phrasal" ? phrasal : plain,
      salt: word.kind,
      away: [...picked.map((w) => w.id), ...known],
    });
    if (!spare) {
      setNothingLeft(true);
      return;
    }
    setPicked((list) => list.map((w) => (w.id === word.id ? spare : w)));
  }

  async function runTranslation(word: DailyWord) {
    setAskFor(null);
    setTranslating(word.id);
    setFailures((f) => ({ ...f, [word.id]: undefined as unknown as TranslateFailure }));
    const result = await translateLine(word.example);
    setTranslating(null);
    if (result.ok) {
      setTranslations((t) => ({ ...t, [word.id]: result.text }));
      return;
    }
    setFailures((f) => ({ ...f, [word.id]: result.reason }));
    if (result.reason === "quota") setQuotaOver(true);
  }

  function askToTranslate(word: DailyWord) {
    if (translations[word.id]) {
      setTranslations((t) => {
        const next = { ...t };
        delete next[word.id];
        return next;
      });
      return;
    }
    // We wrote this sentence's Italian ourselves, so nothing need leave the
    // phone and the free daily allowance stays for the sentences that need it.
    if (word.exampleIt) {
      setTranslations((t) => ({ ...t, [word.id]: word.exampleIt as string }));
      return;
    }
    if (hasTranslationConsent()) void runTranslation(word);
    else setAskFor(word);
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Parole del giorno"
        description={`${inItalian(now)} · cinque parole nuove: tre phrasal verb e due parole. Domani cambiano.`}
      />

      <p className={styles.counter} aria-live="polite">
        <strong>
          {doneToday} di {picked.length}
        </strong>{" "}
        {doneToday === picked.length ? "— fatto per oggi." : "imparate"}
      </p>

      <ol className={styles.list}>
        {picked.map((word) => {
          const known = learned.includes(word.id);
          const shown = translations[word.id];
          const failed = failures[word.id];
          return (
            <li key={word.id} className={`${styles.card} ${known ? styles.known : ""}`}>
              <div className={styles.kind}>
                {word.kind === "phrasal" ? "phrasal verb" : "parola"}
              </div>

              <div className={styles.wordRow}>
                <h2 className={styles.word}>{word.word}</h2>
                <button
                  type="button"
                  className={styles.say}
                  onClick={() => speak(word.word)}
                  disabled={!canSpeak}
                  title={`Ascolta come si dice “${word.word}”`}
                  aria-label={`Ascolta come si dice ${word.word}`}
                >
                  <Icon name="volume" size={20} />
                </button>
              </div>

              {word.en ? (
                <p className={styles.meaning}>{word.en}</p>
              ) : (
                <p className={styles.definition}>
                  Che cosa vuol dire? Traduci la frase qui sotto e guardala in contesto.
                </p>
              )}

              {showIt.includes(word.id) ? (
                <p className={styles.italian}>{word.it}</p>
              ) : (
                <button
                  type="button"
                  className={styles.revealIt}
                  onClick={() => setShowIt((ids) => [...ids, word.id])}
                >
                  non ci arrivo — mostra l'italiano
                </button>
              )}

              <div className={styles.exampleBlock}>
                <p className={styles.example}>{word.example}</p>
                <button
                  type="button"
                  className={styles.sayLine}
                  onClick={() => speak(word.example)}
                  disabled={!canSpeak}
                  title="Ascolta la frase"
                  aria-label="Ascolta la frase"
                >
                  <Icon name="volume" size={16} /> frase
                </button>
              </div>

              <button
                type="button"
                className={styles.translate}
                onClick={() => askToTranslate(word)}
                disabled={translating === word.id || (quotaOver && !word.exampleIt && !shown)}
              >
                {translating === word.id
                  ? "Traduco…"
                  : shown
                    ? "Nascondi la traduzione"
                    : "Traduci la frase"}
              </button>

              {shown && (
                <p className={styles.translated}>
                  {shown}
                  <span className={styles.source}>
                    {word.exampleIt ? "traduzione nostra" : `traduzione automatica · ${TRANSLATOR_NAME}`}
                  </span>
                </p>
              )}

              {failed === "offline" && (
                <p className={styles.problem}>Sei senza rete: la traduzione arriva quando torni online.</p>
              )}
              {failed === "quota" && (
                <p className={styles.problem}>
                  {TRANSLATOR_NAME} ha finito le traduzioni gratuite per oggi. Riprova domani.
                </p>
              )}
              {failed === "failed" && (
                <p className={styles.problem}>La traduzione non è riuscita. Riprova fra poco.</p>
              )}

              <div className={styles.verdicts}>
                <button
                  type="button"
                  className={known ? styles.unlearn : styles.learn}
                  onClick={() => toggleLearned(word)}
                >
                  {known ? "✓ imparata — togli il segno" : "L'ho imparata"}
                </button>
                {!known && (
                  <button
                    type="button"
                    className={styles.knewIt}
                    onClick={() => alreadyKnown(word)}
                    title="Toglila e dammene un'altra al suo posto"
                  >
                    La so già
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {askFor && (
        <div className={styles.consent}>
          <p>
            Per tradurre la frase serve un servizio esterno: la frase viene inviata a{" "}
            {TRANSLATOR_NAME} (gratuito, senza account). Nient'altro di tuo esce dal dispositivo, e
            parte solo quando lo chiedi tu.
          </p>
          <div className={styles.consentButtons}>
            <button
              type="button"
              className={styles.consentYes}
              onClick={() => {
                setTranslationConsent(true);
                void runTranslation(askFor);
              }}
            >
              Va bene, traduci
            </button>
            <button type="button" className={styles.consentNo} onClick={() => setAskFor(null)}>
              No, lascia stare
            </button>
          </div>
        </div>
      )}

      {nothingLeft && (
        <p className={styles.problem}>
          Per oggi non ho altre parole nuove di quel tipo da darti: hai finito la scorta.
        </p>
      )}

      <p className={styles.footnote}>
        Le parole segnate come imparate non tornano domani, finché ce ne sono di nuove.
      </p>
    </div>
  );
}

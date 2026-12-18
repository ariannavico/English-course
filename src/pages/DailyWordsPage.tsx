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

/**
 * The interface speaks English, like the subject it teaches. Only the
 * translation comes back in the learner's own language, which is a setting
 * rather than a fact of the code — see learnerLanguage.
 */
function longDate(now: Date): string {
  return now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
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
        title="Words of the day"
        description={`${longDate(now)} · five new words: three phrasal verbs and two others. New ones tomorrow.`}
      />

      <p className={styles.counter} aria-live="polite">
        <strong>
          {doneToday} of {picked.length}
        </strong>{" "}
        {doneToday === picked.length ? "— done for today." : "learned"}
      </p>

      <ol className={styles.list}>
        {picked.map((word) => {
          const known = learned.includes(word.id);
          const shown = translations[word.id];
          const failed = failures[word.id];
          return (
            <li key={word.id} className={`${styles.card} ${known ? styles.known : ""}`}>
              <div className={styles.kind}>
                {word.kind === "phrasal" ? "phrasal verb" : "word"}
              </div>

              <div className={styles.wordRow}>
                <h2 className={styles.word}>{word.word}</h2>
                <button
                  type="button"
                  className={styles.say}
                  onClick={() => speak(word.word)}
                  disabled={!canSpeak}
                  title={`Hear “${word.word}”`}
                  aria-label={`Hear ${word.word}`}
                >
                  <Icon name="volume" size={20} />
                </button>
              </div>

              {word.en && <p className={styles.meaning}>{word.en}</p>}

              <div className={styles.exampleBlock}>
                <p className={styles.example}>{word.example}</p>
                <button
                  type="button"
                  className={styles.sayLine}
                  onClick={() => speak(word.example)}
                  disabled={!canSpeak}
                  title="Hear the sentence"
                  aria-label="Hear the sentence"
                >
                  <Icon name="volume" size={16} /> sentence
                </button>
              </div>

              <button
                type="button"
                className={styles.translate}
                onClick={() => askToTranslate(word)}
                disabled={translating === word.id || (quotaOver && !word.exampleIt && !shown)}
              >
                {translating === word.id ? "Translating…" : shown ? "Hide" : "Translate"}
              </button>

              {shown && (
                <p className={styles.translated}>
                  {shown}
                  <span className={styles.italian}>{word.word} · {word.it}</span>
                  <span className={styles.source}>
                    {word.exampleIt ? "our translation" : `machine translation · ${TRANSLATOR_NAME}`}
                  </span>
                </p>
              )}

              {failed === "offline" && (
                <p className={styles.problem}>You are offline — the translation will come when you are back.</p>
              )}
              {failed === "quota" && (
                <p className={styles.problem}>
                  {TRANSLATOR_NAME} has used up today's free translations. Try again tomorrow.
                </p>
              )}
              {failed === "failed" && (
                <p className={styles.problem}>That translation did not come through. Try again shortly.</p>
              )}

              <div className={styles.verdicts}>
                <button
                  type="button"
                  className={known ? styles.unlearn : styles.learn}
                  onClick={() => toggleLearned(word)}
                >
                  {known ? "✓ learned — undo" : "I learned it"}
                </button>
                {!known && (
                  <button
                    type="button"
                    className={styles.knewIt}
                    onClick={() => alreadyKnown(word)}
                    title="Drop it and give me another one instead"
                  >
                    I know this one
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
            Translating a sentence needs an outside service: the sentence is sent to{" "}
            {TRANSLATOR_NAME} (free, no account). Nothing else of yours leaves this device, and
            nothing is sent unless you ask for it.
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
              Yes, translate
            </button>
            <button type="button" className={styles.consentNo} onClick={() => setAskFor(null)}>
              No, leave it
            </button>
          </div>
        </div>
      )}

      {nothingLeft && (
        <p className={styles.problem}>
          No more new words of that kind today — you have been through them all.
        </p>
      )}

      <p className={styles.footnote}>
        Words you mark as learned will not come back tomorrow, as long as new ones remain.
      </p>
    </div>
  );
}

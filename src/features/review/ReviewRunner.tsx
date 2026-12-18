import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Icon } from "@/components/ui";
import { reviewService } from "@/services";
import type { ReviewGrade, ReviewItem, ReviewMode } from "@/types";
import { SpeakButton } from "@/components/learning/SpeakButton";
import { PronounceCheck } from "@/features/pronunciation/PronounceCheck";
import { loadLexis } from "@/data/lexis";
import { resolveCard } from "./resolve";
import styles from "./review.module.css";

const MODE_LABEL: Record<ReviewMode, string> = {
  recognition: "Recognition",
  recall: "Production",
};

const GRADES: { grade: ReviewGrade; label: string; tone: string }[] = [
  { grade: "again", label: "Again", tone: styles.again },
  { grade: "hard", label: "Hard", tone: styles.hard },
  { grade: "good", label: "Good", tone: styles.good },
  { grade: "easy", label: "Easy", tone: styles.easy },
];

const QUEUE_LIMIT = 20;

/** Spaced-repetition review session. Pick an ability, then work through the due
 * queue: see the prompt, reveal the answer, grade how well you knew it. */
export function ReviewRunner() {
  const [mode, setMode] = useState<ReviewMode | null>(null);
  const [queue, setQueue] = useState<ReviewItem[]>([]);
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [done, setDone] = useState(0);
  const [preparing, setPreparing] = useState(false);

  const recognitionDue = reviewService.dueCount(new Date(), "recognition");
  const recallDue = reviewService.dueCount(new Date(), "recall");
  const totalTracked = reviewService.all().length;

  /**
   * A review draws on every section, and sections are fetched only when
   * visited — so the words have to be in before the first card is shown, or it
   * would read "content not found".
   */
  async function start(m: ReviewMode) {
    setPreparing(true);
    await loadLexis();
    setPreparing(false);
    setMode(m);
    setQueue(reviewService.queue({ mode: m, limit: QUEUE_LIMIT }));
    setIdx(0);
    setRevealed(false);
    setDone(0);
  }

  function grade(g: ReviewGrade) {
    const item = queue[idx];
    if (!item || !mode) return;
    reviewService.grade(item.id, mode, g);
    setDone((d) => d + 1);
    setIdx((i) => i + 1);
    setRevealed(false);
  }

  function reset() {
    setMode(null);
    setQueue([]);
    setIdx(0);
    setRevealed(false);
    setDone(0);
  }

  // ---- Mode picker -------------------------------------------------------
  if (!mode) {
    return (
      <div className={styles.wrap}>
        {totalTracked === 0 ? (
          <div className={styles.empty}>
            <Icon name="repeat" size={22} />
            <p>
              Nothing in review yet. Study a section and use
              <strong> “Add to review”</strong> to build your queue.
            </p>
            <Link to="/dashboard" className={styles.link}>
              → Go to the Dashboard
            </Link>
          </div>
        ) : (
          <>
            <p className={styles.lead}>
              Choose what to train. <strong>Recognition</strong> goes from
              English into your own language; <strong>production</strong> goes from
              your own language into English.
            </p>
            <div className={styles.modes}>
              <button className={styles.mode} onClick={() => void start("recognition")} disabled={preparing}>
                <span className={styles.modeName}>Riconoscimento</span>
                <span className={styles.modeSub}>EN → IT</span>
                <Badge tone={recognitionDue ? "primary" : "neutral"}>
                  {recognitionDue} in scadenza
                </Badge>
              </button>
              <button className={styles.mode} onClick={() => void start("recall")} disabled={preparing}>
                <span className={styles.modeName}>Produzione</span>
                <span className={styles.modeSub}>IT → EN</span>
                <Badge tone={recallDue ? "primary" : "neutral"}>
                  {recallDue} in scadenza
                </Badge>
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  // ---- Empty / finished --------------------------------------------------
  const current = queue[idx];
  if (!current) {
    const nothingDue = queue.length === 0;
    return (
      <div className={styles.wrap}>
        <div className={styles.empty}>
          <Icon name="check" size={22} />
          <p>
            {nothingDue
              ? `Nothing to review in ${MODE_LABEL[mode].toLowerCase()} right now. Come back later.`
              : `Done — you reviewed ${done} item${done === 1 ? "" : "s"}.`}
          </p>
          <button className={styles.link} onClick={reset}>
            ← Choose another mode
          </button>
        </div>
      </div>
    );
  }

  const card = resolveCard(current, mode);

  return (
    <div className={styles.wrap}>
      <div className={styles.progress}>
        <span>
          {MODE_LABEL[mode]} · {idx + 1}/{queue.length}
        </span>
        <button className={styles.quit} onClick={reset}>
          Esci
        </button>
      </div>

      <div className={styles.card}>
        <Badge tone="neutral">{card.kindLabel}</Badge>
        <div className={styles.front}>
          {card.front}
          {mode === "recognition" && card.speakText && <SpeakButton text={card.speakText} size={20} />}
        </div>

        {revealed ? (
          <div className={styles.answer}>
            <div className={styles.back}>
              {card.back}
              {mode === "recall" && card.speakText && <SpeakButton text={card.speakText} size={18} />}
            </div>
            {card.note && <div className={styles.note}>{card.note}</div>}
            {card.example && <div className={styles.example}>{card.example}</div>}
            {card.speakText && <PronounceCheck target={card.speakText} />}
          </div>
        ) : (
          <Button variant="primary" onClick={() => setRevealed(true)}>
            Show answer
          </Button>
        )}
      </div>

      {revealed && (
        <div className={styles.grades}>
          {GRADES.map((g) => (
            <button
              key={g.grade}
              className={`${styles.grade} ${g.tone}`}
              onClick={() => grade(g.grade)}
            >
              {g.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

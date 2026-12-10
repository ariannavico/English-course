import { useEffect, useState } from "react";
import { Icon } from "@/components/ui";
import { useSpeech } from "@/hooks/useSpeech";
import { normalize } from "@/utils/normalization";
import styles from "./pronounce.module.css";

type Verdict = "ok" | "close" | "no";

/** Score a heard transcript against the target: exact/contained = ok, some word
 * overlap = close, otherwise no. Punctuation/case/accents are ignored. */
function judge(target: string, heard: string): Verdict {
  const t = normalize(target);
  const h = normalize(heard);
  if (!h) return "no";
  if (h === t || h.includes(t) || t.includes(h)) return "ok";
  const tw = new Set(t.split(" ").filter(Boolean));
  const overlap = h.split(" ").filter((w) => tw.has(w)).length;
  return overlap > 0 ? "close" : "no";
}

const VERDICT = {
  ok: { label: "Ottima pronuncia!", cls: "ok" },
  close: { label: "Ci sei quasi — riprova", cls: "close" },
  no: { label: "Non ci siamo — riprova", cls: "no" },
} as const;

/** Record the learner saying `target` and give instant feedback by comparing the
 * speech-recognition transcript. Hidden where recognition isn't supported.
 * `compact` is for dense lists: a small round button instead of a labelled one. */
export function PronounceCheck({ target, compact = false }: { target: string; compact?: boolean }) {
  const { canListen, listening, transcript, finalTranscript, startListening, stopListening } =
    useSpeech();
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  // Only judge an attempt the learner has just made. Without this, a transcript
  // left over from an earlier word is scored against whatever is on screen now.
  const [attempting, setAttempting] = useState(false);

  useEffect(() => {
    // The settled transcript only: an interim one judges half a word.
    if (attempting && !listening && finalTranscript) {
      setVerdict(judge(target, finalTranscript));
      setAttempting(false);
    }
  }, [attempting, listening, finalTranscript, target]);

  // A different word is a different attempt.
  useEffect(() => {
    setVerdict(null);
    setAttempting(false);
  }, [target]);

  if (!canListen) return null;

  function toggle() {
    if (listening) {
      stopListening();
    } else {
      setVerdict(null);
      setAttempting(true);
      startListening();
    }
  }

  const label = listening ? "Ferma" : `Prova a dire "${target}"`;

  return (
    <div className={compact ? styles.wrapInline : styles.wrap}>
      <button
        type="button"
        className={`${compact ? styles.micSmall : styles.mic} ${listening ? styles.recording : ""}`}
        onClick={toggle}
        aria-label={label}
        title={label}
      >
        <Icon name="mic" size={compact ? 14 : 16} />
        {!compact && (listening ? "Sto ascoltando…" : "Prova a dirlo")}
      </button>
      {(attempting || transcript || verdict) && (
        <div className={styles.result}>
          {(finalTranscript || transcript) && (
            <span className={styles.heard}>“{finalTranscript || transcript}”</span>
          )}
          {verdict && <span className={styles[VERDICT[verdict].cls]}>{VERDICT[verdict].label}</span>}
        </div>
      )}
    </div>
  );
}

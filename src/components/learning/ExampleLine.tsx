import { useState } from "react";
import {
  TRANSLATOR_NAME,
  hasTranslationConsent,
  isQuotaExhausted,
  setTranslationConsent,
  translateLine,
  type TranslateFailure,
} from "@/services/translation/TranslationService";
import { emphasise } from "@/services/translation/emphasise";
import styles from "./exampleLine.module.css";

const MESSAGE: Record<TranslateFailure, string> = {
  offline: "No connection, so no translation.",
  quota: `Hai raggiunto il limite giornaliero di traduzioni gratuite di ${TRANSLATOR_NAME}. Riprende domani.`,
  failed: "That translation did not come through. Try again shortly.",
};

/**
 * Show the translation, with the entry's own word standing out inside it when
 * it can be found — that is what ties the sentence back to the word being
 * learnt. When it cannot be found, the plain sentence is shown.
 */
function render(translation: string, gloss?: string) {
  const found = gloss ? emphasise(translation, gloss) : null;
  if (!found) return translation;
  return (
    <>
      {found.before}
      <strong className={styles.hit}>{found.match}</strong>
      {found.after}
    </>
  );
}

/**
 * The sentence a word is used in, with its translation a click away.
 *
 * The translation is asked for one sentence at a time and only on the click:
 * whole sentences are what the service does well, and asking only when the
 * learner wants it keeps the free daily allowance for the lines they care
 * about. Everything already translated stays on the device.
 */
export function ExampleLine({
  example,
  gloss,
  label = "Translate",
}: {
  example: string;
  /** The entry's Italian meaning, used to pick it out of the translation. */
  gloss?: string;
  /** What the button says, where "Translate" alone would be ambiguous. */
  label?: string;
}) {
  const [translation, setTranslation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TranslateFailure | null>(null);
  const [askConsent, setAskConsent] = useState(false);

  async function run() {
    setAskConsent(false);
    setBusy(true);
    setError(null);
    const result = await translateLine(example);
    setBusy(false);
    if (result.ok) setTranslation(result.text);
    else setError(result.reason);
  }

  function onTranslate() {
    if (translation) {
      setTranslation(null); // a second press puts it away
      return;
    }
    if (isQuotaExhausted()) {
      setError("quota");
      return;
    }
    if (hasTranslationConsent()) void run();
    else setAskConsent(true);
  }

  return (
    <div className={styles.exampleBlock}>
      <div className={styles.exampleRow}>
        <span className={styles.example}>{example}</span>
        <button type="button" className={styles.translateBtn} onClick={onTranslate} disabled={busy}>
          {busy ? "Traduco…" : translation ? "Nascondi" : label}
        </button>
      </div>

      {askConsent && (
        <div className={styles.consent}>
          <p className={styles.consentText}>
            Per tradurre, la frase viene inviata a {TRANSLATOR_NAME} (gratuito, senza account).
            Tutto il resto dell'app resta sul tuo dispositivo.
          </p>
          <div className={styles.consentButtons}>
            <button
              type="button"
              className={styles.consentYes}
              onClick={() => {
                setTranslationConsent(true);
                void run();
              }}
            >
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

      {translation && <p className={styles.translated}>{render(translation, gloss)}</p>}
      {error && <p className={styles.translateError}>{MESSAGE[error]}</p>}
    </div>
  );
}

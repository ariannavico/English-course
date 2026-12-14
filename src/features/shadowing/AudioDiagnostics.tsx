import { useState } from "react";
import { speechService } from "@/services";
import styles from "./shadowing.module.css";

/** The report as plain text, ready to paste to whoever is helping. */
function asText(): string {
  const d = speechService.diagnostics();
  return [
    `sintesi vocale disponibile: ${d.supported ? "sì" : "no"}`,
    `voci totali: ${d.voiceCount}`,
    `voci inglesi: ${d.englishVoices.length > 0 ? d.englishVoices.join(", ") : "nessuna"}`,
    `voce scelta: ${d.chosenVoice ?? "nessuna"}`,
    `ultimo evento: ${d.lastEvent}${d.lastError ? ` (${d.lastError})` : ""}`,
    `motore: parla=${d.engine.speaking} in coda=${d.engine.pending} in pausa=${d.engine.paused}`,
    `frase: ${d.lastSpoken ?? "—"}`,
    "",
    `microfono disponibile: ${d.recognition.supported ? "sì" : "no"}`,
    `sessioni microfono: ${d.recognition.sessions} (chiuse senza sentire nulla: ${d.recognition.emptySessions})`,
    `ultimo errore microfono: ${d.recognition.lastError ?? "nessuno"}`,
    `ultima cosa sentita: ${d.recognition.lastHeard ?? "—"}`,

    `browser: ${navigator.userAgent}`,
  ].join("\n");
}

/**
 * What the page knows about speaking and listening, in words she can copy.
 *
 * Shown where the engine took a line and said nothing, A silent
 * `speechSynthesis` usually raises no error at all, so rather than sending the
 * learner to a developer console, the page reports what it knows and offers to
 * copy it.
 */
export function AudioDiagnostics() {
  const [copied, setCopied] = useState(false);
  const report = asText();

  async function copy() {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false); // clipboard blocked: the text is on screen anyway
    }
  }

  return (
    <details className={styles.diag}>
      <summary>Dettagli tecnici</summary>
      <pre className={styles.diagText}>{report}</pre>
      <button type="button" className={styles.diagCopy} onClick={copy}>
        {copied ? "Copiato" : "Copia i dettagli"}
      </button>
    </details>
  );
}

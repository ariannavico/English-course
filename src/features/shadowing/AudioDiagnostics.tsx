import { speechService } from "@/services";
import styles from "./shadowing.module.css";
import { readRuns, type MicRun } from "./micLog";

/** The report as plain text. */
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

/** One line per run: date, device, and the word that explains the failure. */
export function runAsText(r: MicRun): string {
  const when = new Date(r.at).toLocaleString("it-IT", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const device = /iPhone|iPad/.test(r.device)
    ? "iPhone/iPad"
    : /Android/.test(r.device)
      ? "Android"
      : "computer";
  return [
    `${when} · ${device} · ${r.lines} frasi`,
    `  microfono: ${r.sessions} aperture, ${r.empty} senza sentire nulla`,
    `  errore: ${r.lastError ?? "nessuno"}`,
    `  sentito: ${r.lastHeard ?? "—"}`,
    `  voce: ${r.spoke ? "ha parlato" : "muta"}`,
  ].join("\n");
}

/**
 * What the page knows about speaking and listening.
 *
 * A silent `speechSynthesis` usually raises no error at all, so rather than
 * sending the learner to a developer console, the page reports what it knows.
 * Below it, every hands-free run she has done — ON ANY DEVICE she is signed in
 * on, since the log travels with her data. That is the point: the failures
 * happen on a phone, and this is how they can be read anywhere else.
 */
export function AudioDiagnostics() {
  const report = asText();
  const runs = readRuns();

  return (
    <details className={styles.diag}>
      <summary>Dettagli tecnici</summary>
      <pre className={styles.diagText}>{report}</pre>
      <p className={styles.diagTitle}>
        Giri a mani libere ({runs.length})
      </p>
      <pre className={styles.diagText}>
        {runs.length > 0 ? runs.map(runAsText).join("\n\n") : "nessun giro registrato"}
      </pre>
    </details>
  );
}

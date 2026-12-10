import { useMemo, useState } from "react";
import { Button, Card, Icon, ProgressBar } from "@/components/ui";
import { deckPercent, shadowDeckService } from "./decks";
import { estimateMinutes, segment } from "./segment";
import { SAMPLE_TEXTS } from "./samples";
import type { ShadowDeck } from "./types";
import styles from "./shadowing.module.css";

interface DeckLibraryProps {
  decks: ShadowDeck[];
  onOpen: (deck: ShadowDeck) => void;
  /** Re-read storage after an add or a delete. */
  onChange: () => void;
}

/** The shelf of texts, plus the box where a new one gets pasted in. */
export function DeckLibrary({ decks, onOpen, onChange }: DeckLibraryProps) {
  const [title, setTitle] = useState("");
  const [source, setSource] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Live preview of how the text will be cut up, before anything is saved.
  const preview = useMemo(() => (text.trim() ? segment(text) : []), [text]);
  const minutes = estimateMinutes(preview);

  function add() {
    const deck = shadowDeckService.add({ title, text, source });
    if (!deck) {
      setError("Non ho trovato nessuna frase in inglese da ripetere in questo testo.");
      return;
    }
    setTitle("");
    setSource("");
    setText("");
    setError(null);
    onChange();
    onOpen(deck);
  }

  function addSample(index: number) {
    const sample = SAMPLE_TEXTS[index];
    const deck = shadowDeckService.add(sample);
    if (deck) {
      onChange();
      onOpen(deck);
    }
  }

  function remove(deck: ShadowDeck) {
    if (!window.confirm(`Eliminare “${deck.title}”? I progressi su questo testo andranno persi.`)) {
      return;
    }
    shadowDeckService.remove(deck.id);
    onChange();
  }

  return (
    <div className={styles.library}>
      <Card title="Incolla un testo">
        <p className={styles.intro}>
          Qualsiasi inglese scritto va bene: un articolo, il transcript di un video, il testo di una
          canzone, un dialogo. Lo divido in frasi e te le faccio ascoltare e ripetere una per una.
        </p>
        <div className={styles.form}>
          <div className={styles.formRow}>
            <label className={styles.field}>
              <span>Titolo</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Es. Intervista a Greta"
              />
            </label>
            <label className={styles.field}>
              <span>Da dove viene (facoltativo)</span>
              <input
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="Es. podcast, canzone, YouTube"
              />
            </label>
          </div>
          <label className={styles.field}>
            <span>Testo in inglese</span>
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
              rows={8}
              placeholder="Incolla qui…"
            />
          </label>
          {preview.length > 0 && (
            <p className={styles.previewNote}>
              {preview.length} frasi · circa {minutes} {minutes === 1 ? "minuto" : "minuti"} di
              allenamento
            </p>
          )}
          {error && <p className={styles.error}>{error}</p>}
          <Button variant="primary" onClick={add} disabled={preview.length === 0}>
            Prepara il testo
          </Button>
        </div>
      </Card>

      {decks.length > 0 && (
        <Card title="I tuoi testi">
          <ul className={styles.deckList}>
            {decks.map((deck) => {
              const progress = shadowDeckService.progressOf(deck.id);
              const pct = deckPercent(deck, progress);
              return (
                <li key={deck.id} className={styles.deckItem}>
                  <button type="button" className={styles.deckMain} onClick={() => onOpen(deck)}>
                    <span className={styles.deckTitle}>{deck.title}</span>
                    <span className={styles.deckMeta}>
                      {deck.lines.length} frasi
                      {deck.source ? ` · ${deck.source}` : ""}
                      {progress.index > 0 ? ` · ripresa alla ${progress.index + 1}ª` : ""}
                    </span>
                    <ProgressBar value={pct} label={`${pct}% completato`} />
                  </button>
                  <button
                    type="button"
                    className={styles.deckDelete}
                    onClick={() => remove(deck)}
                    aria-label={`Elimina ${deck.title}`}
                    title="Elimina"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Card title="Non sai da dove partire?">
        <p className={styles.intro}>Due testi già pronti, scritti per allenarsi a voce.</p>
        <div className={styles.samples}>
          {SAMPLE_TEXTS.map((sample, i) => (
            <button key={sample.title} type="button" className={styles.sample} onClick={() => addSample(i)}>
              <span className={styles.deckTitle}>{sample.title}</span>
              <span className={styles.deckMeta}>{sample.source}</span>
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}

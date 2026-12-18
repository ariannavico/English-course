import { useCallback, useState } from "react";
import { DeckLibrary } from "@/features/shadowing/DeckLibrary";
import { ShadowPlayer } from "@/features/shadowing/ShadowPlayer";
import { shadowDeckService } from "@/features/shadowing/decks";
import type { ShadowDeck } from "@/features/shadowing/types";
import styles from "@/features/shadowing/shadowing.module.css";

/**
 * "Listen and repeat": the learner brings their own English — a text, a
 * transcript, the lyrics of a song — and works through it line by line. Two
 * views on one page: the shelf of saved texts, and the player.
 */
export function ShadowingPage() {
  const [decks, setDecks] = useState<ShadowDeck[]>(() => shadowDeckService.list());
  const [openId, setOpenId] = useState<string | null>(null);

  const refresh = useCallback(() => setDecks(shadowDeckService.list()), []);
  const open = decks.find((d) => d.id === openId) ?? null;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>Listen and repeat</h1>
        <p>
          Sentence by sentence: you hear it, you say it out loud, and I tell you word by word
          what actually came out.
        </p>
      </header>

      {open ? (
        <ShadowPlayer
          key={open.id}
          deck={open}
          onExit={() => {
            setOpenId(null);
            refresh();
          }}
        />
      ) : (
        <DeckLibrary decks={decks} onOpen={(deck) => setOpenId(deck.id)} onChange={refresh} />
      )}
    </div>
  );
}

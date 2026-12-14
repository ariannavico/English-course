import { describe, expect, it } from "vitest";


import {
  afterRecognitionClosed,
  micErrorInItalian,
  whyNoRecognition,
  MAX_RESTARTS,
  DEAF_AFTER,
  PASS_MARK,
  SPOKEN,
  afterAttempt,
  commandIn,
  listeningWindowMs,
} from "@/features/shadowing/handsFree";

const LINE = "We travel abroad every summer.";

describe("hands-free · il giro normale", () => {
  it("passa alla frase dopo quando la ripetizione è buona", () => {
    const out = afterAttempt({ line: LINE, transcript: "We travel abroad every summer", silences: 0 });
    expect(out.then).toBe("next");
    expect(out.say).toBe(SPOKEN.pass);
    expect(out.accuracy).toBe(1);
  });

  it("resta sulla frase finché non supera la soglia, come chiesto", () => {
    const out = afterAttempt({ line: LINE, transcript: "we travel", silences: 0 });
    expect(out.then).toBe("repeat");
    expect(out.say).toBe(SPOKEN.retry);
    expect(out.accuracy).toBeLessThan(PASS_MARK);
  });

  it("accetta una ripetizione che arriva esattamente alla soglia", () => {
    // Four words of five: 80%, the bar itself. Hands-free the line is heard
    // once, often over noise, so the bar is below the screen's own "Ottimo".
    const out = afterAttempt({ line: LINE, transcript: "We travel abroad every", silences: 0 });
    expect(out.accuracy).toBe(0.8);
    expect(out.then).toBe("next");
  });

  it("non si accontenta di una ripetizione solo abbozzata", () => {
    // Three of five: 60%. The screen would call this "ci sei quasi"; the loop
    // keeps her on the line, which is what she asked for.
    const out = afterAttempt({ line: LINE, transcript: "we travel summer", silences: 0 });
    expect(out.accuracy).toBeGreaterThan(0.55);
    expect(out.accuracy).toBeLessThan(PASS_MARK);
    expect(out.then).toBe("repeat");
  });

  it("la soglia è quella dichiarata nell'opzione", () => {
    expect(PASS_MARK).toBe(0.8);
  });
});

describe("hands-free · quando il microfono non sente", () => {
  it("non conta il silenzio come un tentativo sbagliato", () => {
    const out = afterAttempt({ line: LINE, transcript: "", silences: 0 });
    expect(out.then).toBe("repeat");
    expect(out.say).toBe(SPOKEN.unheard);
    expect(out.accuracy).toBeNull();
    expect(out.silences).toBe(1);
  });

  it("si ferma dopo qualche giro a vuoto invece di lasciarla parlare al nulla", () => {
    const out = afterAttempt({ line: LINE, transcript: "", silences: DEAF_AFTER - 1 });
    // It used to end the session here. A deck is still worth hearing, and she
    // may be driving, so it goes on reading instead of going quiet on her.
    expect(out.then).toBe("read-only");
    expect(out.say).toBe(SPOKEN.deaf);
  });

  it("azzera il conto appena sente qualcosa", () => {
    const out = afterAttempt({ line: LINE, transcript: "we travel", silences: 2 });
    expect(out.silences).toBe(0);
  });
});

describe("hands-free · i comandi a voce", () => {
  it("salta la frase se dice next", () => {
    const out = afterAttempt({ line: LINE, transcript: "next", silences: 0 });
    expect(out.then).toBe("next");
    expect(out.say).toBe(SPOKEN.skipped);
  });

  it("chiude il giro se dice stop", () => {
    expect(afterAttempt({ line: LINE, transcript: "stop", silences: 0 }).then).toBe("stop");
  });

  it("riconosce le varianti", () => {
    expect(commandIn("skip", LINE)).toBe("next");
    expect(commandIn("go on", LINE)).toBe("next");
    expect(commandIn("Enough!", LINE)).toBe("stop");
  });

  it("non scambia per comando una frase ripetuta", () => {
    expect(commandIn("We travel abroad every summer", LINE)).toBeNull();
    expect(commandIn("I want to stop at the next station", LINE)).toBeNull();
  });

  it("non prende per comando una parola che è nella frase da dire", () => {
    // Here "stop" is the exercise, not an instruction.
    const line = "Stop at the corner.";
    expect(commandIn("stop", line)).toBeNull();
    expect(afterAttempt({ line, transcript: "stop", silences: 0 }).then).toBe("repeat");
  });

  it("il comando vince sulla soglia, così non resta mai bloccata", () => {
    // The way out of a line she cannot say is her own voice.
    const out = afterAttempt({ line: LINE, transcript: "skip", silences: 0 });
    expect(out.then).toBe("next");
  });
});

describe("hands-free · quanto tiene aperto il microfono", () => {
  it("dà più tempo a una frase più lunga", () => {
    const short = listeningWindowMs("Hello there.");
    const long = listeningWindowMs(
      "If in rush-hour traffic, you can remain perfectly calm, then you are probably a dog.",
    );
    expect(long).toBeGreaterThan(short);
  });

  it("non scende mai sotto qualche secondo", () => {
    expect(listeningWindowMs("Go.")).toBeGreaterThanOrEqual(4000);
    expect(listeningWindowMs("")).toBeGreaterThanOrEqual(4000);
  });

  it("resta ragionevole su una frase da un fiato", () => {
    // About a dozen words: enough to say it unhurried, not a minute of silence.
    const window = listeningWindowMs("We travel abroad every summer and we always come back late.");
    expect(window).toBeGreaterThan(5000);
    expect(window).toBeLessThan(15000);
  });
});

describe("hands-free · frasi corte che restano separate", () => {
  it("una frase intera e corta non si fonde con quella dopo", async () => {
    const { segment } = await import("@/features/shadowing/segment");
    // Three lines to repeat, not two: each is a whole sentence of its own.
    expect(segment("One.\nTwo.\nThree.")).toEqual(["One.", "Two.", "Three."]);
  });
})

describe("afterRecognitionClosed", () => {
  it("waits when the microphone closed itself on silence", () => {
    // THE BUG she reported as "a volte non mi sente": Chrome ends a session
    // after a few seconds of quiet, long before her window is up. Judging
    // there answered "I didn't hear you" at someone who had not spoken yet.
    expect(
      afterRecognitionClosed({ transcript: "", weAskedItToStop: false, restarts: 0 }),
    ).toBe("listen-again");
  });

  it("judges what it actually heard", () => {
    expect(
      afterRecognitionClosed({
        transcript: "we travel abroad every summer",
        weAskedItToStop: false,
        restarts: 0,
      }),
    ).toBe("judge");
  });

  it("judges once her window is genuinely up", () => {
    // The window is the authority on when an attempt ends, so a close we asked
    // for is an answer even when it is empty.
    expect(
      afterRecognitionClosed({ transcript: "", weAskedItToStop: true, restarts: 0 }),
    ).toBe("judge");
  });

  it("stops waking a microphone that never comes back", () => {
    expect(
      afterRecognitionClosed({
        transcript: "",
        weAskedItToStop: false,
        restarts: MAX_RESTARTS,
      }),
    ).toBe("judge");
  });

  it("treats a transcript of pure whitespace as nothing heard", () => {
    expect(
      afterRecognitionClosed({ transcript: "   ", weAskedItToStop: false, restarts: 0 }),
    ).toBe("listen-again");
  });
});

describe("a microphone that stops answering", () => {
  it("keeps reading the deck instead of ending the session", () => {
    const silent = { line: "We travel abroad every summer.", transcript: "" };
    expect(afterAttempt({ ...silent, silences: 0 }).then).toBe("repeat");
    expect(afterAttempt({ ...silent, silences: 1 }).then).toBe("repeat");
    expect(afterAttempt({ ...silent, silences: DEAF_AFTER - 1 }).then).toBe("read-only");
  });

  it("still stops when she asks it to, deaf or not", () => {
    // "stop" is hers to say; losing the microphone must not take it away.
    expect(afterAttempt({ line: "We travel abroad.", transcript: "stop", silences: 5 }).then).toBe(
      "stop",
    );
  });
});

describe("micErrorInItalian", () => {
  it("explains a refusal in terms of what the mode actually does", () => {
    // The two codes that would mean hands-free cannot work on that browser at
    // all: the request does not come from a tap, and by design it never will.
    for (const code of ["not-allowed", "service-not-allowed"]) {
      expect(micErrorInItalian(code)).toContain("non parte da un tuo tocco");
    }
  });

  it("tells a refusal apart from an empty room", () => {
    expect(micErrorInItalian("no-speech")).toContain("non ha sentito nulla");
    expect(micErrorInItalian("audio-capture")).toContain("non è disponibile");
  });

  it("says nothing when nothing went wrong", () => {
    expect(micErrorInItalian(null)).toBeNull();
  });

  it("still says something for a code it has never seen", () => {
    expect(micErrorInItalian("something-new")).toBe("Il microfono si è fermato.");
  });
});

describe("whyNoRecognition", () => {
  it("names the Home screen, because that one she can undo in a second", () => {
    const why = whyNoRecognition({ ios: true, standalone: true, inApp: false });
    expect(why).toContain("schermata Home");
    expect(why).toContain("Safari");
  });

  it("names a browser living inside another app", () => {
    expect(whyNoRecognition({ ios: false, standalone: false, inApp: true })).toContain(
      "dentro un'altra app",
    );
  });

  it("sends her to the two switches, the iOS causes she can actually act on", () => {
    const why = whyNoRecognition({ ios: true, standalone: false, inApp: false });
    expect(why).toContain("Siri");
    expect(why).toContain("Dettatura");
    // Never the iOS version: it is the one cause she could do nothing about.
    expect(why).not.toContain("14.5");
  });

  it("says the plain thing anywhere else", () => {
    expect(whyNoRecognition({ ios: false, standalone: false, inApp: false })).toBe(
      "Questo browser non riconosce la voce.",
    );
  });
});

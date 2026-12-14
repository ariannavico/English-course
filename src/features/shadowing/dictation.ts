/**
 * Repeating by dictation, for the phone.
 *
 * Her iPhone hands this page silence: measured at the lowest level there is,
 * with the microphone open and her shouting, not one sample arrives — 0%.
 * Everything built on the web's audio reaches her through that same dead
 * pipe, transcription included, so no amount of cleverness above it can work.
 *
 * The keyboard's own dictation is a different machine entirely. It is Apple's,
 * it is the one she already switched on, and it never touches getUserMedia or
 * the Web Speech API. She taps the microphone on her keyboard, repeats the
 * line, and the words arrive as text — which is all the scoring ever needed.
 *
 * It costs her a tap per line and buys her a trainer that works. Pure: no DOM,
 * no speech API.
 */

export type Device = {
  userAgent?: string;
  maxTouchPoints?: number;
};

/** A phone or tablet, including an iPad that reports itself as a Mac. */
export function onPhone(device: Device): boolean {
  const ua = device.userAgent ?? "";
  if (/iPad|iPhone|iPod|Android/i.test(ua)) return true;
  return /Macintosh/.test(ua) && (device.maxTouchPoints ?? 0) > 1;
}

/**
 * What to tell her above the box. On a phone the keyboard has the microphone
 * she needs; anywhere else this is simply somewhere to type.
 */
export function dictationHint(device: Device): string {
  return onPhone(device)
    ? "Tocca il microfono 🎤 sulla tastiera e ripeti la frase: le parole compaiono qui."
    : "Scrivi quello che hai ripetuto, oppure detta se la tastiera lo permette.";
}

/** Nothing to judge until she has actually said something. */
export function readyToJudge(text: string): boolean {
  return text.trim().length > 0;
}

/**
 * Switches for things we are trying out, kept in one place so they are easy to
 * find and easy to undo.
 */

/**
 * Show the hand-written Italian next to each word while browsing a section.
 *
 * Turned off on 2026-12-09 to find out whether translating the example
 * sentence — with the word itself emphasised inside the translation — teaches
 * the meaning just as well, and more usefully, since it shows the word in use
 * and in the right sense.
 *
 * Only the display is off. The meaning is still in the data and still doing
 * three jobs: it is the answer and the wrong options in the mini-tests, both
 * sides of a Ripasso card, and the anchor that finds the word inside its
 * translated sentence. Turn this back to `true` to see it again; if the trial
 * succeeds, remove the flag and the branches that read it.
 */
export const SHOW_WRITTEN_ITALIAN = false;

import { useCallback, useEffect, useRef, useState } from "react";
import { speechService, type RecognitionHandle } from "@/services/speech/SpeechService";

/**
 * React wrapper over SpeechService. Exposes capability flags, `speak` for TTS,
 * and a listen loop that streams the transcript into `transcript`. Cleans up any
 * active recognition/utterance on unmount.
 */
export function useSpeech() {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  // What the learner actually said, complete — only this is worth judging.
  const [finalTranscript, setFinalTranscript] = useState("");
  /**
   * Bumped each time a round of listening settles. Recognition reports what it
   * heard a moment AFTER it closes, so "listening has stopped" is too early to
   * judge by: wait for this to move instead.
   */
  const [settled, setSettled] = useState(0);
  /** The browser's own word for why listening stopped, kept for the screen. */
  const [micError, setMicError] = useState<string | null>(null);
  /** True from the moment a line actually starts coming out until it ends. */
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const handleRef = useRef<RecognitionHandle | null>(null);

  const canSpeak = speechService.canSpeak();
  const canListen = speechService.canListen();

  /** `onStall` fires when the engine took the text but never said it, so a
   * caller can tell the learner instead of leaving them tapping a dead button. */
  const speak = useCallback(
    (
      text: string,
      opts: {
        rate?: number;
        onStart?: () => void;
        onEnd?: () => void;
        onStall?: () => void;
      } = {},
    ) => {
      setPaused(false);
      speechService.speak(text, {
        ...opts,
        // `speaking` follows the engine, not the click: a line that never
        // starts must not leave the UI showing a pause button.
        onStart: () => {
          setSpeaking(true);
          opts.onStart?.();
        },
        onEnd: () => {
          setSpeaking(false);
          setPaused(false);
          opts.onEnd?.();
        },
      });
    },
    [],
  );

  const pauseSpeaking = useCallback(() => {
    speechService.pauseSpeaking();
    setPaused(speechService.isPaused());
  }, []);

  const resumeSpeaking = useCallback(() => {
    speechService.resumeSpeaking();
    setPaused(speechService.isPaused());
  }, []);

  /** Drop the current line entirely — used when the learner moves on. */
  const stopSpeaking = useCallback(() => {
    speechService.stopSpeaking();
    setSpeaking(false);
    setPaused(false);
  }, []);

  const stopListening = useCallback(() => {
    handleRef.current?.stop();
    handleRef.current = null;
    setListening(false);
  }, []);

  const startListening = useCallback(() => {
    setTranscript("");
    setFinalTranscript("");
    const handle = speechService.listen({
      onResult: (t) => {
        setTranscript(t);
        // Something came through, so whatever failed before is history.
        if (t) setMicError(null);
      },
      onSettled: (t) => {
        setFinalTranscript(t);
        setSettled((n) => n + 1);
      },
      onEnd: () => {
        handleRef.current = null;
        setListening(false);
      },
      onError: (code) => {
        setMicError(code);
        handleRef.current = null;
        setListening(false);
      },
    });
    handleRef.current = handle;
    setListening(handle !== null);
  }, []);

  useEffect(() => {
    return () => {
      handleRef.current?.stop();
      speechService.stopSpeaking();
    };
  }, []);

  return {
    canSpeak,
    canListen,
    speak,
    stopSpeaking,
    speaking,
    paused,
    pauseSpeaking,
    resumeSpeaking,
    listening,
    transcript,
    finalTranscript,
    settled,
    micError,
    startListening,
    stopListening,
  };
}

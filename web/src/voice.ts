import { useEffect, useRef, useState } from "react";
import { sentencesOf } from "./speakable";

// Voice uses what the browser already has, so it needs no key and no extra library.
// Listening works mainly in Chrome, Edge and Safari. Elsewhere the microphone is not shown.

export type VoiceLanguage = "en-IN" | "hi-IN";

interface RecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
const recognitionClass = () => {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canListen = () => Boolean(recognitionClass());
const canSpeak = () => "speechSynthesis" in window;

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in the browser's address bar, or type instead.",
  "service-not-allowed": "This browser does not allow speech recognition. Please type instead.",
  "audio-capture": "No microphone was found. Please type instead.",
  "no-speech": "I did not hear anything. Tap the microphone and try again.",
  network: "The browser's speech service could not be reached. Please type instead.",
};

interface Handlers {
  /** The words so far, while the user is still speaking. */
  onHearing: (text: string) => void;
  /** The whole sentence, once the user stops speaking. Empty if nothing was understood. */
  onHeard: (text: string) => void;
  onProblem: (message: string) => void;
}

export function useListening(handlers: Handlers) {
  const [listening, setListening] = useState(false);
  const current = useRef<Recognition | null>(null);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => () => current.current?.abort(), []);

  function start(language: VoiceLanguage) {
    const Recognizer = recognitionClass();
    if (!Recognizer || current.current) return;
    stopSpeaking(); // Otherwise the microphone hears Genie.
    const recognition = new Recognizer();
    let text = "";
    recognition.lang = language;
    recognition.interimResults = true;
    recognition.onresult = ({ results }) => {
      text = Array.from(results, (r) => r[0]?.transcript ?? "").join(" ").replace(/\s+/g, " ").trim();
      latest.current.onHearing(text);
    };
    recognition.onerror = ({ error }) => {
      text = "";
      if (error !== "aborted") latest.current.onProblem(PROBLEMS[error] ?? "Listening did not work. Please type instead.");
    };
    recognition.onend = () => {
      current.current = null;
      setListening(false);
      latest.current.onHeard(text);
    };
    current.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      current.current = null;
      setListening(false);
      latest.current.onProblem("Listening did not work. Please type instead.");
    }
  }
  return { listening, start, stop: () => current.current?.stop() };
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}

export function speak(text: string) {
  if (!canSpeak()) return;
  stopSpeaking();
  const language: VoiceLanguage = /\p{Script=Devanagari}/u.test(text) ? "hi-IN" : "en-IN";
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-") === language);
  // Sentence by sentence, because Chrome goes silent in the middle of long texts.
  for (const sentence of sentencesOf(text)) {
    const utterance = new SpeechSynthesisUtterance(sentence);
    utterance.lang = language;
    if (voice) utterance.voice = voice;
    window.speechSynthesis.speak(utterance);
  }
}

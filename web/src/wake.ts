import { openMicrophone, record, soundIsOn, type Recording, VoiceProblem } from "./voice";
import { afterWakeWord } from "./wake-word";

// Waits for "Hello Genie". The browser's speech service only spots those words. The recording that
// runs beside it is handed to voice.ts, so Gemini hears the request itself, from its first word.

interface Recognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}
const { SpeechRecognition, webkitSpeechRecognition } = window as unknown as Record<string, (new () => Recognition) | undefined>;
const Recognizer = SpeechRecognition ?? webkitSpeechRecognition;

/** Phones let only one listener use the microphone at a time, so there Genie is tapped. */
export const canWake = () => Boolean(Recognizer) && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

const HARMLESS = ["no-speech", "aborted"];
const FAILURES_ALLOWED = 3;

/** After the name, a silence this long means that the user is waiting for an answer. */
const ANSWER_AFTER_MS = 1_100;

interface Handlers {
  /** The name was just heard. One of the next two follows. */
  onCalled: () => void;
  /** A request follows in the same breath. The recording holds it from the first word. */
  onRequest: (recording: Recording) => void;
  /** Only the name was said. */
  onNameOnly: () => void;
  /** Something else was said. Shown to the user, so that a misheard name is easy to notice. */
  onHeard: (words: string) => void;
  /** The browser allows sound, and so listening, only after one click on the page. */
  onNeedsClick: (needed: boolean) => void;
  onProblem: (message: string) => void;
}

/** Listens until someone says "Hello Genie" or the returned function is called. */
export function waitForWakeWord({ onCalled, onRequest, onNameOnly, onHeard, onNeedsClick, onProblem }: Handlers): () => void {
  let over = false;
  let failures = 0;
  let stream: MediaStream | undefined;
  let recognition: Recognition | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function stop() {
    if (over) return;
    over = true;
    clearTimeout(retry);
    recognition?.abort();
    stream?.getTracks().forEach((track) => track.stop());
  }
  function giveUp(message: string) {
    if (over) return;
    stop();
    onProblem(message);
  }

  /** One short round. The browser ends it after a sentence or some silence, and the next one starts. */
  function round() {
    if (over || !stream) return;
    const recording = record(stream);
    const current = (recognition = new Recognizer!());
    current.lang = "en-IN";
    current.interimResults = true;
    current.maxAlternatives = 5;
    let called = false;
    let heard = "";
    const nameOnly = () => {
      if (over) return;
      stop();
      onNameOnly();
    };
    current.onresult = ({ results }) => {
      failures = 0;
      if (over) return;
      // Any of the service's guesses may hold the name.
      const guesses = Array.from({ length: 5 }, (_, i) => Array.from(results, (r) => (r[i] ?? r[0])?.transcript ?? "").join(" "));
      heard = guesses[0]!.trim();
      const requests = guesses.map(afterWakeWord).filter((rest) => rest !== null);
      if (!requests.length) return;
      if (!called) onCalled();
      called = true;
      clearTimeout(retry);
      if (!requests[0]) {
        retry = setTimeout(nameOnly, ANSWER_AFTER_MS);
        return;
      }
      over = true; // The recording now belongs to the caller, so the microphone stays open.
      current.abort();
      onRequest(recording);
    };
    current.onerror = ({ error }) => {
      if (HARMLESS.includes(error)) return;
      if (error === "not-allowed" || ++failures >= FAILURES_ALLOWED) {
        giveUp("This browser can't wait for \"Hello Genie\". It works best in Chrome. You can still tap me.");
      }
    };
    current.onend = () => {
      if (over) return;
      recording.recorder.stop();
      clearTimeout(retry);
      if (called) return nameOnly();
      if (heard) onHeard(heard);
      retry = setTimeout(round, failures ? 1500 : 100);
    };
    current.start();
  }

  async function begin() {
    const ready = soundIsOn();
    onNeedsClick(!(await Promise.race([ready.then(() => true), new Promise<false>((r) => setTimeout(r, 400, false))])));
    await ready;
    if (over) return;
    onNeedsClick(false);
    const opened = await openMicrophone();
    if (over) return opened.getTracks().forEach((track) => track.stop());
    stream = opened;
    round();
  }
  begin().catch((error) => giveUp(error instanceof VoiceProblem ? error.message : "I couldn't start listening. You can still tap me."));
  return stop;
}

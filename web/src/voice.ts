import { ApiError } from "./api";
import { pauseDetector } from "./pause";
import { sentencesOf, speakable } from "./speakable";

// The microphone and the speaker. Gemini turns speech into text and text into speech, through our
// server. If no natural voice is free, the browser's own voice reads the answer.

const SAMPLE_RATE = 16_000;
const NATURAL_VOICE_WITHIN_MS = 10_000;

export const canListen = () => Boolean(navigator.mediaDevices?.getUserMedia) && "MediaRecorder" in window;

let context: AudioContext | undefined;
/** Browsers allow sound only after a click, so the first call must come from one. */
function audio(): AudioContext {
  context ??= new AudioContext();
  void context.resume();
  return context;
}

const showLevel = (level: number) => document.documentElement.style.setProperty("--level", level.toFixed(2));

/** Reports the loudness of a sound about 60 times a second, until the returned function is called. */
function watchLevel(source: AudioNode, onLevel: (loudness: number) => void): () => void {
  const analyser = audio().createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const loudness = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
    showLevel(Math.min(1, loudness * 8));
    onLevel(loudness);
  }, 16);
  return () => {
    clearInterval(timer);
    analyser.disconnect();
    showLevel(0);
  };
}

export class VoiceProblem extends Error {}

export interface Listening {
  /** The words, or an empty text if nobody spoke. */
  text: Promise<string>;
  /** Stop recording and use what was said so far. */
  finish: () => void;
  /** Stop and throw the recording away. */
  cancel: () => void;
}

export function listen(onRecorded: () => void): Listening {
  stopSpeaking(); // Otherwise the microphone hears Genie.
  let finish = () => {};
  let cancelled = false;
  let ended = false;
  const cancel = () => {
    cancelled = true;
    finish();
  };
  const sound = audio();

  async function run(): Promise<string> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (error) {
      const blocked = error instanceof DOMException && error.name === "NotAllowedError";
      throw new VoiceProblem(blocked ? "The microphone is blocked. Allow it in the browser's address bar, or type instead." : "I can't find a microphone. You can type instead.");
    }
    const recorder = new MediaRecorder(stream);
    const pieces: Blob[] = [];
    let heardSomeone = true;
    const stopped = new Promise<void>((resolve) => {
      recorder.ondataavailable = (event) => pieces.push(event.data);
      recorder.onstop = () => resolve();
    });
    finish = () => recorder.state !== "inactive" && recorder.stop();
    if (ended || cancelled) heardSomeone = false;
    const detect = pauseDetector(performance.now());
    recorder.start();
    const unwatch = watchLevel(sound.createMediaStreamSource(stream), (loudness) => {
      const state = detect(loudness, performance.now());
      if (state === "listening") return;
      if (state === "nothing said") heardSomeone = false;
      finish();
    });
    if (!heardSomeone) finish();
    await stopped;
    unwatch();
    for (const track of stream.getTracks()) track.stop();
    if (cancelled || !heardSomeone) return "";
    onRecorded();
    const wav = await toWav(new Blob(pieces, { type: recorder.mimeType }));
    const res = await fetch("/api/listen", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, body?.error?.message ?? "I couldn't hear that. Please try again.");
    return cancelled ? "" : body.text;
  }
  return { text: run(), finish: () => { ended = true; finish(); }, cancel };
}

/** 16 kHz, one channel: small enough to send quickly, and all that speech needs. */
async function toWav(recording: Blob): Promise<Blob> {
  const decoded = await audio().decodeAudioData(await recording.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE)), SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const ascii = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, "data"); view.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Blob([view], { type: "audio/wav" });
}

let stopCurrent = () => {};
export function stopSpeaking() {
  stopCurrent();
  stopCurrent = () => {};
}

/** Reads a reply aloud. Resolves to true when it was heard to the end, and false if it was stopped. */
export async function speak(reply: string, onStart: () => void): Promise<boolean> {
  stopSpeaking();
  let stopped = false;
  const abort = new AbortController();
  stopCurrent = () => {
    stopped = true;
    abort.abort();
  };
  const timer = setTimeout(() => abort.abort(), NATURAL_VOICE_WITHIN_MS);
  let clip: AudioBuffer | null = null;
  try {
    const res = await fetch("/api/speak", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: abort.signal,
      body: JSON.stringify({ text: speakable(reply).slice(0, 600) }),
    });
    if (res.status === 200) clip = await audio().decodeAudioData(await res.arrayBuffer());
  } catch {
    // Too slow or offline. The browser's voice takes over.
  }
  clearTimeout(timer);
  if (stopped) return false;
  onStart();
  return clip ? playClip(clip) : browserVoice(reply);
}

function playClip(clip: AudioBuffer): Promise<boolean> {
  return new Promise((resolve) => {
    const source = audio().createBufferSource();
    source.buffer = clip;
    source.connect(audio().destination);
    const unwatch = watchLevel(source, () => {});
    let whole = true;
    source.onended = () => {
      unwatch();
      resolve(whole);
    };
    stopCurrent = () => {
      whole = false;
      source.stop();
    };
    source.start();
  });
}

function browserVoice(reply: string): Promise<boolean> {
  if (!("speechSynthesis" in window)) return Promise.resolve(true);
  const language = /\p{Script=Devanagari}/u.test(reply) ? "hi-IN" : "en-IN";
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.replace("_", "-") === language);
  const voice = voices.find((v) => /natural|google|neural/i.test(v.name)) ?? voices[0];
  // Sentence by sentence, because Chrome goes silent in the middle of long texts.
  const lines = sentencesOf(reply).map((sentence) => {
    const line = new SpeechSynthesisUtterance(sentence);
    line.lang = language;
    line.pitch = 1.1;
    if (voice) line.voice = voice;
    return line;
  });
  const last = lines.at(-1);
  if (!last) return Promise.resolve(true);
  return new Promise((resolve) => {
    stopCurrent = () => {
      speechSynthesis.cancel();
      showLevel(0);
      resolve(false);
    };
    showLevel(0.4);
    last.onend = last.onerror = () => {
      showLevel(0);
      resolve(true);
    };
    for (const line of lines) speechSynthesis.speak(line);
  });
}

export const problemOf = (error: unknown) =>
  error instanceof VoiceProblem || error instanceof ApiError ? error.message : "I couldn't hear that. Try once more, or type it.";

import { ApiError } from "./api";
import { pauseDetector } from "./pause";
import { sentencesOf, speakable } from "./speakable";

// The microphone and the speaker. Gemini turns speech into text and text into speech, through our
// server. If no natural voice is free, the browser's own voice reads the answer.

const SAMPLE_RATE = 16_000;
const NATURAL_VOICE_WITHIN_MS = 5_500;
const BROWSER_VOICE_WITHIN_MS = 2_500;

export const canListen = () => Boolean(navigator.mediaDevices?.getUserMedia) && "MediaRecorder" in window;

let context: AudioContext | undefined;
/** Browsers allow sound only after a click, so the first call must come from one. */
function audio(): AudioContext {
  context ??= new AudioContext();
  void context.resume();
  return context;
}

/** Resolves once the browser allows sound: at once after a click on the page, otherwise at the next one. */
export function soundIsOn(): Promise<void> {
  const sound = audio();
  if (sound.state === "running") return Promise.resolve();
  return new Promise((resolve) => {
    const wake = () => void sound.resume();
    const check = () => {
      if (sound.state !== "running") return;
      sound.removeEventListener("statechange", check);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      resolve();
    };
    sound.addEventListener("statechange", check);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    check();
  });
}

/** Two soft notes that say "I heard you", for someone who is not looking at the screen. */
export function chime() {
  const sound = audio();
  [660, 990].forEach((pitch, i) => {
    const at = sound.currentTime + i * 0.09;
    const note = sound.createOscillator();
    const volume = sound.createGain();
    note.frequency.value = pitch;
    volume.gain.setValueAtTime(0.06, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.12);
    note.connect(volume).connect(sound.destination);
    note.start(at);
    note.stop(at + 0.13);
  });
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

export interface Recording { stream: MediaStream; recorder: MediaRecorder; pieces: Blob[] }

export async function openMicrophone(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (error) {
    const blocked = error instanceof DOMException && error.name === "NotAllowedError";
    throw new VoiceProblem(blocked ? "The microphone is blocked. Allow it in the browser's address bar, or type instead." : "I can't find a microphone. You can type instead.");
  }
}

export function record(stream: MediaStream): Recording {
  const recorder = new MediaRecorder(stream);
  const pieces: Blob[] = [];
  recorder.ondataavailable = (event) => pieces.push(event.data);
  recorder.start();
  return { stream, recorder, pieces };
}

/** With `started`, continues a recording that already holds "Hello Genie" and maybe the request. */
export function listen(onRecorded: () => void, started?: Recording): Listening {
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
    const { stream, recorder, pieces } = started ?? record(await openMicrophone());
    let heardSomeone = true;
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    finish = () => recorder.state !== "inactive" && recorder.stop();
    if (ended || cancelled) heardSomeone = false;
    const detect = pauseDetector(performance.now());
    const unwatch = watchLevel(sound.createMediaStreamSource(stream), (loudness) => {
      const state = detect(loudness, performance.now());
      if (state === "listening") return;
      if (state === "nothing said" && !started) heardSomeone = false; // After the wake word, the request may be in there already.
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

/** How much of the reply has been said, from 0 to 1. The first call means that the voice has started. */
type OnProgress = (said: number) => void;
/** Genie's usual speed, used until the length of the sound is known. */
const LETTERS_A_SECOND = 14;

/** Reads a reply aloud. Resolves to true when it was heard to the end, and false if it was stopped. */
export async function speak(reply: string, onProgress: OnProgress): Promise<boolean> {
  stopSpeaking();
  let stopped = false;
  const abort = new AbortController();
  stopCurrent = () => {
    stopped = true;
    abort.abort();
  };
  const text = speakable(reply).slice(0, 600);
  const timer = setTimeout(() => abort.abort(), NATURAL_VOICE_WITHIN_MS);
  try {
    if (audio().state === "running") {
      const res = await fetch("/api/speak", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: abort.signal, body: JSON.stringify({ text }),
      });
      const reader = res.status === 200 ? res.body?.getReader() : undefined;
      const first = await reader?.read();
      clearTimeout(timer);
      if (stopped) return false;
      if (reader && first?.value) {
        const rate = Number(/rate=(\d+)/.exec(res.headers.get("Content-Type") ?? "")?.[1] ?? 24_000);
        return await playLive(first.value, reader, rate, text.length / LETTERS_A_SECOND, abort, onProgress);
      }
    }
  } catch {
    // Too slow or offline. The browser's voice takes over.
  }
  clearTimeout(timer);
  return stopped ? false : browserVoice(reply, onProgress);
}

/** Plays sound while it is still arriving. */
function playLive(first: Uint8Array, reader: ReadableStreamDefaultReader<Uint8Array>, rate: number, guess: number, abort: AbortController, onProgress: OnProgress): Promise<boolean> {
  const sound = audio();
  const out = sound.createGain();
  out.connect(sound.destination);
  const unwatch = watchLevel(out, () => {});
  const startsAt = sound.currentTime + 0.1;
  let endsAt = startsAt;
  let complete = false;
  let halfSample: number[] = [];

  function add(bytes: Uint8Array) {
    const whole = Uint8Array.from([...halfSample, ...bytes]);
    const count = Math.floor(whole.length / 2);
    halfSample = [...whole.subarray(count * 2)];
    if (!count) return;
    const view = new DataView(whole.buffer);
    const buffer = sound.createBuffer(1, count, rate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < count; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
    const source = sound.createBufferSource();
    source.buffer = buffer;
    source.connect(out);
    endsAt = Math.max(endsAt, sound.currentTime + 0.03); // After a gap in the network, carry on from now.
    source.start(endsAt);
    endsAt += buffer.duration;
  }
  async function receive() {
    add(first);
    for (let next = await reader.read(); !next.done; next = await reader.read()) add(next.value);
  }
  void receive().catch(() => {}).finally(() => { complete = true; });

  return new Promise((resolve) => {
    const finish = (whole: boolean) => {
      clearInterval(timer);
      unwatch();
      out.disconnect();
      resolve(whole);
    };
    const timer = setInterval(() => {
      const now = sound.currentTime;
      if (complete && now >= endsAt) return finish(true);
      const length = complete ? endsAt - startsAt : Math.max(guess, endsAt - startsAt);
      if (now >= startsAt) onProgress(Math.min(1, (now - startsAt) / length));
    }, 60);
    stopCurrent = () => {
      abort.abort();
      finish(false);
    };
  });
}

export const GREETING = "Haan, bolo! Kya khaoge?";
let greetingClip: Promise<AudioBuffer> | undefined;

/** Answers someone who only called his name. The clip is part of the site, so it plays at once. */
export async function greet(): Promise<boolean> {
  stopSpeaking();
  let stopped = false;
  stopCurrent = () => { stopped = true; };
  greetingClip ??= fetch("/haan-bolo.wav").then((res) => {
    if (!res.ok) throw new Error(`Greeting: ${res.status}`);
    return res.arrayBuffer();
  }).then((bytes) => audio().decodeAudioData(bytes));
  const clip = await greetingClip.catch(() => {
    greetingClip = undefined;
    return null;
  });
  if (stopped) return false;
  return clip ? playClip(clip) : browserVoice(GREETING, () => {});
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

function browserVoice(reply: string, onProgress: OnProgress): Promise<boolean> {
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
    let timer: ReturnType<typeof setInterval> | undefined;
    const finish = (whole: boolean) => {
      clearInterval(timer);
      clearTimeout(silent);
      speechSynthesis.cancel();
      showLevel(0);
      resolve(whole);
    };
    const silent = setTimeout(() => finish(true), BROWSER_VOICE_WITHIN_MS); // No voice at all: the text is enough.
    stopCurrent = () => finish(false);
    lines[0]!.onstart = () => {
      clearTimeout(silent);
      showLevel(0.4);
      const startedAt = performance.now();
      timer = setInterval(() => onProgress(Math.min(1, ((performance.now() - startedAt) / 1000) * LETTERS_A_SECOND / reply.length)), 60);
    };
    last.onend = last.onerror = () => finish(true);
    for (const line of lines) speechSynthesis.speak(line);
  });
}

export const problemOf = (error: unknown) =>
  error instanceof VoiceProblem || error instanceof ApiError ? error.message : "I couldn't hear that. Try once more, or type it.";

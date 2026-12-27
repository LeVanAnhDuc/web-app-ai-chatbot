import { SPEECH_CHARS_MAX, type VoiceLanguage } from '@ai-chatbot/shared';
import { ApiError } from '@/libs/api';
import { getSpeech } from '@/requests/voice';
import { languageOf, piecesOf, sentencesOf } from './speechText';

export type ReadProblem = 'nothing' | 'noVoice' | 'readBusy' | 'readFailed';

/** The answer that is read out now; there is one at a time in a tab. */
interface Reading {
  id: string;
  /** Not a sound yet. */
  preparing: boolean;
}

/** Longer ones make some voices of Chrome fall silent halfway. */
const DEVICE_CHARS_MAX = 200;
/** Chrome names its voices only after a moment. */
const VOICES_WAIT_MS = 700;
/** The shortest sound there is: Safari lets an element play later if a press once started it. */
const SILENCE =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

let reading: Reading | null = null;
let stopNow: (() => void) | null = null;
/** A recording is under way: what is read out would end up in it. */
let held = false;
const listeners = new Set<() => void>();

function set(next: Reading | null) {
  reading = next;
  for (const listener of listeners) listener();
}

export const getReading = () => reading;
export function onReading(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const isReadingHeld = () => held;
export function holdReading(on: boolean): void {
  if (on) stopReading();
  held = on;
  for (const listener of listeners) listener();
}

export function stopReading(): void {
  const stop = stopNow;
  stopNow = null;
  if (reading) set(null);
  stop?.();
}

/** Reads an answer out until its end or `stopReading`. Only a press may start it. */
export async function readAloud(
  id: string,
  markdown: string,
  onProblem: (problem: ReadProblem) => void,
): Promise<void> {
  stopReading();
  const sentences = sentencesOf(markdown, DEVICE_CHARS_MAX);
  if (sentences.length === 0) return onProblem('nothing');
  const language = languageOf(sentences.join(' '));

  const gone = new AbortController();
  const { signal } = gone;
  stopNow = () => gone.abort();
  set({ id, preparing: true });
  const player = new Audio(SILENCE);
  player.play().catch(() => undefined);
  const onSound = () => {
    if (!signal.aborted && reading?.preparing) set({ id, preparing: false });
  };

  try {
    const voice = await deviceVoice(language);
    if (signal.aborted) return;
    if (voice) await speakOnDevice(sentences, voice, signal, onSound);
    else {
      const pieces = piecesOf(sentences, SPEECH_CHARS_MAX);
      await playFromServer(pieces, language, player, signal, onSound);
    }
  } catch (err) {
    if (!signal.aborted) onProblem(problemOf(err));
  } finally {
    // Not the one that took its place.
    if (!signal.aborted) stopReading();
  }
}

function problemOf(err: unknown): ReadProblem {
  if (!(err instanceof ApiError)) return 'readFailed';
  if (err.status === 404) return 'noVoice';
  const isBusy = err.status === 429 || err.body?.code === 'PROVIDER_RATE_LIMITED';
  return isBusy ? 'readBusy' : 'readFailed';
}

async function deviceVoice(language: VoiceLanguage): Promise<SpeechSynthesisVoice | null> {
  const synth = window.speechSynthesis as SpeechSynthesis | undefined;
  if (!synth) return null;
  if (synth.getVoices().length === 0) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, VOICES_WAIT_MS);
      synth.addEventListener?.(
        'voiceschanged',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
  const own = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith(language));
  return own.find((v) => v.default) ?? own.find((v) => v.localService) ?? own[0] ?? null;
}

function speakOnDevice(
  sentences: string[],
  voice: SpeechSynthesisVoice,
  signal: AbortSignal,
  onSound: () => void,
): Promise<void> {
  const synth = window.speechSynthesis;
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => {
      synth.cancel();
      resolve();
    });
    synth.cancel();
    sentences.forEach((sentence, i) => {
      const utterance = new SpeechSynthesisUtterance(sentence);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.onstart = onSound;
      utterance.onerror = () => {
        // Chrome tells of the end of a stopped one only once the next is in the queue.
        if (signal.aborted) return;
        reject(new Error('speech'));
        synth.cancel();
      };
      if (i === sentences.length - 1) utterance.onend = () => resolve();
      synth.speak(utterance);
    });
  });
}

async function playFromServer(
  pieces: string[],
  language: VoiceLanguage,
  player: HTMLAudioElement,
  signal: AbortSignal,
  onSound: () => void,
): Promise<void> {
  const load = (i: number) => {
    if (i >= pieces.length) return null;
    const sound = getSpeech(pieces[i], language, signal);
    // Looked at when its turn comes.
    sound.catch(() => undefined);
    return sound;
  };
  let next = load(0);
  for (let i = 0; next; i++) {
    const sound = await next;
    if (signal.aborted) return;
    // The one after it loads while this one plays, so there is no gap.
    next = load(i + 1);
    await play(player, sound, signal, onSound);
    if (signal.aborted) return;
  }
}

function play(
  player: HTMLAudioElement,
  sound: Blob,
  signal: AbortSignal,
  onSound: () => void,
): Promise<void> {
  const url = URL.createObjectURL(sound);
  return new Promise<void>((resolve, reject) => {
    signal.addEventListener('abort', () => {
      player.pause();
      resolve();
    });
    player.onended = () => resolve();
    player.onerror = () => reject(new Error('sound'));
    player.src = url;
    player.play().then(onSound, reject);
  }).finally(() => {
    player.onended = null;
    player.onerror = null;
    URL.revokeObjectURL(url);
  });
}

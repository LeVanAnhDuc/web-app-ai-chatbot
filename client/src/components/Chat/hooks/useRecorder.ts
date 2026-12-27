'use client';

import { useLocale } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { VOICE_SECONDS_MAX } from '@ai-chatbot/shared';
import { ApiError } from '@/libs/api';
import { transcribe } from '@/requests/voice';
import { holdReading } from '../libs/readAloud';

export type RecordProblem = 'denied' | 'noMic' | 'silent' | 'busy' | 'failed';

export interface Recorder {
  state: 'idle' | 'listening' | 'writing';
  /** Whole seconds so far. */
  seconds: number;
  /** How loud it is now, 0 to 1. */
  level: number;
  start(): void;
  /** Ends the recording and turns it into text. */
  finish(): void;
  cancel(): void;
}

const TICK_MS = 100;
/** Louder than a quiet room behind a microphone that filters noise. */
const SPEECH_RMS = 0.012;
/** Ticks above that before it counts as speech: a click or a cough is shorter. */
const SPEECH_TICKS = 2;
/** What every browser that records can do one of; the first is the smallest. */
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

export const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && navigator.mediaDevices?.getUserMedia !== undefined;

interface Session {
  gone: AbortController;
  recorder?: MediaRecorder;
}

const problemOf = (err: unknown): RecordProblem => {
  if (err instanceof ApiError) {
    const isBusy = err.status === 429 || err.body?.code === 'PROVIDER_RATE_LIMITED';
    return isBusy ? 'busy' : 'failed';
  }
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  return name === 'NotFoundError' ? 'noMic' : 'failed';
};

/** Speech to text for the composer (FR-52). The recording is dropped once it is text. */
export function useRecorder({
  onText,
  onProblem,
}: {
  onText(text: string): void;
  onProblem(problem: RecordProblem): void;
}): Recorder {
  const locale = useLocale();
  const [state, setState] = useState<Recorder['state']>('idle');
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const session = useRef<Session | null>(null);
  const handlers = useRef({ onText, onProblem });
  useEffect(() => {
    handlers.current = { onText, onProblem };
  });

  const cancel = useCallback(() => {
    session.current?.gone.abort();
    session.current = null;
    holdReading(false);
    setState('idle');
  }, []);
  // Never listen on behind the user's back.
  useEffect(
    () => () => {
      if (!session.current) return;
      session.current.gone.abort();
      holdReading(false);
    },
    [],
  );

  async function start() {
    if (session.current) return;
    holdReading(true);
    const mine: Session = { gone: new AbortController() };
    session.current = mine;
    const { signal } = mine.gone;
    try {
      const { recording, heard } = await record(mine, signal, {
        onStart: () => {
          setSeconds(0);
          setLevel(0);
          setState('listening');
        },
        onTick: (now, loud) => {
          setSeconds(now);
          setLevel(loud);
        },
      });
      if (signal.aborted) return;
      setState('writing');
      const text = heard ? await transcribe(recording, locale === 'en' ? 'en' : 'vi', signal) : '';
      if (signal.aborted) return;
      if (text) handlers.current.onText(text);
      else handlers.current.onProblem('silent');
    } catch (err) {
      if (!signal.aborted) handlers.current.onProblem(problemOf(err));
    } finally {
      if (session.current === mine) {
        session.current = null;
        holdReading(false);
        setState('idle');
      }
    }
  }

  return {
    state,
    seconds,
    level,
    start: () => void start(),
    finish: () => {
      if (session.current?.recorder?.state === 'recording') session.current.recorder.stop();
    },
    cancel,
  };
}

/** Records until `session.recorder` is stopped, the time is up or `signal` aborts. */
async function record(
  session: Session,
  signal: AbortSignal,
  { onStart, onTick }: { onStart(): void; onTick(seconds: number, level: number): void },
): Promise<{ recording: Blob; heard: boolean }> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  if (signal.aborted) {
    release();
    return { recording: new Blob(), heard: false };
  }
  let context: AudioContext | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    context = new AudioContext();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);

    const recorder = new MediaRecorder(stream, {
      mimeType: TYPES.find((type) => MediaRecorder.isTypeSupported(type)),
      audioBitsPerSecond: 32_000,
    });
    session.recorder = recorder;
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const ended = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error('recorder'));
    });
    signal.addEventListener('abort', () => recorder.state !== 'inactive' && recorder.stop());

    recorder.start();
    onStart();
    const startedAt = Date.now();
    let loudTicks = 0;
    timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
      if (rms > SPEECH_RMS) loudTicks++;
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      onTick(seconds, Math.min(1, rms * 8));
      if (seconds >= VOICE_SECONDS_MAX && recorder.state === 'recording') recorder.stop();
    }, TICK_MS);
    await ended;
    // One that never got to run cannot tell.
    const measured = context.state === 'running';
    return { recording: new Blob(chunks), heard: !measured || loudTicks >= SPEECH_TICKS };
  } finally {
    clearInterval(timer);
    release();
    void context?.close();
  }
}

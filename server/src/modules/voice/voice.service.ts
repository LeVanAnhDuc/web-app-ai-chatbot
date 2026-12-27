import { Inject, Injectable, Logger } from '@nestjs/common';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { APICallError, generateSpeech } from 'ai';
import { VOICE_LANGUAGES } from '@ai-chatbot/shared';
import type { VoiceInfo, VoiceLanguage } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';
import { refused } from '../attachments/read-upload.js';
import { audioType } from './audio-type.js';

const TRANSCRIPTIONS = 'https://api.groq.com/openai/v1/audio/transcriptions';
/** Best first; each has a limit of its own. */
const LISTEN_MODELS = ['whisper-large-v3-turbo', 'whisper-large-v3'];
const SPEAK_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
const VOICE = 'Kore';
const TIMEOUT_MS = 30_000;

const LANGUAGE_NAMES: Record<string, VoiceLanguage> = {
  vietnamese: 'vi',
  vi: 'vi',
  english: 'en',
  en: 'en',
};

/**
 * What Whisper writes for a room without speech: closing lines of the videos it learned
 * from. It is as sure of them as of real words, so only the words tell. Whole lines only: a
 * made-up line in the box can be deleted, a real question that vanished cannot be got back.
 */
const PHANTOMS = [
  /^(các bạn )?hãy (subscribe|đăng ký) cho kênh [^?,]{0,30}( để không bỏ lỡ [^?,]{0,40})?$/iu,
  /^(cảm ơn|cám ơn) (các bạn|quý vị) đã (theo dõi|xem|lắng nghe)( video| kênh)?( (và )?hẹn gặp lại.{0,40})?[.!]*$/iu,
  /^(thanks|thank you)( so much)? for watching[.!]*$/iu,
];

interface Transcript {
  text: string;
  language: string;
}

/** How a provider failed: only its status, never what it wrote (NFR-SEC-02). */
class ProviderFailure extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

/** Speech to text by Groq, text to speech by Gemini (ADR-0034). Nothing is kept. */
@Injectable()
export class VoiceService {
  private readonly logger = new Logger('VoiceService');
  private readonly groqKey?: string;
  private readonly google?: ReturnType<typeof createGoogleGenerativeAI>;

  constructor(@Inject(ENV) env: Env) {
    this.groqKey = env.GROQ_API_KEY;
    if (env.GEMINI_API_KEY) {
      this.google = createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY });
    }
  }

  info(): VoiceInfo {
    return {
      listen: this.groqKey !== undefined,
      speak: this.google !== undefined,
    };
  }

  /** The words of a recording; empty when nobody spoke. */
  async transcribe(
    audio: Buffer,
    language: VoiceLanguage,
    signal: AbortSignal,
  ): Promise<string> {
    if (audio.length === 0) throw refused('FILE_EMPTY');
    const type = audioType(audio);
    if (!type) throw refused('FILE_UNSUPPORTED');
    const file = new Blob([new Uint8Array(audio)], { type: type.mediaType });
    const listen = (only?: VoiceLanguage) =>
      this.firstThatWorks(LISTEN_MODELS, signal, (model, within) =>
        this.listen(model, file, `voice.${type.extension}`, only, within),
      );
    const heard = await listen();
    if (heard.text === '' || LANGUAGE_NAMES[heard.language]) {
      return spoken(heard.text);
    }
    // Short Vietnamese is at times taken for a neighbour's language and written in its
    // script. People here speak one of two, so the one of the interface is tried.
    return spoken((await listen(language)).text);
  }

  /** `text` read out, as a WAV file. */
  async speak(
    text: string,
    language: VoiceLanguage,
    signal: AbortSignal,
  ): Promise<Uint8Array> {
    return this.firstThatWorks(SPEAK_MODELS, signal, async (model, within) => {
      const { audio } = await generateSpeech({
        model: this.google!.speech(model),
        text,
        voice: VOICE,
        language: language === 'vi' ? 'vi-VN' : 'en-US',
        outputFormat: 'wav',
        maxRetries: 0,
        abortSignal: within,
      });
      return audio.uint8Array;
    });
  }

  private async listen(
    model: string,
    file: Blob,
    name: string,
    language: VoiceLanguage | undefined,
    signal: AbortSignal,
  ): Promise<Transcript> {
    const form = new FormData();
    form.set('file', file, name);
    form.set('model', model);
    form.set('temperature', '0');
    form.set('response_format', 'verbose_json');
    if (language) form.set('language', language);
    const res = await fetch(TRANSCRIPTIONS, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.groqKey}` },
      body: form,
      signal,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new ProviderFailure(res.status);
    }
    const body = (await res.json()) as { text?: unknown; language?: unknown };
    return {
      text: typeof body.text === 'string' ? body.text.trim() : '',
      language:
        typeof body.language === 'string' ? body.language.toLowerCase() : '',
    };
  }

  private async firstThatWorks<T>(
    models: string[],
    gone: AbortSignal,
    call: (model: string, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const signal = AbortSignal.any([gone, AbortSignal.timeout(TIMEOUT_MS)]);
    let status: number | undefined;
    for (const model of models) {
      try {
        return await call(model, signal);
      } catch (err) {
        status = statusOf(err);
        if (gone.aborted) break;
        this.logger.warn(
          `model=${model} ${signal.aborted ? 'timeout' : `status=${status ?? 'none'}`}`,
        );
        if (signal.aborted) {
          throw new ApiException(504, { code: 'PROVIDER_TIMEOUT' });
        }
        // The recording or the text itself is what it does not take.
        if (status === 400 || status === 413) break;
      }
    }
    throw status === 429
      ? new ApiException(503, { code: 'PROVIDER_RATE_LIMITED' })
      : new ApiException(502, { code: 'PROVIDER_UNAVAILABLE' });
  }
}

/** `text` without what nobody said. */
function spoken(text: string): string {
  const isWords = /[\p{L}\p{N}]/u.test(text);
  return isWords && !PHANTOMS.some((phantom) => phantom.test(text)) ? text : '';
}

function statusOf(err: unknown): number | undefined {
  if (err instanceof ProviderFailure) return err.status;
  return APICallError.isInstance(err) ? err.statusCode : undefined;
}

export const isVoiceLanguage = (value: unknown): value is VoiceLanguage =>
  (VOICE_LANGUAGES as readonly unknown[]).includes(value);

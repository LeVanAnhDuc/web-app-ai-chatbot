import {
  Body,
  Controller,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { VOICE_BYTES_MAX } from '@ai-chatbot/shared';
import {
  ApiException,
  notFound,
} from '../../common/exceptions/api-exception.js';
import { readBody } from '../../common/http/read-body.js';
import { refused } from '../attachments/read-upload.js';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { UserThrottlerGuard } from '../auth/user-throttler.guard.js';
import { SpeechDto } from './dto.js';
import { isVoiceLanguage, VoiceService } from './voice.service.js';

/** The free keys are shared by every account: nobody may use them up alone. */
const HOUR = 3_600_000;

@Controller('voice')
@UseGuards(AccessGuard, UserThrottlerGuard)
export class VoiceController {
  /** Accounts with a recording under way: each holds it in memory. */
  private readonly busy = new Set<string>();

  constructor(private readonly voice: VoiceService) {}

  /** A recording as the whole body, `application/octet-stream`; `language` is a hint. */
  @Post('transcriptions')
  @HttpCode(200)
  @Throttle({ auth: { limit: 60, ttl: HOUR } })
  async transcribe(
    @CurrentUserId() userId: string,
    @Query('language') language: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ text: string }> {
    if (!this.voice.info().listen) throw notFound();
    if (this.busy.has(userId)) {
      throw new ApiException(429, { code: 'RATE_LIMITED' });
    }
    this.busy.add(userId);
    try {
      const signal = goneSignal(res);
      const audio = await readBody(req, VOICE_BYTES_MAX);
      if (!audio) throw refused('FILE_TOO_LARGE');
      const hint = isVoiceLanguage(language) ? language : 'vi';
      return { text: await this.voice.transcribe(audio, hint, signal) };
    } finally {
      this.busy.delete(userId);
    }
  }

  /** A piece of an answer read out. */
  @Post('speech')
  @HttpCode(200)
  @Throttle({ auth: { limit: 120, ttl: HOUR } })
  async speak(@Body() dto: SpeechDto, @Res() res: Response): Promise<void> {
    if (!this.voice.info().speak) throw notFound();
    const wav = await this.voice.speak(dto.text, dto.language, goneSignal(res));
    res
      .set({
        'Content-Type': 'audio/wav',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      })
      .end(Buffer.from(wav));
  }
}

/** Aborts when the browser leaves: nobody listens to the rest. */
function goneSignal(res: Response): AbortSignal {
  const gone = new AbortController();
  res.once('close', () => gone.abort());
  return gone.signal;
}

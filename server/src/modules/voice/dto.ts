import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { SPEECH_CHARS_MAX, VOICE_LANGUAGES } from '@ai-chatbot/shared';
import type { VoiceLanguage } from '@ai-chatbot/shared';

export class SpeechDto {
  @IsString({ message: 'REQUIRED' })
  @IsNotEmpty({ message: 'REQUIRED' })
  @MaxLength(SPEECH_CHARS_MAX, { message: 'TEXT_TOO_LONG' })
  text!: string;

  @IsIn(VOICE_LANGUAGES, { message: 'REQUIRED' })
  language!: VoiceLanguage;
}

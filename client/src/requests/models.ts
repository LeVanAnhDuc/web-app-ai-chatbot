import type { ModelInfo, VoiceInfo } from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

export const getModels = () => apiFetch<{ models: ModelInfo[]; voice?: VoiceInfo }>('/models');

import type { ModelInfo } from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

export const getModels = () => apiFetch<{ models: ModelInfo[] }>('/models');

import type { ModelInfo } from '@ai-chatbot/shared';
import { apiFetch } from '@/lib/api';

export const getModels = () => apiFetch<{ models: ModelInfo[] }>('/models');

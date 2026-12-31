import type { ModelList } from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

export const getModels = () => apiFetch<ModelList>('/models');

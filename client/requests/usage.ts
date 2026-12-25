import type { UsageHistory, UsageToday } from '@ai-chatbot/shared';
import { apiFetch } from '@/lib/api';

export const getUsageToday = () => apiFetch<UsageToday>('/usage/today');

export const getUsageHistory = () => apiFetch<UsageHistory>('/usage/history');

/** Token usage, daily limits and the admin screens (FR-21 to FR-25). */
import type { ProviderId } from './chat';
import type { PublicUser, UserRole } from './user';

/** A limit is a whole number from 0 (model blocked) to this. */
export const LIMIT_TOKENS_MAX = 1_000_000_000;
/** How many UTC days the history covers, today included. */
export const USAGE_DAYS = 30;
export const USER_PAGE_SIZES = [25, 50, 100] as const;

export interface ModelUsage {
  modelId: string;
  label: string;
  provider: ProviderId | null;
  used: number;
  limit: number | null;
  turns: number;
}

export interface UsageToday {
  resetsAt: string;
  models: ModelUsage[];
}

export interface UsageDay {
  day: string;
  models: { modelId: string; tokens: number; turns: number }[];
}

export interface UsageHistory {
  days: UsageDay[];
  models: { modelId: string; label: string; provider: ProviderId | null }[];
}

export interface QuotaMetric {
  kind: 'requests' | 'tokens';
  window: 'day' | 'minute';
  modelId?: string;
  modelLabel?: string;
  used: number;
  limit: number | null;
  source: 'provider' | 'counted';
  observedAt: string;
  resetsAt: string | null;
  editable: boolean;
}

export interface ProviderQuota {
  provider: ProviderId;
  status: 'ok' | 'unavailable';
  metrics: QuotaMetric[];
}

/** Accounts named by the overview of the admin area. */
export const TOP_USERS = 5;

/** The whole app in the days of the history: numbers only, never what was written. */
export interface AdminStats {
  /** Of all accounts together. */
  history: UsageHistory;
  /** Accounts that asked something, by day of the history. */
  activeUsers: number[];
  /** `joined`: in the days of the history. */
  users: { total: number; joined: number };
  /** Attached files of every account. */
  files: { count: number; bytes: number };
  /** Most tokens in the days of the history first. */
  topUsers: { id: string; email: string; tokens: number; turns: number }[];
}

export interface ModelLimitRow {
  modelId: string;
  label: string;
  provider: ProviderId;
  dailyTokens: number | null;
}

/** A model as an admin switches it on and off for everyone (FR-49). */
export interface ModelSwitch {
  modelId: string;
  label: string;
  provider: ProviderId;
  enabled: boolean;
  /** Without the key of its provider nobody can use it, whatever `enabled` says. */
  hasKey: boolean;
}

export interface AdminUserRow {
  id: string;
  email: string;
  role: UserRole;
  tokensToday: number;
}

export interface AdminUserPage {
  items: AdminUserRow[];
  total: number;
}

export interface AdminUserDetail {
  user: PublicUser & { createdAt: string };
  today: UsageToday;
  limits: (ModelLimitRow & { defaultTokens: number | null })[];
  history: UsageHistory;
}

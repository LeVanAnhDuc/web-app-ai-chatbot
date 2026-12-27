export interface Env {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DATABASE_URL: string;
  CLIENT_ORIGIN: string;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  /** 32 bytes in base64: encrypts what logins to apps leave in the database. */
  CREDENTIALS_KEY: string;
  COOKIE_DOMAIN?: string;
  /** Optional: a provider whose key is unset is simply absent from the catalog. */
  GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  GROQ_API_KEY?: string;
  VAAYA_API_KEY?: string;
  /** Workers AI needs both, so they are set together or not at all. */
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  /** Web search works without it, with a smaller allowance. */
  EXA_API_KEY?: string;
}

const NODE_ENVS = ['development', 'test', 'production'] as const;
const MIN_SECRET_LENGTH = 32;
/** Exactly 32 bytes in base64. */
const KEY_OF_32_BYTES = /^[A-Za-z0-9+/]{43}=?$/;
/** It becomes part of a URL. */
const CLOUDFLARE_ACCOUNT = /^[0-9a-f]{32}$/i;

/**
 * Validates the environment once at boot. Throws a single Error that lists
 * every missing/invalid key (never the values - they may be secrets).
 */
export function loadEnv(source: Record<string, string | undefined>): Env {
  const problems: string[] = [];

  const required = (key: string): string => {
    const value = source[key]?.trim();
    if (!value) {
      problems.push(`${key} is required`);
      return '';
    }
    return value;
  };

  const nodeEnvRaw = source.NODE_ENV?.trim() || 'development';
  if (!(NODE_ENVS as readonly string[]).includes(nodeEnvRaw)) {
    problems.push(`NODE_ENV must be one of ${NODE_ENVS.join(', ')}`);
  }

  const portRaw = source.PORT?.trim() || '5400';
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    problems.push('PORT must be an integer between 1 and 65535');
  }

  const databaseUrl = required('DATABASE_URL');
  const clientOrigin = required('CLIENT_ORIGIN');
  const access = required('JWT_ACCESS_SECRET');
  const refresh = required('JWT_REFRESH_SECRET');
  const credentialsKey = required('CREDENTIALS_KEY');

  if (access && access.length < MIN_SECRET_LENGTH) {
    problems.push(
      `JWT_ACCESS_SECRET must be at least ${MIN_SECRET_LENGTH} characters`,
    );
  }
  if (refresh && refresh.length < MIN_SECRET_LENGTH) {
    problems.push(
      `JWT_REFRESH_SECRET must be at least ${MIN_SECRET_LENGTH} characters`,
    );
  }
  if (access && refresh && access === refresh) {
    problems.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
  }

  if (credentialsKey && !KEY_OF_32_BYTES.test(credentialsKey)) {
    problems.push('CREDENTIALS_KEY must be 32 bytes in base64');
  }

  const cloudflareAccount = source.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!cloudflareAccount !== !source.CLOUDFLARE_API_TOKEN?.trim()) {
    problems.push(
      'CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN must be set together',
    );
  }
  if (cloudflareAccount && !CLOUDFLARE_ACCOUNT.test(cloudflareAccount)) {
    problems.push('CLOUDFLARE_ACCOUNT_ID must be 32 hexadecimal characters');
  }

  if (problems.length > 0) {
    throw new Error(`Invalid environment:\n- ${problems.join('\n- ')}`);
  }

  const cookieDomain = source.COOKIE_DOMAIN?.trim();
  const optional = (key: string): { [k: string]: string } => {
    const value = source[key]?.trim();
    return value ? { [key]: value } : {};
  };
  return {
    ...optional('GEMINI_API_KEY'),
    ...optional('OPENROUTER_API_KEY'),
    ...optional('GROQ_API_KEY'),
    ...optional('VAAYA_API_KEY'),
    ...optional('CLOUDFLARE_ACCOUNT_ID'),
    ...optional('CLOUDFLARE_API_TOKEN'),
    ...optional('EXA_API_KEY'),
    NODE_ENV: nodeEnvRaw as Env['NODE_ENV'],
    PORT: port,
    DATABASE_URL: databaseUrl,
    CLIENT_ORIGIN: clientOrigin,
    JWT_ACCESS_SECRET: access,
    JWT_REFRESH_SECRET: refresh,
    CREDENTIALS_KEY: credentialsKey,
    ...(cookieDomain ? { COOKIE_DOMAIN: cookieDomain } : {}),
  };
}

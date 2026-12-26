import { describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import type { Env } from '../../config/env.js';
import { ModelCatalog } from './model-catalog.service.js';
import { MODELS } from './models.config.js';

const base: Env = {
  NODE_ENV: 'test',
  PORT: 5400,
  DATABASE_URL: 'postgresql://u:p@localhost/db',
  CLIENT_ORIGIN: 'http://localhost:3400',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  CREDENTIALS_KEY: Buffer.alloc(32).toString('base64'),
};
const geminiId = MODELS.find((m) => m.provider === 'gemini')!.id;
const openrouterId = MODELS.find((m) => m.provider === 'openrouter')!.id;

describe('ModelCatalog', () => {
  it('lists only providers whose key is set', () => {
    const catalog = new ModelCatalog({ ...base, GEMINI_API_KEY: 'k' });
    const list = catalog.available();
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((m) => m.provider === 'gemini')).toBe(true);
  });

  it('lists the Workers AI models once the account and the token are set', () => {
    const half = new ModelCatalog({ ...base, CLOUDFLARE_API_TOKEN: 't' });
    expect(half.available()).toEqual([]);

    const catalog = new ModelCatalog({
      ...base,
      CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      CLOUDFLARE_API_TOKEN: 't',
    });
    expect(catalog.available().map((m) => m.id)).toEqual([
      'gemma-4-26b',
      'cloudflare-gpt-oss-120b',
    ]);
    expect(catalog.resolve('gemma-4-26b')?.model).toMatchObject({
      modelId: '@cf/google/gemma-4-26b-a4b-it',
    });
  });

  it.each([
    ['GROQ_API_KEY', 'groq'],
    ['VAAYA_API_KEY', 'vaaya'],
  ])('%s switches the models of %s on', (key, provider) => {
    const list = new ModelCatalog({ ...base, [key]: 'k' }).available();
    expect(list.length).toBeGreaterThan(1);
    expect(list.every((m) => m.provider === provider)).toBe(true);
  });

  it('says which models are chat-only', () => {
    const catalog = new ModelCatalog({ ...base, GEMINI_API_KEY: 'k' });
    expect(catalog.available().map((m) => [m.id, m.chatOnly])).toEqual([
      ['gemini-flash-lite', undefined],
      ['gemini-3-1-flash-lite', true],
    ]);
  });

  it('gives every model its own id and label', () => {
    expect(new Set(MODELS.map((m) => m.id)).size).toBe(MODELS.length);
    expect(new Set(MODELS.map((m) => m.label)).size).toBe(MODELS.length);
  });

  it('is empty when no key is set', () => {
    expect(new ModelCatalog(base).available()).toEqual([]);
  });

  it('never exposes providerModelId or contextChars', () => {
    const catalog = new ModelCatalog({
      ...base,
      GEMINI_API_KEY: 'k',
      OPENROUTER_API_KEY: 'k',
    });
    for (const m of catalog.available()) {
      expect(
        Object.keys(m)
          .filter((k) => k !== 'chatOnly' && k !== 'images')
          .sort(),
      ).toEqual(['descriptionKey', 'id', 'label', 'provider']);
    }
  });

  it('resolves a known model whose key is set, with its config', () => {
    const catalog = new ModelCatalog({ ...base, GEMINI_API_KEY: 'k' });
    const found = catalog.resolve(geminiId);
    expect(found?.config.id).toBe(geminiId);
    expect(found?.config.contextChars).toBe(24_000);
    expect(found?.model).toBeDefined();
  });

  it('resolves to null for an unknown id', () => {
    const catalog = new ModelCatalog({ ...base, GEMINI_API_KEY: 'k' });
    expect(catalog.resolve('nope')).toBeNull();
  });

  it('resolves to null when the provider key is missing', () => {
    const catalog = new ModelCatalog({ ...base, GEMINI_API_KEY: 'k' });
    expect(catalog.resolve(openrouterId)).toBeNull();
  });

  it('overrideForTests injects a mock model for a model whose key is set', () => {
    const catalog = new ModelCatalog({ ...base, GEMINI_API_KEY: 'k' });
    const mock = new MockLanguageModelV4();
    catalog.overrideForTests({ [geminiId]: mock });
    expect(catalog.resolve(geminiId)?.model).toBe(mock);
  });
});

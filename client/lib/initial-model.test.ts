import type { ModelInfo } from '@ai-chatbot/shared';
import { describe, expect, it } from 'vitest';
import { initialModel, lastAnswerModel } from './initial-model';

const model = (id: string): ModelInfo => ({
  id,
  provider: 'gemini',
  label: id,
  descriptionKey: `models.${id}.description`,
});
const models = ['first', 'answer', 'project', 'global'].map(model);
const pick = (over: Partial<Parameters<typeof initialModel>[0]> = {}) =>
  initialModel({
    models,
    lastAnswerModelId: 'answer',
    projectDefault: 'project',
    globalChoice: 'global',
    ...over,
  })?.id;

describe('initialModel', () => {
  it('takes the last answer, else the project default, else the global choice', () => {
    expect(pick()).toBe('answer');
    expect(pick({ lastAnswerModelId: null })).toBe('project');
    expect(pick({ lastAnswerModelId: null, projectDefault: null })).toBe('global');
  });

  it('skips a model that is no longer offered', () => {
    expect(pick({ lastAnswerModelId: 'gone' })).toBe('project');
    expect(pick({ lastAnswerModelId: 'gone', projectDefault: 'gone' })).toBe('global');
    expect(pick({ lastAnswerModelId: 'gone', projectDefault: null, globalChoice: 'gone' })).toBe(
      'first',
    );
    expect(pick({ models: [] })).toBeUndefined();
  });
});

describe('lastAnswerModel', () => {
  const answer = (modelId: string, status: 'complete' | 'stopped' | 'error') => ({
    id: modelId,
    role: 'assistant' as const,
    parts: [],
    metadata: { modelId, status },
  });
  it('is the model of the newest answer; a failed attempt is none', () => {
    expect(lastAnswerModel([])).toBeNull();
    expect(lastAnswerModel([answer('a', 'complete'), answer('b', 'stopped')])).toBe('b');
    expect(lastAnswerModel([answer('a', 'complete'), answer('b', 'error')])).toBe('a');
  });
});

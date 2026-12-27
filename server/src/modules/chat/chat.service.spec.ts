import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { ModelCatalog } from '../ai/model-catalog.service.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import type { PageEditsService } from '../conversations/page-edits.service.js';
import type { ConversationsService } from '../conversations/conversations.service.js';
import type { PluginsService } from '../plugins/plugins.service.js';
import type { PluginToolsService } from '../plugins/plugin-tools.service.js';
import type { ProjectsService } from '../projects/projects.service.js';
import type { SkillsService } from '../skills/skills.service.js';
import type { UsageService } from '../usage/usage.service.js';
import type { AttachmentsService } from '../attachments/attachments.service.js';
import type { OfficeToolsService } from '../attachments/office-tools.service.js';
import type { WebToolsService } from '../web/web-tools.service.js';
import type { UsersService } from '../users/users.service.js';
import type { AnswerService } from './answer.service.js';
import { FailedModels } from './failed-models.js';
import type { ChatRequestDto } from './dto/chat-request.dto.js';
import { ChatService } from './chat.service.js';

function serviceWhereSaveFails(code: string): ChatService {
  const catalog = {
    resolve: () => ({ model: {}, config: { contextChars: 1000 } }),
  } as unknown as ModelCatalog;
  const conversations = {
    webSearchOf: vi.fn().mockResolvedValue(false),
    findOwned: vi.fn().mockResolvedValue({ id: 'c' }),
    findMessage: vi.fn().mockResolvedValue(null),
    pendingCompare: vi.fn().mockResolvedValue(null),
    saveUserMessage: vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('db'), { code })),
  } as unknown as ConversationsService;
  return new ChatService(
    catalog,
    conversations,
    {} as PageEditsService,
    {} as UsersService,
    {} as SkillsService,
    {} as ProjectsService,
    { assertWithinQuota: vi.fn() } as unknown as UsageService,
    {} as PluginsService,
    { forTurn: vi.fn() } as unknown as PluginToolsService,
    {} as WebToolsService,
    {
      assertUsable: vi.fn().mockResolvedValue(false),
    } as unknown as AttachmentsService,
    { forTurn: vi.fn() } as unknown as OfficeToolsService,
    {} as AnswerService,
    new FailedModels(),
  );
}

const body = {
  conversationId: 'c',
  isNew: false,
  modelId: 'm',
  trigger: 'submit-message',
  message: { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
} as ChatRequestDto;

describe('ChatService.handle when the conversation is deleted mid-request', () => {
  it.each(['P2003', 'P2025'])(
    'maps Prisma %s to 404 NOT_FOUND, not 500',
    async (code) => {
      const svc = serviceWhereSaveFails(code);
      const err = await svc
        .handle('u', body, {} as Response)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ApiException);
      expect((err as ApiException).getStatus()).toBe(404);
      expect((err as ApiException).getResponse()).toEqual({
        code: 'NOT_FOUND',
      });
    },
  );

  it('still rethrows an unrelated database error', async () => {
    const svc = serviceWhereSaveFails('P1001');
    const err = await svc
      .handle('u', body, {} as Response)
      .catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(ApiException);
  });
});

import { Inject, Injectable, Logger } from '@nestjs/common';
import { dynamicTool, jsonSchema } from 'ai';
import type { JSONSchema7, ToolSet } from 'ai';
import {
  WEB_READ_TOOL,
  WEB_SEARCH_TOOL,
  WEB_TOOLS_ID,
  webPages,
} from '@ai-chatbot/shared';
import type { ToolStepInfo } from '@ai-chatbot/shared';
import { cutWithNote } from '../../common/text/storable.js';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import {
  McpClientService,
  PluginCallError,
} from '../plugins/mcp-client.service.js';
import type { McpTarget } from '../plugins/mcp-client.service.js';
import { ToolFailure } from '../plugins/tool-failure.js';
import { typedWebUrls, webUrlKey } from './web-urls.js';

const EXA_URL = 'https://mcp.exa.ai/mcp';
const RESULTS = 6;
/** Of each result, so that a long one does not push the others out. */
const RESULT_CHARS = 2_400;
const PAGE_CHARS = 12_000;
const QUERY_MAX = 400;

const infoOf = (label: string): ToolStepInfo => ({
  pluginId: WEB_TOOLS_ID,
  plugin: 'Tìm web',
  label,
  access: 'read',
});

const stringInput = (name: string, description: string): JSONSchema7 => ({
  type: 'object',
  properties: { [name]: { type: 'string', description } },
  required: [name],
  additionalProperties: false,
});

const textOf = (input: unknown, name: string): string => {
  const value = (input as Record<string, unknown> | null)?.[name];
  return typeof value === 'string' ? value.trim() : '';
};

/** Search and reading of web pages, through the MCP server of Exa (ADR-0026). */
@Injectable()
export class WebToolsService {
  private readonly logger = new Logger(WebToolsService.name);
  private target: McpTarget;

  constructor(
    private readonly mcp: McpClientService,
    private readonly conversations: ConversationsService,
    @Inject(ENV) env: Env,
  ) {
    this.target = {
      url: EXA_URL,
      resultMax: 100_000,
      ...(env.EXA_API_KEY && { headers: { 'x-api-key': env.EXA_API_KEY } }),
    };
  }

  /** Test-only: a server on this machine in place of Exa. */
  overrideForTests(url: string): void {
    this.target = { ...this.target, url };
  }

  /** The tools of one turn; the caller has proven that the conversation is the user's. */
  toolsFor(conversationId: string): ToolSet {
    // A page could otherwise talk the model into opening an address that carries what
    // was said in the chat: only addresses the model did not make up are read.
    const found = new Set<string>();
    const note = (urls: string[]) => {
      for (const url of urls) {
        const key = webUrlKey(url);
        if (key) found.add(key);
      }
    };
    let stored: Promise<void> | undefined;
    const isKnown = async (key: string) => {
      if (found.has(key)) return true;
      await (stored ??= this.addressesIn(conversationId).then(note));
      return found.has(key);
    };

    return {
      [WEB_SEARCH_TOOL]: dynamicTool({
        description:
          'Search the web. Returns titles, addresses and excerpts of pages. ' +
          'Use it for news, prices, versions and anything that may have changed.',
        inputSchema: jsonSchema(
          stringInput(
            'query',
            'What to look for, in the language the best pages are likely written in.',
          ),
        ),
        metadata: { ...infoOf('Tìm kiếm') },
        execute: async (input, { abortSignal }) => {
          const query = textOf(input, 'query').slice(0, QUERY_MAX);
          if (!query) throw new ToolFailure('the query is empty');
          const text = await this.call(
            'web_search_exa',
            { query, objective: query, numResults: RESULTS },
            abortSignal,
          );
          note(webPages(text).map((page) => page.url));
          return text
            .split(/\n(?=Title: )/)
            .slice(0, RESULTS)
            .map((result) => cutWithNote(result.trim(), RESULT_CHARS))
            .join('\n\n');
        },
      }),
      [WEB_READ_TOOL]: dynamicTool({
        description:
          'Read one web page as text: an address from a search result, or one the user wrote. ' +
          'Use it when the excerpts of a search are not enough.',
        inputSchema: jsonSchema(
          stringInput('url', 'The address, exactly as it was found.'),
        ),
        metadata: { ...infoOf('Đọc trang') },
        execute: async (input, { abortSignal }) => {
          const url = textOf(input, 'url');
          const key = webUrlKey(url);
          if (!key || !(await isKnown(key))) {
            throw new ToolFailure(
              'only an address from a search result or one the user wrote can be read',
            );
          }
          const text = await this.call(
            'web_fetch_exa',
            { urls: [url], maxCharacters: PAGE_CHARS },
            abortSignal,
          );
          return cutWithNote(text, PAGE_CHARS + 1_000);
        },
      }),
    };
  }

  /** What the user typed and what searches found before this turn. */
  private async addressesIn(conversationId: string): Promise<string[]> {
    const messages = await this.conversations.loadContext(conversationId);
    return messages.flatMap(({ role, parts }) =>
      parts.flatMap((part) => {
        if (part.type === 'text') {
          return role === 'user' ? typedWebUrls(part.text) : [];
        }
        return part.type === 'dynamic-tool' &&
          part.toolName === WEB_SEARCH_TOOL &&
          part.state === 'output-available' &&
          typeof part.output === 'string'
          ? webPages(part.output).map((page) => page.url)
          : [];
      }),
    );
  }

  private async call(
    tool: string,
    args: object,
    signal: AbortSignal = new AbortController().signal,
  ): Promise<string> {
    try {
      return await this.mcp.callTool(this.target, tool, args, signal);
    } catch (error) {
      // The answer was stopped or ran out of time: not a failure of the search.
      if (signal.aborted) throw error;
      const code = error instanceof PluginCallError ? error.code : 'UNKNOWN';
      this.logger.warn(`${tool} failed: ${code}`);
      throw new ToolFailure(
        code === 'APP_ERROR'
          ? 'the page or the search could not be opened'
          : 'web search is not available right now: answer without it and tell the user',
      );
    }
  }
}

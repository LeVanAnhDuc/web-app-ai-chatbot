import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { dynamicTool, jsonSchema } from 'ai';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from '../../../test/utils/answer-run.js';

const chunk = (delta: object, finish: string | null = null) =>
  `data: ${JSON.stringify({
    id: 'x',
    model: 'm',
    object: 'chat.completion.chunk',
    created: 1,
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
const call = (args: string) => ({
  role: 'assistant',
  tool_calls: [
    {
      index: 0,
      id: 'a',
      type: 'function',
      function: { name: 'look', arguments: args },
    },
  ],
});

/**
 * The provider's own code runs here, not a mock: it left a rejected promise behind when its
 * stream was cut off, which ended the whole server. See `patches/`.
 */
describe('an OpenRouter model that opens its stream and then goes silent', () => {
  let server: http.Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  it.each([
    ['nothing at all', ''],
    ['half a tool call', chunk(call('{"a":'))],
    ['some reasoning', chunk({ role: 'assistant', reasoning: 'hm' })],
  ])('times out cleanly after %s', async (_, sent) => {
    const unhandled: unknown[] = [];
    const note = (err: unknown) => unhandled.push(err);
    process.on('unhandledRejection', note);
    let requests = 0;
    server = http.createServer((req, res) => {
      req.resume();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (requests++ === 0) {
        res.end(
          `${chunk(call('{}'))}${chunk({}, 'tool_calls')}data: [DONE]\n\n`,
        );
      } else {
        res.write(`: OPENROUTER PROCESSING\n\n${sent}`);
      }
    });
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    const model = createOpenRouter({
      apiKey: 'x',
      baseURL: `http://127.0.0.1:${port}`,
    }).chat('m');

    const end = await run(model, undefined, {
      timeouts: { firstTextMs: 300, totalWithToolsMs: 900 },
      tools: {
        look: dynamicTool({
          inputSchema: jsonSchema({ type: 'object' }),
          metadata: { access: 'read' },
          execute: () => Promise.resolve('x'),
        }),
      },
    });
    await new Promise((done) => setTimeout(done, 50));
    process.off('unhandledRejection', note);

    expect(requests).toBe(2);
    expect(end).toMatchObject({
      status: 'error',
      errorCode: 'PROVIDER_TIMEOUT',
    });
    expect(unhandled).toEqual([]);
  });
});

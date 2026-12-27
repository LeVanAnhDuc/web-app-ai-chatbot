import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { AttachmentInfo, ChatRequestBody, ModelInfo } from '@ai-chatbot/shared';
import { Toaster } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const model = (id: string, images?: true): ModelInfo => ({
  id,
  provider: 'gemini',
  label: `Model ${id}`,
  descriptionKey: 'models.gemini-flash-lite.description',
  ...(images ? { images } : {}),
});
const SEES = model('sees', true);
const BLIND = model('blind');
let chosen: ModelInfo = SEES;
vi.mock('@/hooks/useModels', () => ({
  useModels: () => ({
    models: [SEES, BLIND],
    voice: { listen: false, speak: false },
    status: 'ready',
    retry: vi.fn(),
  }),
  useSelectedModel: () => [chosen, vi.fn()],
}));
const shrinkImage = vi.hoisted(() => vi.fn());
vi.mock('../../libs/shrinkImage', async (original) => ({
  ...(await original<typeof import('../../libs/shrinkImage')>()),
  shrinkImage,
}));

import { ChatView } from './index';
import { withUsage } from '@/test/chat';

const t = messages.chat;
const errors = messages.errors;
const bodies: ChatRequestBody[] = [];
const uploads: { name: string; type: string | null; body: unknown }[] = [];
const removed: string[] = [];
let answerUpload: (name: string) => Promise<Response>;
let refuseChat: object | null;

const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const infoOf = (name: string): AttachmentInfo => ({
  id: `id-${name}`,
  name,
  kind: name.endsWith('.png') ? 'image' : 'file',
  size: 2048,
});

beforeEach(() => {
  chosen = SEES;
  bodies.length = uploads.length = removed.length = 0;
  refuseChat = null;
  answerUpload = async (name) => json(infoOf(name), 201);
  shrinkImage.mockResolvedValue(new Blob(['small'], { type: 'image/png' }));
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal(
    'fetch',
    withUsage(
      vi.fn(async (url: string, init: RequestInit = {}) => {
        if (url.endsWith('/attachments')) {
          const headers = new Headers(init.headers);
          const name = decodeURIComponent(headers.get('X-File-Name')!);
          uploads.push({ name, type: headers.get('Content-Type'), body: init.body });
          return answerUpload(name);
        }
        if (init.method === 'DELETE') {
          removed.push(url.split('/').at(-1)!);
          return new Response(null, { status: 204 });
        }
        if (url.endsWith('/content')) return new Response('picture');
        if (!url.endsWith('/chat')) return new Response('{"plugins":[]}');
        bodies.push(JSON.parse(String(init.body)));
        if (refuseChat) return json(refuseChat, 400);
        const chunks = [
          { type: 'start', messageId: crypto.randomUUID() },
          { type: 'text-start', id: 't' },
          { type: 'text-delta', id: 't', delta: 'đáp' },
          { type: 'text-end', id: 't' },
          { type: 'finish' },
        ];
        return new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(''), {
          headers: { 'content-type': 'text/event-stream' },
        });
      }),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

function setup(props: Partial<React.ComponentProps<typeof ChatView>> = {}) {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <ChatView
          id={crypto.randomUUID()}
          initialMessages={[]}
          initialOlderCursor={null}
          initialTitle={null}
          isNew
          {...props}
        />
        <Toaster />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return userEvent.setup({ delay: null, applyAccept: false });
}
const png = (name = 'a.png') => new File(['x'], name, { type: 'image/png' });
const txt = (name = 'b.txt') => new File(['x'], name, { type: 'text/plain' });
const box = () => screen.getByRole('textbox', { name: t.composerLabel });
const pickFiles = (user: ReturnType<typeof userEvent.setup>, ...files: File[]) =>
  user.upload(document.querySelector<HTMLInputElement>('input[type=file]')!, files);
const removeName = (name: string) => t.files.remove.replace('{name}', name);
const uploaded = () => waitFor(() => expect(screen.queryByText(t.files.uploading)).toBeNull());

describe('ChatView: files (FR-36)', () => {
  it('uploads what is picked and sends its ids with the question', async () => {
    const user = setup();
    await pickFiles(user, png(), txt());
    await uploaded();
    expect(uploads.map(({ name, type }) => [name, type]).sort()).toEqual([
      ['a.png', 'application/octet-stream'],
      ['b.txt', 'application/octet-stream'],
    ]);
    expect((uploads.find((u) => u.name === 'a.png')!.body as Blob).size).toBe(5); // the small one
    await user.type(box(), 'xem{Enter}');
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]!.attachments).toEqual(['id-a.png', 'id-b.txt']);
    // On the message now, not in the box.
    expect(screen.queryByRole('button', { name: removeName('a.png') })).toBeNull();
    await user.click(
      screen.getByRole('button', { name: messages.files.open.replace('{name}', 'a.png') }),
    );
    expect(await screen.findByRole('dialog', { name: 'a.png' })).toBeVisible();
  });

  it('takes pasted and dropped files', async () => {
    setup();
    fireEvent.paste(box(), {
      clipboardData: { files: [png('dan.png')], getData: () => '' },
    });
    fireEvent.drop(box(), {
      dataTransfer: { files: [txt('tha.txt')], types: ['Files'] },
    });
    await uploaded();
    expect(uploads.map((u) => u.name).sort()).toEqual(['dan.png', 'tha.txt']);
  });

  it('leaves a paste that has text to the box', () => {
    setup();
    fireEvent.paste(box(), { clipboardData: { files: [png()], getData: () => 'chữ' } });
    expect(uploads).toHaveLength(0);
  });

  it('does not send while a file is on its way', async () => {
    let finish!: () => void;
    answerUpload = (name) =>
      new Promise((resolve) => (finish = () => resolve(json(infoOf(name), 201))));
    const user = setup();
    await pickFiles(user, txt());
    await user.type(box(), 'xem{Enter}');
    expect(bodies).toHaveLength(0);
    expect(screen.getByRole('button', { name: t.send })).toBeDisabled();
    finish();
    await uploaded();
    await user.type(box(), '{Enter}');
    await waitFor(() => expect(bodies).toHaveLength(1));
  });

  it('says why a file was refused and drops it', async () => {
    answerUpload = async () =>
      json({ code: 'VALIDATION_FAILED', fields: { file: 'PDF_NO_TEXT' } }, 400);
    const user = setup();
    await pickFiles(user, new File(['x'], 'scan.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText(errors.PDF_NO_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: removeName('scan.pdf') })).toBeNull();
  });

  it('takes no more than four, and none over 10 MB', async () => {
    const user = setup();
    const big = txt('big.txt');
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    await pickFiles(user, big);
    expect(await screen.findByText(errors.FILE_TOO_LARGE)).toBeInTheDocument();
    await pickFiles(user, ...['1', '2', '3', '4', '5'].map((n) => txt(`${n}.txt`)));
    await uploaded();
    expect(uploads.map((u) => u.name)).toEqual(['1.txt', '2.txt', '3.txt', '4.txt']);
  });

  it('deletes an upload that is taken off again', async () => {
    const user = setup();
    await pickFiles(user, txt());
    await uploaded();
    await user.click(screen.getByRole('button', { name: removeName('b.txt') }));
    expect(removed).toEqual(['id-b.txt']);
    await user.type(box(), 'xem{Enter}');
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).not.toHaveProperty('attachments');
  });

  it('does not send an image to a model that cannot see it', async () => {
    chosen = BLIND;
    const user = setup();
    await pickFiles(user, png());
    await uploaded();
    expect(screen.getByText(t.files.blindNote.replace('{model}', BLIND.label))).toBeInTheDocument();
    await user.type(box(), 'xem{Enter}');
    expect(bodies).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: BLIND.label }));
    const items = await screen.findAllByRole('menuitemradio');
    expect(within(items[0]!).queryByText(t.files.blind)).toBeNull();
    expect(within(items[1]!).getByText(t.files.blind)).toBeInTheDocument();
  });

  it('gives the question back when a file is gone', async () => {
    refuseChat = { code: 'VALIDATION_FAILED', fields: { attachments: 'FILE_GONE' } };
    const user = setup();
    await pickFiles(user, txt());
    await uploaded();
    await user.type(box(), 'xem{Enter}');
    expect(await screen.findByText(errors.FILE_GONE)).toBeInTheDocument();
    expect(box()).toHaveValue('xem');
    expect(screen.queryByRole('button', { name: removeName('b.txt') })).toBeNull();
  });

  it('gives the files back with the question when the model cannot see', async () => {
    refuseChat = { code: 'VALIDATION_FAILED', fields: { modelId: 'MODEL_NO_IMAGES' } };
    const user = setup();
    await pickFiles(user, png());
    await uploaded();
    await user.type(box(), 'xem{Enter}');
    expect(await screen.findByText(errors.MODEL_NO_IMAGES)).toBeInTheDocument();
    expect(box()).toHaveValue('xem');
    expect(screen.getByRole('button', { name: removeName('a.png') })).toBeInTheDocument();
  });

  it('refuses an image that cannot be drawn, whatever its type says', async () => {
    shrinkImage.mockResolvedValue(null);
    const user = setup();
    const unnamed = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'hong', { type: '' });
    await pickFiles(user, unnamed, png('cut.png'));
    expect(await screen.findAllByText(errors.FILE_UNSUPPORTED)).toHaveLength(2);
    expect(uploads).toHaveLength(0);
  });

  it('keeps a stored question when only the model is wrong for a new answer', async () => {
    chosen = BLIND;
    refuseChat = { code: 'VALIDATION_FAILED', fields: { modelId: 'MODEL_NO_IMAGES' } };
    const user = setup({
      isNew: false,
      initialTitle: 'Cũ',
      initialMessages: [
        {
          id: 'u1',
          role: 'user',
          parts: [{ type: 'text', text: 'cũ' }],
          metadata: { attachments: [infoOf('a.png')] },
        },
      ],
    });
    await user.click(await screen.findByRole('button', { name: t.retry }));
    expect(await screen.findByRole('alert')).toHaveTextContent(errors.MODEL_NO_IMAGES);
    expect(screen.getByText('cũ')).toBeInTheDocument();
    expect(box()).toHaveValue('');
    await user.click(screen.getByRole('button', { name: t.switchModel }));
    expect(await screen.findByText(t.files.blind)).toBeInTheDocument();
  });

  it('an edit keeps the files that are not taken off', async () => {
    const user = setup({
      isNew: false,
      initialTitle: 'Cũ',
      initialMessages: [
        {
          id: 'u1',
          role: 'user',
          parts: [{ type: 'text', text: 'cũ' }],
          metadata: { attachments: [infoOf('a.png'), infoOf('b.txt')] },
        },
        {
          id: 'a1',
          role: 'assistant',
          parts: [{ type: 'text', text: 'rồi' }],
          metadata: { modelId: 'sees', status: 'complete' },
        },
      ],
    });
    await user.click(screen.getByRole('button', { name: t.edit }));
    await user.click(screen.getByRole('button', { name: removeName('b.txt') }));
    await user.click(screen.getByRole('button', { name: t.sendAgain }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ replaceFrom: 'u1', attachments: ['id-a.png'] });
    // Not deleted here: the server does that when it takes the edit.
    expect(removed).toEqual([]);
  });
});

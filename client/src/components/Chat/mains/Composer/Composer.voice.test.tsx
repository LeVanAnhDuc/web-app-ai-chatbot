import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const transcribe = vi.hoisted(() => vi.fn());
vi.mock('@/requests/voice', () => ({ transcribe, getSpeech: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { ApiError } from '@/libs/api';
import { Composer } from './index';

const t = messages.chat.voice;
let loudness: number;
let microphone: () => Promise<MediaStream>;
const stopTrack = vi.fn();

class FakeRecorder {
  static isTypeSupported = () => true;
  state = 'inactive';
  ondataavailable?: (e: { data: Blob }) => void;
  onstop?: () => void;
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['sound']) });
    this.onstop?.();
  }
}

class FakeContext {
  state = 'running';
  createAnalyser = () => ({
    fftSize: 8,
    getFloatTimeDomainData: (samples: Float32Array) => samples.fill(loudness),
  });
  createMediaStreamSource = () => ({ connect: vi.fn() });
  close = () => Promise.resolve();
}

beforeEach(() => {
  vi.clearAllMocks();
  loudness = 0.2;
  microphone = () =>
    Promise.resolve({ getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream);
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('navigator', {
    ...navigator,
    userAgent: navigator.userAgent,
    mediaDevices: { getUserMedia: () => microphone() },
  });
});
afterEach(() => vi.unstubAllGlobals());

function setup(canListen = true, streaming = false) {
  const user = userEvent.setup({ delay: null });
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <Composer
          onSend={vi.fn()}
          onStop={vi.fn()}
          streaming={streaming}
          disabled={false}
          canListen={canListen}
          belowSlot={null}
          web={{ on: false, blocked: null, onChange: vi.fn() }}
          files={{ files: [], blocked: false, add: vi.fn(), remove: vi.fn() }}
          menuItems={[]}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return user;
}
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { hidden: true });
/** Long enough for the volume to be measured. */
const speak = () => act(() => new Promise((done) => setTimeout(done, 350)));

describe('speaking to the composer', () => {
  it('puts the words where the caret was, to be read before they are sent', async () => {
    transcribe.mockResolvedValue('cà phê sữa');
    const user = setup();
    await user.type(box(), 'mua nhé');
    box().setSelectionRange(3, 3);
    await user.click(screen.getByRole('button', { name: t.start }));
    expect(await screen.findByRole('button', { name: t.done })).toHaveFocus();
    await speak();
    await user.click(screen.getByRole('button', { name: t.done }));
    await waitFor(() => expect(box()).toHaveValue('mua cà phê sữa nhé'));
    expect(box()).toHaveFocus();
    expect(box().selectionStart).toBe('mua cà phê sữa'.length);
    expect(transcribe).toHaveBeenCalledWith(expect.any(Blob), 'vi', expect.any(AbortSignal));
    expect(stopTrack).toHaveBeenCalled();
  });

  it('sends nothing to the server when nobody spoke', async () => {
    loudness = 0.001;
    const user = setup();
    await user.click(screen.getByRole('button', { name: t.start }));
    await screen.findByRole('button', { name: t.done });
    await speak();
    await user.click(screen.getByRole('button', { name: t.done }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(t.silent));
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('drops the recording on Escape and lets go of the microphone', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: t.start }));
    await screen.findByRole('button', { name: t.done });
    await user.keyboard('{Escape}');
    expect(await screen.findByRole('button', { name: t.start })).toBeInTheDocument();
    await waitFor(() => expect(stopTrack).toHaveBeenCalled());
    expect(transcribe).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('can be given up on while the words are written down', async () => {
    transcribe.mockReturnValue(new Promise(() => undefined));
    const user = setup();
    await user.click(screen.getByRole('button', { name: t.start }));
    await screen.findByRole('button', { name: t.done });
    await speak();
    await user.click(screen.getByRole('button', { name: t.done }));
    expect(await screen.findByText(t.writing)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t.cancel })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(await screen.findByRole('button', { name: t.start })).toBeInTheDocument();
  });

  it('lets go of the microphone when it cannot measure', async () => {
    vi.stubGlobal('AudioContext', function broken() {
      throw new Error('too many');
    });
    const user = setup();
    await user.click(screen.getByRole('button', { name: t.start }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(t.failed));
    expect(stopTrack).toHaveBeenCalled();
  });

  it('keeps the button that stops an answer', async () => {
    const user = setup(true, true);
    await user.click(screen.getByRole('button', { name: t.start }));
    await screen.findByRole('button', { name: t.done });
    expect(screen.getByRole('button', { name: messages.chat.stop })).toBeInTheDocument();
  });

  it.each([
    [new DOMException('', 'NotAllowedError'), t.denied],
    [new DOMException('', 'NotFoundError'), t.noMic],
  ])('says why it cannot listen: %s', async (error, text) => {
    microphone = () => Promise.reject(error);
    const user = setup();
    await user.click(screen.getByRole('button', { name: t.start }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(text));
    expect(screen.getByRole('button', { name: t.start })).toBeInTheDocument();
  });

  it('says that the free allowance is used up', async () => {
    transcribe.mockRejectedValue(new ApiError(503, { code: 'PROVIDER_RATE_LIMITED' }));
    const user = setup();
    await user.click(screen.getByRole('button', { name: t.start }));
    await screen.findByRole('button', { name: t.done });
    await speak();
    await user.click(screen.getByRole('button', { name: t.done }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(t.busy));
  });

  it('has no microphone without a server that can listen', () => {
    setup(false);
    expect(screen.queryByRole('button', { name: t.start })).toBeNull();
  });
});

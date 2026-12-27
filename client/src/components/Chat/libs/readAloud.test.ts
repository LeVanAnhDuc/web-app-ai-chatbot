import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getSpeech = vi.hoisted(() => vi.fn());
vi.mock('@/requests/voice', () => ({ getSpeech }));

import { ApiError } from '@/libs/api';
import { getReading, holdReading, isReadingHeld, readAloud, stopReading } from './readAloud';

class FakeUtterance {
  voice?: { lang: string };
  onstart?: () => void;
  onend?: () => void;
  onerror?: () => void;
  constructor(readonly text: string) {}
}

let voices: { lang: string; localService: boolean }[];
let queue: FakeUtterance[];
let players: FakePlayer[];
const synth = {
  getVoices: () => voices,
  addEventListener: vi.fn(),
  speak: (u: FakeUtterance) => queue.push(u),
  // As Chrome does it: what was stopped says so only later.
  cancel: vi.fn(() => {
    const stopped = queue;
    queue = [];
    setTimeout(() => stopped.forEach((u) => u.onerror?.()), 0);
  }),
};

class FakePlayer {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  pause = vi.fn();
  constructor(public src: string) {
    players.push(this);
  }
  play = () => Promise.resolve();
}

const settle = () => new Promise((done) => setTimeout(done, 0));
const problem = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  voices = [
    { lang: 'vi-VN', localService: true },
    { lang: 'en-US', localService: true },
  ];
  queue = [];
  players = [];
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  vi.stubGlobal('Audio', FakePlayer);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  stopReading();
  vi.unstubAllGlobals();
});

describe('readAloud', () => {
  it('uses the voice of the device for the language of the answer', async () => {
    void readAloud('a', 'Xin chào các bạn. Hôm nay trời đẹp.', problem);
    await settle();
    expect(queue.map((u) => u.text)).toEqual(['Xin chào các bạn.', 'Hôm nay trời đẹp.']);
    expect(queue[0].voice?.lang).toBe('vi-VN');
    expect(getReading()).toEqual({ id: 'a', preparing: true });
    queue[0].onstart?.();
    expect(getReading()).toEqual({ id: 'a', preparing: false });
    queue[1].onend?.();
    await settle();
    expect(getReading()).toBeNull();
    expect(getSpeech).not.toHaveBeenCalled();
  });

  it('asks the server when the device has no such voice, piece after piece', async () => {
    voices = [{ lang: 'en-US', localService: true }];
    getSpeech.mockResolvedValue(new Blob(['wav']));
    void readAloud('a', 'Câu này khá dài và có dấu tiếng Việt. '.repeat(20), problem);
    await settle();
    // The second one loads while the first one plays.
    expect(getSpeech).toHaveBeenCalledTimes(2);
    expect(getSpeech.mock.calls.every(([text, lang]) => text.length <= 500 && lang === 'vi')).toBe(
      true,
    );
    expect(getReading()).toEqual({ id: 'a', preparing: false });
    players[0].onended?.();
    await settle();
    players[0].onended?.();
    await settle();
    expect(getReading()).toBeNull();
  });

  it('reads one answer at a time', async () => {
    void readAloud('a', 'Một câu tiếng Việt.', problem);
    await settle();
    void readAloud('b', 'Another answer.', problem);
    await settle();
    await settle();
    expect(getReading()?.id).toBe('b');
    expect(queue.map((u) => u.text)).toEqual(['Another answer.']);
    stopReading();
    await settle();
    expect(getReading()).toBeNull();
    expect(problem).not.toHaveBeenCalled();
  });

  it.each([
    [404, null, 'noVoice'],
    [503, { code: 'PROVIDER_RATE_LIMITED' } as const, 'readBusy'],
    [502, { code: 'PROVIDER_UNAVAILABLE' } as const, 'readFailed'],
  ])('says why there is no sound: %s', async (status, body, said) => {
    voices = [];
    synth.addEventListener.mockImplementation((_: string, fire: () => void) => fire());
    getSpeech.mockRejectedValue(new ApiError(status, body));
    await readAloud('a', 'Một câu tiếng Việt.', problem);
    expect(problem).toHaveBeenCalledWith(said);
    expect(getReading()).toBeNull();
  });

  it('says so when there is only code', async () => {
    await readAloud('a', '```\nx = 1\n```', problem);
    expect(problem).toHaveBeenCalledWith('nothing');
    expect(getReading()).toBeNull();
  });

  it('stops for a recording', async () => {
    void readAloud('a', 'Một câu tiếng Việt.', problem);
    await settle();
    holdReading(true);
    expect(getReading()).toBeNull();
    expect(isReadingHeld()).toBe(true);
    holdReading(false);
    expect(isReadingHeld()).toBe(false);
  });
});

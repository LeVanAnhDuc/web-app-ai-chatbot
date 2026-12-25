'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { InstalledPlugin } from '@ai-chatbot/shared';
import { installedKey } from '@/constants/queryKeys';
import { ApiError } from '@/libs/api';
import { apiErrorKey } from '@/libs/errorMessage';
import { isSigningOut } from '@/libs/signingOut';
import { putConversationPlugin } from '@/requests/conversations';
import { useInstalledPlugins } from './usePlugins';

type Off = ReadonlySet<string>;

/** The changes of one app on their way to the server. */
interface Saving {
  /** Whether the app is off, as the user chose last. */
  wanted: boolean;
  /** The same as the server has it, as far as known. */
  stored: boolean;
  /** Never rejects; false when the change failed and was taken back. */
  settled: Promise<boolean>;
}

const isGone = (err: unknown) => err instanceof ApiError && err.status === 404;

/**
 * The switches of one conversation. Until it exists they travel with the request that creates
 * it; after that each change is saved at once.
 */
class ConversationSwitches {
  private readonly saving = new Map<string, Saving>();
  /** What the requests so far would have created the conversation with. */
  private asked: Off[] = [];
  /** Counts changes and saves; `touched` holds the last one of each app. */
  private clock = 0;
  private readonly touched = new Map<string, number>();

  constructor(
    private readonly conversationId: string,
    private isNew: boolean,
    private off: Off,
    private readonly show: (off: Off) => void,
    private readonly onFailed: (err: unknown) => void,
  ) {}

  set(id: string, off: boolean): void {
    this.change(id, off);
    if (!this.isNew) this.save(id, off);
  }

  /** For the request that is being made now. */
  offForNewChat(): string[] {
    this.asked.push(this.off);
    return [...this.off];
  }

  /** The conversation exists: what was switched since it was asked for is still to be saved. */
  created(): void {
    if (!this.isNew) return;
    this.isNew = false;
    this.saveChanged();
    this.asked = [];
  }

  /** Call it before a read of the stored switches, for `sync`. */
  mark(): number {
    return this.clock;
  }

  /**
   * What the server had in a read that began at `mark`. The read may have missed a change that
   * was made, or saved, since then, and one still on its way: those stay as they are here.
   */
  sync(stored: string[], mark: number): void {
    // `created` compares with what the user chose, so that must not be replaced before.
    if (this.isNew) return;
    const next = new Set(stored);
    const newer = [...this.touched].filter(([, at]) => at > mark).map(([id]) => id);
    for (const id of [...newer, ...this.saving.keys()]) {
      if (this.off.has(id)) next.add(id);
      else next.delete(id);
    }
    this.off = next;
    this.show(next);
  }

  /** Waits for every change; false when one of them could not be saved. */
  async settled(): Promise<boolean> {
    // An earlier attempt may have created the conversation without anyone knowing. The server
    // then reads no switches from the next request.
    if (this.isNew) this.saveChanged();
    let saved = true;
    while (this.saving.size > 0) {
      const all = await Promise.all([...this.saving.values()].map((s) => s.settled));
      saved = all.every(Boolean) && saved;
    }
    return saved;
  }

  private touch(id: string): void {
    this.touched.set(id, ++this.clock);
  }

  private change(id: string, off: boolean): void {
    this.touch(id);
    const next = new Set(this.off);
    if (off) next.add(id);
    else next.delete(id);
    this.off = next;
    this.show(next);
  }

  private saveChanged(): void {
    const ids = new Set([...this.off, ...this.asked.flatMap((off) => [...off])]);
    for (const id of ids) {
      const off = this.off.has(id);
      if (this.asked.some((asked) => asked.has(id) !== off)) this.save(id, off);
    }
  }

  /** Changes of one app go one after the other, so the last one is what the server keeps. */
  private save(id: string, off: boolean): void {
    const change = this.saving.get(id) ?? {
      wanted: off,
      stored: !off,
      settled: Promise.resolve(true),
    };
    this.saving.set(id, change);
    change.wanted = off;
    const settled = change.settled.then(async () => {
      let error: unknown = null;
      try {
        await putConversationPlugin(this.conversationId, id, !off);
        change.stored = off;
        this.touch(id);
      } catch (err) {
        error = err;
      }
      if (change.settled !== settled) return true; // a later change decides
      this.saving.delete(id);
      // Not created after all, or not reachable: the next request carries the switch.
      if (change.stored === off || this.isNew) return true;
      this.change(id, change.stored);
      this.onFailed(error);
      // Without the app, or the conversation, there is nothing a message has to wait for.
      return isGone(error);
    });
    change.settled = settled;
  }
}

/**
 * Which apps the AI may use in one conversation. `isNew` turns false once the server has the
 * conversation; the list is loaded while the menu that shows it is open.
 */
export function useConversationPlugins({
  conversationId,
  isNew,
  initialOff,
  menuOpen,
}: {
  conversationId: string;
  isNew: boolean;
  initialOff: string[];
  menuOpen: boolean;
}) {
  const t = useTranslations();
  const qc = useQueryClient();
  const { data, isError, refetch } = useInstalledPlugins(menuOpen);
  const [off, setOff] = useState<Off>(() => new Set(initialOff));
  const [switches] = useState(
    () =>
      new ConversationSwitches(conversationId, isNew, off, setOff, (err) => {
        if (isSigningOut(qc)) return;
        toast.error(t(apiErrorKey(err)));
        if (isGone(err)) void qc.invalidateQueries({ queryKey: installedKey });
      }),
  );
  useEffect(() => {
    if (!isNew) switches.created();
  }, [isNew, switches]);

  const { plugins, lost } = useMemo(() => {
    const usable = data?.filter((p: InstalledPlugin) => p.enabled && p.supported);
    return {
      plugins: usable?.filter((p) => p.status === 'ready'),
      lost: usable?.filter((p) => p.status === 'needs_auth') ?? [],
    };
  }, [data]);

  return {
    /** The apps that can be switched here; undefined until loaded. */
    plugins,
    /** The apps that would be there if they had not lost their connection. */
    lost,
    anyInstalled: data !== undefined && data.length > 0,
    failed: isError && data === undefined,
    retry: () => void refetch(),
    off,
    setOff: (id: string, isOff: boolean) => switches.set(id, isOff),
    /** For the request that creates the conversation; call it when that request is made. */
    offForNewChat: () => switches.offForNewChat(),
    settled: () => switches.settled(),
    mark: () => switches.mark(),
    sync: (stored: string[], mark: number) => switches.sync(stored, mark),
  };
}

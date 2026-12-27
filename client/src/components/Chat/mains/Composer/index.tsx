'use client';

import { ArrowUpIcon, MicIcon, PaperclipIcon, SlashIcon, SquareIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { toast } from 'sonner';
import { ATTACHMENTS_MAX, MESSAGE_MAX } from '@ai-chatbot/shared';
import { SkillDialog } from '@/components/SkillDialog';
import { Button } from '@/components/ui/button';
import { useFormats } from '@/hooks/useFormats';
import {
  isAppSkill,
  matchSkills,
  slashQuery,
  useCallableSkills,
  type SkillRef,
} from '@/hooks/useSkills';
import { cn } from '@/libs/utils';
import { canRecord, useRecorder } from '../../hooks/useRecorder';
import { RecorderBar } from '../../components/Recorder';
import { ComposerMenu, type ComposerMenuItem } from '../../components/ComposerMenu';
import { FileChip } from '@/components/FileChip';
import type { DraftFile } from '../../hooks/useDraftFiles';
import { WebToggle, type WebToggleProps } from '../../components/WebToggle';
import { SkillChipButton } from '../../components/SkillChip';
import { optionId, optionKey, SkillMenu, type SkillMenuOption } from '../../components/SkillMenu';

// 8 lines of the 26px message line height plus the 9px paddings (MASTER "Composer"), then
// the box scrolls.
const MAX_HEIGHT_PX = 8 * 26 + 2 * 9;

const subscribeNothing = () => () => undefined;

export interface ComposerHandle {
  focus(): void;
  /**
   * Returns unsent text to the box, in front of anything typed meanwhile, and focuses it.
   * Its skill comes along unless another one was picked meanwhile.
   */
  putBack(text: string, skill?: SkillRef | null): void;
  /** The skill of a text put back earlier, if that text is still in the box. */
  addSkill(text: string, skill: SkillRef): void;
}

export interface ComposerProps {
  ref?: Ref<ComposerHandle>;
  onSend(text: string, skill: SkillRef | null): void;
  onStop(): void;
  streaming: boolean;
  /** No usable model: sending is off (stopping a running reply is not). */
  disabled: boolean;
  /** The next answer cannot use apps (two models, or a chat-only one): no skill of an app either. */
  noApps?: boolean;
  /** Why nothing can be typed for now, shown in the box. A draft is kept and comes back. */
  locked?: string | null;
  /** What sending would do besides, said above the box. */
  note?: string | null;
  /** Under the box, right-aligned: the model picker. */
  belowSlot: ReactNode;
  web: WebToggleProps;
  /** The server can turn speech into text (FR-52). */
  canListen?: boolean;
  /** The files that go with the text. */
  files: {
    files: DraftFile[];
    /** They cannot be sent as they are: still on their way, or `note` says why. */
    blocked: boolean;
    add(files: File[]): void;
    remove(key: string): void;
  };
  /** Entries of the "+" menu above "Dùng skill", which the composer adds itself. */
  menuItems: ComposerMenuItem[];
  onMenuOpenChange?(open: boolean): void;
  placeholder?: string;
  /** The box is near the top of the page: the "+" menu and the skill list open under it. */
  menuBelow?: boolean;
}

export function Composer({
  ref,
  onSend,
  onStop,
  streaming,
  disabled,
  noApps = false,
  locked = null,
  note = null,
  belowSlot,
  web,
  canListen = false,
  files,
  menuItems,
  onMenuOpenChange,
  placeholder,
  menuBelow = false,
}: ComposerProps) {
  const t = useTranslations('chat');
  const { formatCount } = useFormats();
  const tSkills = useTranslations('skills');
  const [draft, setDraft] = useState('');
  const [skill, setSkill] = useState<SkillRef | null>(null);
  // From addSkill, settled below against the draft of the same render.
  const [offered, setOffered] = useState<{ text: string; skill: SkillRef } | null>(null);
  const [focused, setFocused] = useState(false);
  // The command being typed at the start of the box ("/di"), whatever text follows it.
  const [command, setCommand] = useState<string | null>(null);
  // "Dùng skill" over a draft: the menu is open although the text is not a command.
  const [menuForced, setMenuForced] = useState(false);
  // Closed with Escape; stays so until the command is gone.
  const [menuDismissed, setMenuDismissed] = useState(false);
  // By key: the skills of apps may join the list while it is open. Null is the first option.
  const [active, setActive] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const textarea = useRef<HTMLTextAreaElement | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => textarea.current?.focus(),
      putBack: (text, itsSkill = null) => {
        setDraft((typed) => (typed.trim() === '' ? text : `${text}\n\n${typed}`));
        setSkill((picked) => picked ?? itsSkill);
        setCommand(null);
        textarea.current?.focus();
      },
      addSkill: (text, itsSkill) => setOffered({ text, skill: itsSkill }),
    }),
    [],
  );

  if (offered !== null) {
    setOffered(null);
    if (skill === null && draft.startsWith(offered.text)) setSkill(offered.skill);
  }
  // However it got here: picked before apps were out of reach, or put back with its text.
  if (noApps && skill !== null && isAppSkill(skill)) setSkill(null);

  useLayoutEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [draft, locked]);

  const text = draft.trim();
  const tooLong = text.length > MESSAGE_MAX;
  const canSend =
    !streaming && !disabled && locked === null && text !== '' && !tooLong && !files.blocked;
  const hintId = useId();
  const noteId = useId();

  const query = menuForced ? '' : command === null ? null : slashQuery(command);
  const menuWanted = focused && locked === null && !menuDismissed && query !== null;
  const { skills, loading, failed, retry } = useCallableSkills({
    enabled: menuWanted,
    withApps: !noApps,
  });
  const found = matchSkills(skills, query ?? '');
  // Nothing matches: it is ordinary text (a path, a command of something else).
  const menuOpen = menuWanted && (query === '' || found.length > 0 || loading || failed !== null);
  const options: SkillMenuOption[] = found.map((s) => ({ kind: 'skill', skill: s }));
  // With nothing found yet, Enter must not land on an option that a skill then takes over.
  if (found.length > 0 || !loading) {
    if (failed) options.push({ kind: 'retry' });
    if (failed !== 'own') options.push({ kind: 'create' });
  }
  // Nothing matches and only the apps could not be asked: most likely ordinary text, so Enter
  // sends it. No row is active until the arrows or the pointer choose one.
  const noneActive =
    active === null && found.length === 0 && query !== '' && failed === 'apps' && !loading;
  const activeIndex = noneActive
    ? -1
    : Math.max(
        0,
        options.findIndex((o) => optionKey(o) === active),
      );
  const listId = useId();

  /**
   * What is typed from the first "/" up to the caret is a command. In front of other text only
   * if it began by typing that "/" there: a path that is edited or pasted stays a path.
   */
  function commandIn(next: string, caret: number): string | null {
    const typed = next.slice(0, caret);
    const rest = next.slice(caret);
    if (slashQuery(typed) === null) return null;
    const started = typed === '/' && rest === draft;
    const continued = command !== null && rest === draft.slice(command.length);
    return rest === '' || started || continued ? typed : null;
  }

  function changeDraft(next: string, caret = next.length) {
    const nextCommand = commandIn(next, caret);
    setDraft(next);
    setCommand(nextCommand);
    setActive(null);
    setMenuForced(false);
    if (nextCommand === null) setMenuDismissed(false);
  }

  /** The picked skill takes the place of the typed command; any other text stays. */
  function putSkill(picked: SkillRef) {
    setSkill({ id: picked.id, name: picked.name });
    setDraft(command === null ? draft : draft.slice(command.length));
    setCommand(null);
    setMenuForced(false);
    setMenuDismissed(false);
  }

  function pick(option: SkillMenuOption) {
    if (option.kind === 'skill') putSkill(option.skill);
    else if (option.kind === 'retry') retry();
    else {
      setMenuForced(false);
      // Cancelling the dialog returns to the text, not to a menu that opens again.
      setMenuDismissed(true);
      setCreating(true);
    }
  }

  function openMenu() {
    setActive(null);
    setMenuDismissed(false);
    // An empty box starts a command, so that typing filters the list. Any other text stays as
    // it is, also one that looks like a command.
    if (draft.trim() === '' || draft === '/') {
      setDraft('/');
      setCommand('/');
    } else {
      setCommand(null);
      setMenuForced(true);
    }
  }

  function submit() {
    if (!canSend) return;
    onSend(text, skill);
    changeDraft('');
    setSkill(null);
  }

  /** Keys that belong to the open menu; true when the key was used up. */
  function menuKey(e: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (!menuOpen) return false;
    const count = options.length;
    if (e.key === 'Escape') {
      setMenuForced(false);
      setMenuDismissed(true);
    } else if (e.key === 'ArrowDown' && count > 0) {
      setActive(optionKey(options[(activeIndex + 1) % count]));
    } else if (e.key === 'ArrowUp' && count > 0) {
      setActive(optionKey(options[activeIndex > 0 ? activeIndex - 1 : count - 1]));
    } else if (noneActive) {
      return false;
    } else if ((e.key === 'Enter' || (e.key === 'Tab' && count > 0)) && !e.shiftKey) {
      // Still loading: Enter does nothing rather than send a half-typed command.
      if (count > 0) pick(options[activeIndex]);
    } else {
      return false;
    }
    return true;
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // An Enter that confirms an IME candidate (Vietnamese Telex/VNI, CJK) must not send or
    // pick: Chrome sets isComposing, Safari/Android report keyCode 229 instead.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (locked !== null) return;
    if (menuKey(e)) {
      e.preventDefault();
      return;
    }
    const { selectionStart, selectionEnd } = e.currentTarget;
    if (e.key === 'Backspace' && skill && selectionStart === 0 && selectionEnd === 0) {
      e.preventDefault();
      setSkill(null);
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    submit();
  }

  // The pressed button can vanish (sent, stopped, answer finished): do not drop the focus on
  // <body>. Not on touch screens, where focusing the box would open the keyboard.
  const actionFocused = useRef(false);
  const showAction = streaming || (text !== '' && locked === null);
  useLayoutEffect(() => {
    if (showAction || !actionFocused.current) return;
    actionFocused.current = false;
    if (!window.matchMedia?.('(pointer: coarse)').matches) textarea.current?.focus();
  }, [showAction]);

  const recorder = useRecorder({
    onText: (spoken) => {
      // Where the caret was, with a space to the words around it.
      const { selectionStart: from, selectionEnd: to } = textarea.current!;
      const before = draft.slice(0, from);
      const after = draft.slice(to);
      const head = `${before}${/\S$/.test(before) ? ' ' : ''}${spoken}`;
      setDraft(`${head}${/^\S/.test(after) ? ' ' : ''}${after}`);
      setCommand(null);
      setCaret(head.length);
    },
    onProblem: (problem) => toast.error(t(`voice.${problem}`)),
  });
  const recording = recorder.state !== 'idle';
  // However it ended, the box is back on the screen and takes the focus, after the new words.
  const [caret, setCaret] = useState<number | null>(null);
  const wasRecording = useRef(false);
  useLayoutEffect(() => {
    if (!recording && wasRecording.current) {
      textarea.current?.focus();
      if (caret !== null) textarea.current?.setSelectionRange(caret, caret);
    }
    wasRecording.current = recording;
  }, [caret, recording]);
  // Between the buttons of a phone there is room for a word or two.
  const stacked = !recording && locked === null && (draft.length > 12 || draft.includes('\n'));
  // The server's page cannot know what the browser can.
  const canSpeak = useSyncExternalStore(subscribeNothing, canRecord, () => false);
  const showMic = canListen && canSpeak && locked === null && !recording;

  const picker = useRef<HTMLInputElement | null>(null);
  function onPaste(e: ClipboardEvent) {
    const pasted = [...e.clipboardData.files];
    // Office copies a picture of the text along with it: the text is what is wanted.
    if (locked !== null || pasted.length === 0 || e.clipboardData.getData('text/plain')) return;
    e.preventDefault();
    files.add(pasted);
  }

  const described = [note && noteId, tooLong && hintId].filter(Boolean).join(' ');

  return (
    <div>
      {note && (
        <p id={noteId} className="text-muted-foreground mx-auto mb-1.5 max-w-[760px] px-3 text-xs">
          {note}
        </p>
      )}
      <div className="bg-surface border-input shadow-float relative focus-within:outline-ring mx-auto flex min-h-[58px] max-w-[760px] flex-wrap items-end gap-1 rounded-xl border p-1.5 focus-within:outline-2 focus-within:outline-offset-2">
        {menuOpen && (
          <SkillMenu
            id={listId}
            options={options}
            active={activeIndex}
            loading={loading}
            failed={failed}
            below={menuBelow}
            onActive={(option) => setActive(optionKey(option))}
            onPick={pick}
          />
        )}
        {files.files.length > 0 && (
          <ul
            aria-label={t('files.list')}
            className="order-first grid basis-full grid-cols-2 gap-1.5 pb-1 sm:flex sm:flex-wrap"
          >
            {files.files.map((file) => (
              <li key={file.key} className="min-w-0 sm:w-[220px]">
                <FileChip
                  name={file.name}
                  info={file.info}
                  picture={file.picture}
                  onRemove={() => {
                    files.remove(file.key);
                    textarea.current?.focus();
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        {!recording && (
          <>
            <ComposerMenu
              items={[
                {
                  id: 'files',
                  icon: PaperclipIcon,
                  label: t('files.add'),
                  hint: t('files.addHint', { max: ATTACHMENTS_MAX }),
                  disabled: files.files.length >= ATTACHMENTS_MAX,
                  onSelect: () => picker.current?.click(),
                },
                ...menuItems,
                {
                  id: 'skill',
                  icon: SlashIcon,
                  label: tSkills('use'),
                  hint: tSkills('useHint'),
                  onSelect: openMenu,
                },
              ]}
              disabled={locked !== null}
              below={menuBelow}
              onOpenChange={onMenuOpenChange}
              onPicked={() => textarea.current?.focus()}
            />
            <WebToggle {...web} />
          </>
        )}
        {/* On a phone a chip beside the text would leave it a very narrow column. */}
        {recording && <RecorderBar recorder={recorder} />}
        <div
          className={cn(
            'flex min-w-0 flex-1 flex-col items-start sm:flex-row',
            recording && 'hidden',
            stacked && 'max-sm:order-first max-sm:basis-full max-sm:px-1.5',
          )}
        >
          {skill && locked === null && (
            <SkillChipButton
              name={skill.name}
              onRemove={() => {
                setSkill(null);
                textarea.current?.focus();
              }}
              className="sm:max-w-[45%]"
            />
          )}
          <textarea
            ref={textarea}
            aria-label={t('composerLabel')}
            placeholder={locked ?? placeholder ?? t('composerPlaceholder')}
            rows={1}
            // Read-only rather than disabled: it keeps the focus and says why.
            readOnly={locked !== null}
            value={locked === null ? draft : ''}
            onChange={(e) => changeDraft(e.target.value, e.target.selectionStart)}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              setMenuForced(false);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            aria-describedby={described || undefined}
            {...(menuOpen && {
              role: 'combobox',
              'aria-expanded': true,
              'aria-autocomplete': 'list',
              'aria-controls': listId,
              'aria-activedescendant':
                activeIndex < 0 || options.length === 0 ? undefined : optionId(listId, activeIndex),
            })}
            style={{ maxHeight: MAX_HEIGHT_PX }}
            className="min-h-11 w-full min-w-0 resize-none sm:w-auto sm:flex-1 overflow-y-auto bg-transparent px-1 py-[9px] leading-[26px] outline-none read-only:cursor-not-allowed"
          />
        </div>
        {showMic && (
          <button
            type="button"
            aria-label={t('voice.start')}
            title={t('voice.start')}
            onClick={() => {
              setCaret(null);
              recorder.start();
            }}
            className={cn(
              'text-muted-foreground hover:bg-accent focus-visible:outline-ring flex size-11 shrink-0 items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-2',
              stacked && 'max-sm:ml-auto',
            )}
          >
            <MicIcon aria-hidden="true" className="size-5" />
          </button>
        )}
        {showAction && (!recording || streaming) && (
          <Button
            type="button"
            size="icon"
            aria-label={t(streaming ? 'stop' : 'send')}
            disabled={!streaming && !canSend}
            onClick={streaming ? onStop : submit}
            onFocus={() => (actionFocused.current = true)}
            onBlur={() => (actionFocused.current = false)}
            className={cn('rounded-full', stacked && !showMic && 'max-sm:ml-auto')}
          >
            {streaming ? (
              <SquareIcon aria-hidden="true" className="fill-current" />
            ) : (
              <ArrowUpIcon aria-hidden="true" className="size-5" />
            )}
          </Button>
        )}
      </div>
      {tooLong && locked === null && (
        <p id={hintId} className="text-destructive mx-auto mt-1 max-w-[760px] px-3 text-xs">
          {t('tooLong', { max: formatCount(MESSAGE_MAX) })}
        </p>
      )}
      <div className="mx-auto mt-0.5 flex min-h-11 max-w-[760px] items-center justify-end">
        {belowSlot}
      </div>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        aria-label={t('files.add')}
        onChange={(e) => {
          files.add([...(e.target.files ?? [])]);
          e.target.value = ''; // the same file may be picked again
        }}
      />
      <SkillDialog
        open={creating}
        onOpenChange={setCreating}
        onSaved={putSkill}
        returnFocus={() => textarea.current?.focus()}
      />
    </div>
  );
}

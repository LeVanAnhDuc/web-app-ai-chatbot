'use client';

import { useChat } from '@ai-sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import { generateId } from 'ai';
import { Columns2Icon } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  answerVersion,
  makeTitle,
  ATTACHMENTS_MAX,
  type AttachmentInfo,
  type ModelInfo,
} from '@ai-chatbot/shared';
import { TopBarSlotContext } from '@/contexts/TopBarSlot';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/libs/api';
import { getMessages } from '@/requests/conversations';
import { anyWaits, declineWaiting, versionsOf } from '../../libs/answerState';
import { markChanged, wasChangedHere } from '../../libs/changedConversations';
import { chatErrorCode, isRefusal, usedUpModelIds } from '../../libs/chatErrors';
import { LiveState, type LastRequest, type PendingEdit, type SentText } from '../../libs/liveState';
import { registerChatStop } from '@/libs/chatStops';
import {
  chatErrorStatus,
  createChatTransport,
  NotSentError,
  type ChatMessage,
} from '@/libs/chatTransport';
import { isSigningOut } from '@/libs/signingOut';
import { quotaResetTime } from '@/libs/formatTime';
import { initialModel, lastAnswerModel } from '../../libs/initialModel';
import { messageText } from '../../libs/messageText';
import { useConversationPlugins } from '@/hooks/useConversationPlugins';
import { useFallbackChoice } from '@/hooks/useFallbackChoice';
import { useModels, useSelectedModel } from '@/hooks/useModels';
import { startNewChatOnClick } from '@/hooks/useNewChat';
import { useArtifacts } from '../../hooks/useArtifacts';
import type { PageDraft } from '../../hooks/usePageDrafts';
import { DropDraftDialog } from '../../components/DropDraftDialog';
import { useDraftFiles } from '../../hooks/useDraftFiles';
import { useFileDrop } from '../../hooks/useFileDrop';
import { useOlderMessages } from '../../hooks/useOlderMessages';
import type { MessagePage } from '@/requests/conversations';
import { projectSettled } from '@/hooks/useProjects';
import { markRateLimited } from '@/libs/rateLimitedModels';
import { findSkill, forgetSkills, type SkillRef } from '@/hooks/useSkills';
import { useUsageToday } from '@/hooks/useUsage';
import { usageTodayKey } from '@/constants/queryKeys';
import { useAppsMenuItem } from '../../hooks/useAppsMenuItem';
import { useAnswerRequests } from '../../hooks/useAnswerRequests';
import { useCompare, type CompareFailure, type CompareQuestion } from '../../hooks/useCompare';
import { useConversationTitle } from '@/hooks/useConversationTitle';
import { useMounted } from '../../hooks/useMounted';
import { cn } from '@/libs/utils';
import { ComparePickers } from '../../components/ComparePickers';
import { Composer, type ComposerHandle } from '../Composer';
import { ConversationGone } from '@/components/ConversationGone';
import { MessageList } from '../MessageList';
import { ArtifactPanel } from '../../components/ArtifactPanel';
import { ArtifactCardsContext } from '../../libs/artifactCards';
import { ModelPicker } from '@/components/ModelPicker';
import { ProviderDot } from '@/components/ProviderDot';
import { ShareButton } from '../../components/ShareButton';
import { Suggestions } from '../../components/Suggestions';

export interface ChatViewProps {
  id: string;
  /** The newest messages; the cursor leads to older ones, null when these are all. */
  initialMessages: ChatMessage[];
  initialOlderCursor: string | null;
  initialTitle: string | null;
  /** True for `/`: the conversation does not exist until the first message is sent. */
  isNew: boolean;
  /** The project the conversation belongs to, or will be created in (FR-18). */
  project?: { id: string; name: string; defaultModelId: string | null } | null;
  /** Ids of the apps switched off in this conversation; none for a new one. */
  initialPluginsOff?: string[];
  /** Whether the AI may search the web in it (FR-35). */
  initialWebSearch?: boolean;
  /** The page around the composer until the first message, instead of the greeting. */
  home?: { above: ReactNode; below: ReactNode };
  /** Hook for part 3 (history list). Called when a message is sent. */
  onConversationActivity?(e: { id: string; title: string }): void;
  /** Hook for part 3. Called when an assistant response has finished streaming. */
  onStreamEnd?(id: string): void;
}

/** The two chosen models, always different; null when there are not two to choose from. */
function pairOf(ids: [string, string], models: ModelInfo[]): [ModelInfo, ModelInfo] | null {
  const first = models.find((m) => m.id === ids[0]) ?? models.find((m) => m.id !== ids[1]);
  const second =
    models.find((m) => m.id === ids[1] && m !== first) ?? models.find((m) => m !== first);
  return first && second ? [first, second] : null;
}

export function ChatView({
  id,
  initialMessages,
  initialOlderCursor,
  initialTitle,
  isNew,
  project = null,
  initialPluginsOff = [],
  initialWebSearch = false,
  home,
  onConversationActivity,
  onStreamEnd,
}: ChatViewProps) {
  const tProjects = useTranslations('projects');
  const t = useTranslations('chat');
  const tApp = useTranslations('app');
  const tProviders = useTranslations('providers');
  const tErrors = useTranslations('errors');
  const format = useFormatter();
  const qc = useQueryClient();
  const topBarSlot = useContext(TopBarSlotContext);
  const { models, voice, status: modelsStatus, retry: retryModels } = useModels();
  const usage = useUsageToday().data?.models;
  const [globalModel, selectGlobalModel] = useSelectedModel(models);
  // A pick inside a project is for this chat only and leaves the remembered choice alone.
  const [pickedId, setPickedId] = useState<string | null>(null);
  // The newest messages known to be stored: the page may have come out of date (see Back below).
  const [storedMessages, setStoredMessages] = useState(initialMessages);
  const selected = project
    ? (models.find((m) => m.id === pickedId) ??
      initialModel({
        models,
        lastAnswerModelId: lastAnswerModel(storedMessages),
        projectDefault: project.defaultModelId,
        globalChoice: globalModel?.id ?? null,
      }))
    : globalModel;
  const selectModel = project ? setPickedId : selectGlobalModel;
  const [fallback, setFallback] = useFallbackChoice();
  const [webSearch, setWebSearch] = useState(initialWebSearch);
  // Switched here: the next message carries it, and what is stored is older.
  const webChosen = useRef(false);
  const [title, setTitle] = useConversationTitle(id, initialTitle);
  const [stopped, setStopped] = useState(false);
  const [failedModelId, setFailedModelId] = useState<string | null>(null);
  // `live.askedModelId` for the screen; null until the request of this turn is built.
  const [askedModelId, setAskedModelId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Set while the picker is open from the error panel; `model` is what the user chose there,
  // which then resends (FR-07). Any other change of the selected model never does.
  const switching = useRef<{ model: string | null } | null>(null);
  const mounted = useMounted();

  // The transport is built once and reads the latest values from this mutable box, so a
  // model change or the end of the first exchange never rebuilds it (that would reset
  // useChat). Only effects and event handlers write to it.
  const [live] = useState(() => new LiveState(isNew, project !== null));
  useEffect(() => {
    live.sync(
      { modelId: selected?.id ?? '', fallback, webSearch },
      { onConversationActivity, onStreamEnd },
    );
  });

  // The sent message being edited, and the text and skill its box opens on.
  const [editing, setEditing] = useState<SentText | null>(null);
  // Messages the server never confirmed: they may not be stored, so they cannot be edited.
  const [unsaved, setUnsaved] = useState<ReadonlySet<string>>(() => new Set());
  /** The server's copy shows these messages, so they can be edited. */
  function confirmStored(stored: ChatMessage[]) {
    const ids = new Set(stored.map((m) => m.id));
    setUnsaved((unsavedIds) => new Set([...unsavedIds].filter((x) => !ids.has(x))));
  }
  const files = useDraftFiles();
  const composer = useRef<ComposerHandle | null>(null);
  /** After a button that is gone now. Not on touch screens, where it opens the keyboard. */
  function focusComposer() {
    if (!window.matchMedia?.('(pointer: coarse)').matches) composer.current?.focus();
  }
  // The conversation was deleted elsewhere, as a comparison or a pick found out.
  const [goneElsewhere, setGone] = useState(false);
  // The error of an edit whose target is gone (edited or deleted elsewhere).
  const [staleEdit, setStaleEdit] = useState<unknown>(null);

  /** The server took the message that was on its way. */
  function confirmSent() {
    const sent = live.takeSending();
    if (sent !== null) {
      setUnsaved((ids) => new Set([...ids].filter((unsavedId) => unsavedId !== sent)));
    }
  }
  /** Its request ended: without a word from the server it may or may not be stored. */
  function settleSent() {
    const unconfirmed = live.takeSending();
    if (unconfirmed !== null) setUnsaved((ids) => new Set(ids).add(unconfirmed));
  }

  // Whether the server has the conversation. Unlike `live.isNew`, also after a first send whose
  // answer was lost, once the conversation could be read.
  const [exists, setExists] = useState(!isNew);
  const [menuOpen, setMenuOpen] = useState(false);
  const chatOnly = selected?.chatOnly === true;
  const apps = useConversationPlugins({
    conversationId: id,
    isNew: !exists,
    initialOff: initialPluginsOff,
    // Also to tell whether a chat-only model leaves out an app that is on.
    wanted: menuOpen || chatOnly,
  });

  /** The stored messages, for `showStored`; the stored switches are taken over right here. */
  async function readStored(around?: string): Promise<MessagePage> {
    const mark = apps.mark();
    const page = await getMessages(id, around);
    if (page.pluginsOff) apps.sync(page.pluginsOff, mark);
    if (page.webSearch !== undefined && !webChosen.current) setWebSearch(page.webSearch);
    return page;
  }
  const readAgain = useEffectEvent(readStored);

  /** Waits for what the answer depends on to be saved; false when some of it was not. */
  const ready = async () => {
    const [settings, switches] = await Promise.all([
      project === null || projectSettled(project.id),
      apps.settled(),
    ]);
    return settings && switches;
  };

  const [transport] = useState(() =>
    createChatTransport({
      conversationId: id,
      getModelId: () => {
        const modelId = live.askModel();
        setAskedModelId(modelId);
        return modelId;
      },
      getFallback: () => live.fallback,
      getWebSearch: () => live.webSearch,
      isNew: () => live.isNew,
      projectId: project?.id,
      getPluginsOff: apps.offForNewChat,
      ready,
      getEdit: () => live.edit,
      onAccepted: () => {
        live.markTaken();
        live.setEdit(null);
        setExists(true);
        confirmSent();
      },
    }),
  );

  const { messages, sendMessage, regenerate, stop, setMessages, clearError, status, error } =
    useChat<ChatMessage>({
      id,
      messages: initialMessages,
      transport,
      onError: (e) => {
        live.markFailed(chatErrorCode(e));
        if (e instanceof NotSentError) {
          // An earlier attempt of this edit may have gone through: that stays open.
          if (live.edit && !live.edit.uncertain) live.failEdit('NOT_SENT');
          return;
        }
        // Another model may have been picked since the request left.
        const asked = live.askedModelId;
        const usedUp = usedUpModelIds(e, [asked]);
        setFailedModelId(usedUp[0] ?? asked);
        // The model is flagged so the picker can warn about it for a minute (FR-05).
        if (chatErrorCode(e) === 'PROVIDER_RATE_LIMITED') markRateLimited(asked);
        if (live.edit) {
          const http = chatErrorStatus(e);
          const code = chatErrorCode(e);
          if (http === 404) setStaleEdit(e);
          live.failEdit(isRefusal(e) ? code : null, usedUp);
        }
      },
      // ai 7 also calls onFinish for failed requests and aborts (flags say which).
      onFinish: ({ message, isError, isAbort }) => {
        if (isAbort) live.failEdit(null);
        settleSent();
        const replaced = message.metadata?.fallback;
        if (replaced?.code === 'PROVIDER_RATE_LIMITED') markRateLimited(replaced.from);
        if (!isError && !isAbort) live.markAccepted(id);
        live.endAnswer(message, { isError, isAbort });
        // A request that failed before streaming changed nothing on the server.
        if (live.hasBeenAccepted || isAbort) live.hooks.onStreamEnd?.(id);
      },
    });

  const olderPages = useOlderMessages(id, initialOlderCursor);
  const { older, reset: resetOlder } = olderPages;

  // The models of the next comparison; null while the mode is off.
  const [compareIds, setCompareIds] = useState<[string, string] | null>(null);
  const comparing = compareIds && pairOf(compareIds, models);
  const compare = useCompare({
    conversationId: id,
    projectId: project?.id,
    getPluginsOff: apps.offForNewChat,
    ready,
    onPicked: (answer) => {
      markChanged(id);
      switching.current = null;
      setMessages((now) =>
        now.map((m) =>
          m.metadata?.compare && m.metadata.compare.id === answer.metadata?.compare?.id
            ? {
                ...m,
                metadata: {
                  ...m.metadata,
                  compare: { ...m.metadata.compare, picked: m.id === answer.id },
                },
              }
            : m,
        ),
      );
      setCompareIds(null);
      const modelId = answer.metadata?.modelId;
      if (modelId && models.some((m) => m.id === modelId)) selectModel(modelId);
      focusComposer();
    },
  });
  // Handed over: for one render both lists may hold the two answers.
  const handedOver = messages.some((m) => m.metadata?.compare?.id === compare.compareId);
  const compareRunning = compare.question !== null && compare.failure === null && !handedOver;
  // Answers of a failed comparison stay to be read, when there is anything in them.
  const compared =
    !handedOver &&
    compare.answers &&
    (compareRunning || compare.answers.some((m) => messageText(m) || m.metadata?.errorCode))
      ? compare.answers
      : null;
  const all = useMemo(
    () => [...older, ...messages, ...(compared ?? [])],
    [older, messages, compared],
  );
  const artifacts = useArtifacts(all, status === 'streaming', { id, stored: exists });
  /** What waits until the user agrees to lose changed code of the answers it takes away. */
  const [costly, setCostly] = useState<{ drafts: PageDraft[]; go(): void } | null>(null);
  function unlessUnsaved(from: string | undefined, go: () => void) {
    const drafts = from === undefined ? [] : artifacts.unsavedFrom(from);
    if (drafts.length > 0) setCostly({ drafts, go });
    else go();
  }
  /** Two answers are there and none is picked: nothing else can be asked until then. */
  const waitingForPick = messages.at(-1)?.metadata?.compare?.picked === null;

  // The sidebar's delete dialog stops this conversation's stream before deleting it.
  const stopCompare = compare.stop;
  useEffect(
    () =>
      registerChatStop(id, () => {
        stopCompare();
        return stop();
      }),
    [id, stop, stopCompare],
  );

  // First chunk received: the server accepted the request (covers a stream that is
  // later stopped or errors, so a stopped chat is no longer new).
  useEffect(() => {
    if (status === 'streaming') live.markAccepted(id);
  }, [status, live, id]);

  // A failed regenerate must not cost the reader the answer they had: the server keeps the
  // old row, so put it back on screen; the error panel then shows under it.
  useEffect(() => {
    if (!error) return;
    const kept = live.takeSnapshot();
    if (kept) setMessages(kept);
  }, [error, live, setMessages]);

  // CHAT_DUPLICATE: this message already has its stored answer (another tab, or a retry
  // that did reach the server). Nothing to retry; show what is stored instead (design 5.3).
  // If loading the stored answer fails, the normal error panel (with retry) takes over.
  // The same goes for an edit whose target is gone (the 404 is about that message, so look
  // at what is stored before saying the whole conversation is gone) and for one made on
  // out-of-date messages (CONVERSATION_CHANGED, nothing deleted), and for an answer that was
  // approved elsewhere (APPROVAL_GONE) or wrote without this page knowing (ANSWER_HAS_WRITES).
  const [reloadFailure, setReloadFailure] = useState<{ error: unknown; gone: boolean } | null>(
    null,
  );
  const reloadFailed = reloadFailure !== null && reloadFailure.error === error;
  const targetGone = error !== undefined && staleEdit === error;
  const conflict =
    error !== undefined &&
    ['CONVERSATION_CHANGED', 'APPROVAL_GONE', 'ANSWER_HAS_WRITES'].includes(chatErrorCode(error));
  // Compared in another tab: the pair has to be on screen before anything else can be asked.
  const pickFirst = error !== undefined && chatErrorCode(error) === 'COMPARE_PENDING';
  const reloading =
    error !== undefined &&
    (chatErrorCode(error) === 'CHAT_DUPLICATE' || targetGone || conflict || pickFirst) &&
    !reloadFailed;

  const titledBySend = useRef(false);
  // A comparison that was turned down and dealt with: it ended without an answer or an error.
  const [turnedDown, setTurnedDown] = useState(false);

  /** `messageId`: the user message to confirm; null when it is already stored. */
  function startRequest(messageId: string | null, request: LastRequest | null) {
    switching.current = null;
    setPickerOpen(false);
    setTurnedDown(false);
    setAskedModelId(null);
    live.startRequest(request);
    live.setSending(messageId);
    // Before any answer: a request whose response is lost may still have been stored.
    markChanged(id);
  }

  /** What every new question does to the screen, before it is sent. */
  function beginQuestion(text: string) {
    const chatTitle = title ?? makeTitle(text);
    titledBySend.current = title === null;
    if (title === null) setTitle(chatTitle);
    live.keepSnapshot(null);
    setStopped(false);
    setFailedModelId(null);
    setEditing(null);
    compare.clear();
    live.queueActivity({ id, title: chatTitle });
  }

  /** Resolves once the answer has ended, one way or another. */
  function submit(text: string, metadata?: ChatMessage['metadata']): Promise<void> {
    beginQuestion(text);
    const messageId = generateId();
    startRequest(messageId, { added: { id: messageId, text, metadata } });
    live.edit?.sent.push({ id: messageId, text, metadata });
    // `parts` rather than `text`: the message then joins the list in this very tick, so an
    // edit of the first message never shows an empty chat in between.
    return sendMessage({ id: messageId, role: 'user', parts: [{ type: 'text', text }], metadata });
  }

  /** Unsent texts go back to the composer, with the skill of the first one that calls any. */
  function giveBack(texts: SentText[]): void {
    const { skillName, skillId } = texts.find((m) => m.metadata?.skillName)?.metadata ?? {};
    const text = texts.map((m) => m.text).join('\n\n');
    const known = skillName && skillId ? { id: skillId, name: skillName } : null;
    composer.current?.putBack(text, known);
    files.putBack(texts.flatMap((m) => m.metadata?.attachments ?? []));
    if (!skillName || known) return;
    // Only the name is known after a reload. A stored copy cannot be sent with a new
    // message, so it calls the skill that has that name now, if there still is one.
    // The text does not wait for the list.
    void findSkill(qc, skillName).then((skill) => {
      if (skill) composer.current?.addSkill(text, skill);
    });
  }

  /** Nothing typed is lost to a reload: what `stored` does not have is sent or given back. */
  const recoverTexts = useEffectEvent(async (stored: ChatMessage[], edit: PendingEdit) => {
    const ids = new Set(stored.map((m) => m.id));
    const lost = edit.sent.filter((m) => !ids.has(m.id));
    const [first] = lost;
    if (!first) return;
    if (lost.length < edit.sent.length) {
      // The edit did go through; only what was typed after it is missing.
      if (lost.length === 1 && first === edit.sent.at(-1) && selected !== null) {
        void submit(first.text, first.metadata);
        return;
      }
      toast(t('putBack'));
      giveBack(lost);
      return;
    }
    toast(t('changedElsewhere'));
    const reopen = ids.has(edit.target);
    const rest = [
      ...edit.dropped.filter((m) => !ids.has(m.id)),
      ...(reopen ? lost.slice(1) : lost),
    ];
    // The box last: it takes the focus.
    if (rest.length > 0) giveBack(rest);
    if (reopen) setEditing({ ...first, id: edit.target });
  });
  function showStored(page: MessagePage) {
    setExists(true);
    markChanged(id); // the page as first loaded is out of date
    setStoredMessages(page.messages);
    setMessages(page.messages);
    resetOlder(page.olderCursor);
    confirmStored(page.messages);
  }
  const takeStored = useEffectEvent(showStored);
  /** COMPARE_PENDING: a message that was not stored goes back to the box, for after the pick. */
  const returnUnsent = useEffectEvent((stored: ChatMessage[]) => {
    const ids = new Set(stored.map((m) => m.id));
    toast(t('changedElsewhere'));
    const lost = messages.filter((m) => unsaved.has(m.id) && !ids.has(m.id));
    if (lost.length === 0) return;
    giveBack(lost.map((m) => ({ id: m.id, text: messageText(m), metadata: m.metadata })));
  });
  useEffect(() => {
    if (!reloading) return;
    let cancelled = false;
    const edit = live.edit;
    // Around the edited message: it may be further back than the newest page, and its box
    // can only open again when it is on screen.
    readAgain(edit?.target)
      .then((res) => {
        if (cancelled) return;
        takeStored(res);
        live.setEdit(null);
        clearError();
        if (edit) void recoverTexts(res.messages, edit);
        else if (pickFirst) returnUnsent(res.messages);
        else if (conflict) toast(t('changedElsewhere'));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setReloadFailure({ error, gone: err instanceof ApiError && err.status === 404 });
      });
    return () => {
      cancelled = true;
    };
  }, [reloading, error, pickFirst, conflict, id, live, clearError, t]);

  // An error whose question stays on the screen: the server may have it.
  const [keptError, setKeptError] = useState<Error | null>(null);
  // The skill or its app is gone since the list was loaded, or a file is, or the model does not
  // see images (it was picked after a failure); the server stored nothing. Take the message back into the box instead of leaving one that cannot be retried.
  const refusal = error === undefined || error === keptError ? null : chatErrorCode(error);
  const cannotUse =
    refusal === 'SKILL_NOT_FOUND' || refusal === 'FILE_GONE' || refusal === 'MODEL_NO_IMAGES'
      ? refusal
      : null;
  const takeBackUnsent = useEffectEvent(() => {
    // An edit: submitEdit puts everything back.
    if (cannotUse === null || live.edit?.refused) return;
    // Another try or a new answer: only the model has to change.
    if (cannotUse === 'MODEL_NO_IMAGES' && !(live.request && 'added' in live.request)) {
      setKeptError(error ?? null);
      return;
    }
    const last = messages.at(-1);
    if (last?.role === 'user') {
      setMessages(messages.slice(0, -1));
      const { edit } = live;
      if (edit) live.setEdit({ ...edit, sent: edit.sent.filter((m) => m.id !== last.id) });
      const { skillName, skillId, attachments = [] } = last.metadata ?? {};
      const skill = skillName && skillId ? { id: skillId, name: skillName } : null;
      composer.current?.putBack(messageText(last), cannotUse === 'SKILL_NOT_FOUND' ? null : skill);
      if (cannotUse !== 'FILE_GONE') files.putBack(attachments);
      // A question left without an answer keeps its way to ask again.
      if (messages.at(-2)?.role === 'user') setStopped(true);
    }
    if (titledBySend.current) setTitle(null);
    clearError();
    toast.error(tErrors(cannotUse));
    if (cannotUse === 'SKILL_NOT_FOUND') forgetSkills(qc);
  });
  useEffect(() => {
    // Once per error: clearError ends it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (cannotUse) takeBackUnsent();
  }, [cannotUse]);

  // Not sent, because a project setting or an app switch it had to wait for could not be saved
  // (a toast said so). A new message goes back into the box; anything else is left as it was before.
  const notSent = error instanceof NotSentError;
  const undoUnsent = useEffectEvent(() => {
    const { request, edit } = live;
    clearError();
    // The first attempt of an edit: submitEdit puts everything back, with its box.
    if (edit?.refused) return;
    if (!request) return;
    if ('added' in request) {
      const { added } = request;
      setMessages(messages.filter((m) => m.id !== added.id));
      if (edit) live.setEdit({ ...edit, sent: edit.sent.filter((m) => m.id !== added.id) });
      giveBack([added]);
      if (messages.at(-2)?.role === 'user') setStopped(true);
      if (titledBySend.current) setTitle(null);
    } else if (request.unanswered) setStopped(true);
  });
  useEffect(() => {
    // Once per error: clearError ends it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (notSent) undoUnsent();
  }, [notSent]);

  // Browser back/forward shows this page with the messages it first had. Skipped once
  // something else happened here: the server checks an edit made on old messages anyway.
  const takeIfNewer = useEffectEvent((page: MessagePage) => {
    // A pick changes no id, only which of the two answers counts; an answer also goes on
    // under its id.
    const end = (list: ChatMessage[]) => {
      const last = list.at(-1);
      if (!last) return '';
      const { compare, status } = last.metadata ?? {};
      return [last.id, compare?.picked, status, answerVersion(last.parts), messageText(last)].join(
        '|',
      );
    };
    if (busy || editing || end(messages) !== end(initialMessages)) return;
    if (end(page.messages) !== end(messages)) takeStored(page);
  });
  useEffect(() => {
    if (isNew || !wasChangedHere(id)) return;
    let cancelled = false;
    readAgain()
      .then((page) => {
        if (!cancelled) takeIfNewer(page);
      })
      .catch(() => undefined); // still the messages the page came with
    return () => {
      cancelled = true;
    };
  }, [id, isNew]);

  const requests = useAnswerRequests({
    live,
    chat: { messages, setMessages, sendMessage, regenerate, stop, clearError },
    running: status === 'submitted' || status === 'streaming' || compareRunning,
    error: reloading || cannotUse || notSent ? undefined : error,
    modelId: selected?.id ?? null,
    isUnsaved: (messageId) => unsaved.has(messageId),
    onStart: (messageId, request) => {
      compare.clear();
      setEditing(null);
      setStopped(false);
      setFailedModelId(null);
      startRequest(messageId, request);
    },
    onAsked: setAskedModelId,
    onDecided: focusComposer, // the button is gone
    onStopped: (known) => (known ? setStopped(true) : setTurnedDown(true)),
    onRefused: (refusal, texts) => {
      sayRefused(refusal);
      giveBack(texts);
    },
    onNotStored: (texts) => {
      toast(t('putBack'));
      giveBack(texts);
    },
    loadStored,
  });
  const { approvals, busy, retry } = requests;

  // Announce completion once instead of per token (the reply text is not a live region).
  const [wasBusy, setWasBusy] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  if (busy !== wasBusy) {
    setWasBusy(busy);
    setAnnouncement(
      busy
        ? t('answering')
        : waitingForPick
          ? t('compareReady')
          : error || stopped || compare.failure || turnedDown
            ? ''
            : t('answered'),
    );
  }

  // However a turn ended, it may have used tokens.
  useEffect(() => {
    if (!busy) return;
    return () => {
      if (!isSigningOut(qc)) void qc.invalidateQueries({ queryKey: usageTodayKey });
    };
  }, [busy, qc]);
  /** A picker opens: the server may have recorded a stopped turn only after the fetch above. */
  function refreshUsage() {
    if (isSigningOut(qc)) return;
    void qc.invalidateQueries({ queryKey: usageTodayKey }, { cancelRefetch: false });
  }

  const canSend = !busy && selected !== null;

  // While an edit is unconfirmed the next question goes to one model, whatever is shown.
  const asksNext = comparing && !live.edit ? comparing : selected ? [selected] : [];
  const blind = files.hasImage ? asksNext.find((m) => !m.images) : undefined;
  const filesNote = blind
    ? t('files.blindNote', { model: blind.label })
    : files.tooMany
      ? t('files.tooMany', { max: ATTACHMENTS_MAX })
      : null;
  const filesBlocked = files.uploading || filesNote !== null;

  function send(text: string, skill: SkillRef | null = null) {
    const clean = text.trim();
    if (!canSend || waitingForPick || clean === '') return;
    if (filesBlocked) {
      toast(filesNote ?? t('files.wait'));
      return;
    }
    const attachments = files.take();
    const metadata =
      skill || attachments.length > 0
        ? {
            ...(skill ? { skillName: skill.name, skillId: skill.id } : {}),
            ...(attachments.length > 0 ? { attachments } : {}),
          }
        : undefined;
    // While an edit is unconfirmed, what is typed after it belongs to that edit, and an
    // edit always asks one model.
    if (comparing && !live.edit) {
      beginQuestion(clean);
      clearError();
      const message: ChatMessage = {
        id: generateId(),
        role: 'user',
        parts: [{ type: 'text', text: clean }],
        metadata,
      };
      setMessages((now) => [...now, message]);
      void askBoth({ message, modelIds: [comparing[0].id, comparing[1].id] });
    } else {
      void submit(clean, metadata);
    }
  }

  /**
   * Two models, one question that is already on screen. Resolves once both have ended.
   * `again`: an earlier attempt failed, but the server may have the question.
   */
  async function askBoth(question: CompareQuestion, again = false) {
    const { message } = question;
    startRequest(message.id, null);
    let accepted = false; // of this attempt
    let dealtWith = false;
    const overBox = anyWaits(messages);
    const stopped = await compare.ask(question, live.isNew, {
      onAccepted: () => {
        accepted = true;
        setMessages(declineWaiting);
        setExists(true);
        confirmSent();
        live.markAccepted(id);
      },
      onReady: (answers) => setMessages((now) => [...now, ...answers]),
      onRefused: async (refusal) => {
        setTurnedDown(true);
        const outcome = await comparisonRefused(question, refusal, again);
        dealtWith = outcome === true;
        return outcome;
      },
    });
    settleSent();
    if (overBox && !accepted && !dealtWith) {
      // Whether the calls that wait were declined is not known.
      const text = { id: message.id, text: messageText(message), metadata: message.metadata };
      if (await requests.readAgain([text])) compare.clear();
    }
    // Stopped before the server answered: it may have stored the question all the same.
    if (accepted || stopped) live.hooks.onStreamEnd?.(id);
  }

  /** See `CompareCallbacks.onRefused`. Nothing typed is lost whatever the reason is. */
  async function comparisonRefused(
    { message, modelIds }: CompareQuestion,
    refusal: unknown,
    again: boolean,
  ): Promise<true | CompareFailure> {
    const code = chatErrorCode(refusal);
    const text = { id: message.id, text: messageText(message), metadata: message.metadata };
    if (refusal instanceof NotSentError) {
      // A toast already said which setting was not saved.
      if (again) return { code: null, stopped: true };
      takeOff(text);
      return true;
    }
    if (code === 'QUOTA_EXCEEDED') {
      toastUsedUp(usedUpModelIds(refusal, modelIds));
      if (!again) takeOff(text); // else it may be stored, so it stays
      return true;
    }
    if (code === 'FILE_GONE' || code === 'MODEL_NO_IMAGES') {
      toast.error(tErrors(code));
      takeOff(
        code === 'FILE_GONE' ? { ...text, metadata: { ...text.metadata, attachments: [] } } : text,
      );
      return true;
    }
    if (code === 'MODEL_UNAVAILABLE' || code === 'SKILL_NOT_FOUND') {
      toast.error(tErrors(code));
      if (code === 'MODEL_UNAVAILABLE') {
        setCompareIds(null);
        retryModels();
      } else {
        forgetSkills(qc);
      }
      // It may be stored, so it stays, and can be answered by one model. (A missing skill
      // is only refused for a question that is not stored.)
      if (code === 'MODEL_UNAVAILABLE' && again) return true;
      takeOff(
        code === 'SKILL_NOT_FOUND'
          ? { ...text, metadata: { attachments: text.metadata?.attachments } }
          : text,
      );
      return true;
    }
    if (chatErrorStatus(refusal) === 404) {
      setGone(true);
      return true;
    }
    if (code === 'CHAT_BUSY' && !again && anyWaits(messages)) {
      sayRefused(refusal);
      takeOff(text); // the boxes are back
      return true;
    }
    if (code !== 'COMPARE_PENDING' && code !== 'CHAT_DUPLICATE') return { code, stopped: false };
    const stored = await loadStored();
    if (stored === null) return { code: 'NETWORK', stopped: false };
    setCompareIds(null);
    live.setSending(null);
    if (!stored.some((m) => m.id === message.id)) {
      toast(t('changedElsewhere'));
      giveBack([text]);
    }
    return true;
  }

  function sayRefused(refusal: unknown) {
    const code = chatErrorCode(refusal);
    if (code === 'QUOTA_EXCEEDED') toastUsedUp(usedUpModelIds(refusal, [live.askedModelId]));
    else toast.error(tErrors(code, { provider: '' }));
  }

  function toastUsedUp(modelIds: string[]) {
    const labels = modelIds.map(
      (modelId) => models.find((m) => m.id === modelId)?.label ?? modelId,
    );
    toast.error(tErrors('QUOTA_EXCEEDED', { model: format.list(labels) }), {
      description: t('quotaResets', { time: quotaResetTime() }),
    });
  }

  /** A compared question that is not stored: off the screen and back into the box. */
  function takeOff(question: SentText) {
    live.setSending(null);
    setMessages((now) => now.filter((m) => m.id !== question.id));
    if (titledBySend.current) setTitle(null);
    giveBack([question]);
  }

  /**
   * Replaces what is shown by what is stored; null when that could not be read, or for nobody:
   * the page was left, or the caller gave up and the user may have gone on.
   */
  async function loadStored(gaveUp?: AbortSignal): Promise<ChatMessage[] | null> {
    try {
      const page = await readStored();
      if (!mounted.current || gaveUp?.aborted) return null;
      showStored(page);
      return page.messages;
    } catch (err) {
      if (gaveUp?.aborted || !(err instanceof ApiError && err.status === 404)) return null;
      setGone(true);
      return [];
    }
  }

  function retryCompare() {
    if (!canSend || !compare.question) return;
    setEditing(null);
    void askBoth(compare.question, true);
  }

  async function pickAnswer(answer: ChatMessage) {
    markChanged(id); // even when the page is left before the server answers
    try {
      await compare.pick(answer);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      // Picked, edited or deleted elsewhere, or the server has other answers than this page
      // (400: no text to pick there): show how it is now.
      const stored = [400, 404, 409].includes(status) ? await loadStored() : null;
      if (!mounted.current) return;
      if (stored?.length === 0) return; // gone altogether, and shown as such
      const still = stored?.at(-1)?.metadata?.compare?.picked === null;
      if (stored === null || still) {
        toast.error(t('pickFailed'));
      } else {
        setCompareIds(null);
        toast(t('changedElsewhere'));
      }
    }
  }

  /** Edit: what follows the message goes away here at once, on the server when it accepts. */
  async function submitEdit(text: string, keepSkill: boolean, attachments: AttachmentInfo[]) {
    if (!canSend || !editing) return;
    const target = editing.id;
    const metadata = {
      ...(keepSkill ? { ...editing.metadata, skillFrom: target } : {}),
      attachments,
    };
    const before = messages;
    const previous = live.edit;
    const later = all.slice(all.findIndex((m) => m.id === target) + 1);
    const edit: PendingEdit = {
      target,
      removes: [
        ...later.map((m) => m.id),
        // An unconfirmed edit took these off the screen; the server may still have them.
        ...(previous ? [previous.target, ...previous.removes] : []),
      ],
      // What was seen first counts, as in `removes`.
      versions: { ...versionsOf(later), ...previous?.versions },
      sent: [],
      dropped: [
        ...(previous?.dropped ?? []),
        ...later
          .filter((m) => m.role === 'user' && unsaved.has(m.id))
          .map((m) => ({ id: m.id, text: messageText(m), metadata: m.metadata })),
      ],
      uncertain: false,
      refused: null,
      usedUp: [],
    };
    const at = messages.findIndex((m) => m.id === target);
    const undoOlder = olderPages.truncateFrom(target);
    setMessages(at === -1 ? [] : messages.slice(0, at));
    live.setEdit(edit);
    composer.current?.focus(); // the box that has it is about to go
    await submit(text, metadata);
    if (edit.refused === null) return;
    // Turned down before anything was deleted: everything comes back, and so does the box
    // with what was typed.
    live.setEdit(previous);
    undoOlder();
    setMessages(before);
    clearError();
    setFailedModelId(null);
    setEditing({ id: target, text, metadata });
    if (edit.refused === 'QUOTA_EXCEEDED') toastUsedUp(edit.usedUp);
    // NOT_SENT: the setting that could not be saved already has its own toast.
    else if (edit.refused !== 'NOT_SENT') toast.error(tErrors(edit.refused, { provider: '' }));
  }

  /** "Gửi bằng model khác": open the picker, and resend once another model is picked. */
  function switchModelAndResend() {
    setCompareIds(null); // the picker of one model takes the place of the two
    switching.current = { model: null };
    setPickerOpen(true);
    refreshUsage();
  }

  function pickModel(modelId: string) {
    if (switching.current && modelId !== selected?.id) switching.current.model = modelId;
    selectModel(modelId);
    // Already changed by hand after the failure: nothing changes now that would resend.
    if (switching.current?.model === null && failedModelId !== null && modelId !== failedModelId) {
      switching.current = null;
      retry();
    }
  }

  // Radix reports the choice first, then that the menu closed.
  function onPickerOpenChange(open: boolean) {
    setPickerOpen(open);
    if (open) refreshUsage();
    if (!open && switching.current?.model === null) switching.current = null;
  }

  // `live.modelId` is synced by an effect declared above, so by the time this one runs
  // the request already carries the picked model.
  const selectedId = selected?.id ?? null;
  useEffect(() => {
    if (selectedId === null || switching.current?.model !== selectedId) return;
    switching.current = null;
    retry();
    // retry() reads the render's messages/status; it is deliberately not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  /** `page` runs from before `messageId` to the newest message; the live ones stay as they are. */
  function showAround(page: MessagePage, messageId: string): boolean {
    // What an unconfirmed edit replaces is off the screen and stays off (invariant 18).
    const cut = live.edit ? page.messages.findIndex((m) => m.id === live.edit?.target) : -1;
    const usable = cut === -1 ? page.messages : page.messages.slice(0, cut);
    if (!usable.some((m) => m.id === messageId)) return false;

    const ids = new Set(messages.map((m) => m.id));
    const firstLive = usable.findIndex((m) => ids.has(m.id));
    const before = firstLive === -1 ? usable : usable.slice(0, firstLive);
    // Only a page that reaches the live messages may go in front of them.
    const joins = firstLive !== -1 || cut !== -1;
    if (joins && before.some((m) => m.id === messageId)) {
      olderPages.showAround({ messages: before, olderCursor: page.olderCursor });
      confirmStored(page.messages);
      return true;
    }
    // Changed in another tab after this one loaded: start over from what is stored, plus
    // what never got there.
    if (busy || live.edit) return false;
    const stored = new Set(page.messages.map((m) => m.id));
    const unsent = messages.filter((m) => unsaved.has(m.id) && !stored.has(m.id));
    markChanged(id);
    setStoredMessages(page.messages);
    setMessages([...page.messages, ...unsent]);
    resetOlder(page.olderCursor);
    confirmStored(page.messages);
    if (unsent.length === 0) {
      setStopped(false);
      clearError();
    }
    return true;
  }

  const appsItem = useAppsMenuItem(
    {
      ...apps,
      setOff: (pluginId, off) => {
        markChanged(id); // the page as first loaded is out of date
        apps.setOff(pluginId, off);
      },
    },
    comparing ? 'notWhileComparing' : chatOnly ? 'notWithModel' : null,
  );
  const appsLeftOut =
    chatOnly && !comparing && apps.plugins?.some((plugin) => !apps.off.has(plugin.id));

  // The newest question counts too: a new answer to it may be asked for.
  const withImage =
    files.hasImage ||
    [editing, all.findLast((m) => m.role === 'user')].some((m) =>
      m?.metadata?.attachments?.some((file) => file.kind === 'image'),
    );
  const picker = comparing ? (
    <ComparePickers
      models={models}
      usage={usage}
      withImage={withImage}
      value={comparing}
      onChange={setCompareIds}
      onOpen={refreshUsage}
      onClose={() => {
        setCompareIds(null);
        focusComposer();
      }}
    />
  ) : modelsStatus === 'error' ? (
    <span className="flex items-center gap-2 text-sm">
      <span className="text-destructive">{t('modelsError')}</span>
      <Button type="button" variant="ghost" onClick={retryModels}>
        {t('retry')}
      </Button>
    </span>
  ) : (
    <ModelPicker
      models={models}
      usage={usage}
      withImage={withImage}
      fallback={{ on: fallback, onChange: setFallback }}
      value={selected}
      onChange={pickModel}
      open={pickerOpen}
      onOpenChange={onPickerOpenChange}
    />
  );

  const fileDrop = useFileDrop(files.add, compareRunning || waitingForPick);

  // A missing edit target only means "gone" once reading the conversation said so too.
  const gone = reloadFailed ? reloadFailure.gone : !targetGone && chatErrorStatus(error) === 404;
  if (gone || goneElsewhere) return <ConversationGone />;

  const failedModel = models.find((m) => m.id === (failedModelId ?? selected?.id));
  const failure =
    error && !reloading && !cannotUse && !notSent && !requests.settling
      ? {
          code: chatErrorCode(error),
          provider: failedModel ? tProviders(failedModel.provider) : '',
          model: failedModel?.label ?? failedModelId ?? '',
        }
      : null;

  const atHome = home !== undefined && all.length === 0;

  const unanswered =
    all.at(-1)?.role === 'user' &&
    !busy &&
    !error &&
    !stopped &&
    !editing &&
    !compare.failure &&
    selected !== null;

  return (
    <div className="relative flex min-h-0 flex-1" {...fileDrop.handlers}>
      {fileDrop.over && (
        <div className="bg-overlay pointer-events-none absolute inset-0 z-40 flex items-center justify-center p-6">
          <p className="bg-surface shadow-pop rounded-lg px-6 py-4 font-medium">
            {t('files.drop')}
          </p>
        </div>
      )}
      {/* The composer keeps its place in the tree in both layouts, and with it what is typed. */}
      <div
        className={cn(
          'min-h-0 min-w-0 flex-1',
          atHome
            ? 'grid grid-cols-[minmax(0,1fr)] content-start gap-x-8 overflow-y-auto px-4 pt-5 pb-10 min-[700px]:px-6 min-[700px]:pt-7 lg:grid-cols-[minmax(0,1fr)_320px] lg:grid-rows-[auto_auto_1fr] lg:px-[max(24px,calc((100%-1100px)/2+24px))] lg:pt-8'
            : 'flex flex-col',
        )}
      >
        {topBarSlot &&
          createPortal(
            <>
              {project && !atHome && (
                <>
                  <Link
                    href={`/projects/${project.id}`}
                    onClick={startNewChatOnClick}
                    className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex h-11 max-w-[45%] shrink-0 items-center rounded-sm px-1.5 text-sm focus-visible:outline-2"
                  >
                    <span className="truncate">{project.name}</span>
                  </Link>
                  <span aria-hidden="true" className="text-muted-foreground -mx-2 text-sm">
                    {' / '}
                  </span>
                </>
              )}
              <span className="truncate px-1.5 text-sm font-medium">
                {atHome && project ? project.name : title}
              </span>
              {exists && !atHome && all.length > 0 && <ShareButton conversationId={id} />}
            </>,
            topBarSlot,
          )}
        <div role="status" className="sr-only">
          {approvals.notice || (approvals.waits ? '' : announcement)}
        </div>
        {atHome ? (
          home.above
        ) : all.length === 0 ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex min-h-full max-w-[760px] flex-col items-center justify-center gap-6 px-4 py-6">
              <div className="flex flex-col items-center gap-2 text-center">
                <h1 className="text-xl font-semibold">{tApp('greeting')}</h1>
                {comparing ? (
                  <p className="text-muted-foreground text-sm">
                    {t('comparingModels', {
                      first: comparing[0].label,
                      second: comparing[1].label,
                    })}
                  </p>
                ) : (
                  selected && (
                    <p className="text-muted-foreground flex items-center gap-2 text-sm">
                      <ProviderDot provider={selected.provider} />
                      {t('usingModel', { model: selected.label })}
                    </p>
                  )
                )}
              </div>
              <Suggestions onPick={(text) => send(text)} />
            </div>
          </div>
        ) : (
          <ArtifactCardsContext value={artifacts.cards}>
            <MessageList
              id={id}
              messages={all}
              older={olderPages}
              models={models}
              selected={selected}
              asked={models.find((m) => m.id === askedModelId) ?? selected}
              // Still busy with the last request: what is stored is being read.
              status={requests.settling ? 'submitted' : status}
              stopped={stopped}
              failure={failure}
              onRegenerate={() => unlessUnsaved(messages.at(-1)?.id, requests.regenerateLast)}
              onRetry={retry}
              onSwitchModel={
                failure?.code === 'QUOTA_EXCEEDED' && models.length < 2
                  ? undefined
                  : switchModelAndResend
              }
              editing={editing}
              canEdit={(m) => !busy && !unsaved.has(m.id)}
              onEdit={(m) => setEditing({ id: m.id, text: messageText(m), metadata: m.metadata })}
              onCancelEdit={() => setEditing(null)}
              onSubmitEdit={(...edited) =>
                unlessUnsaved(editing?.id, () => void submitEdit(...edited))
              }
              showAround={showAround}
              onJumpFailed={() => toast(t('jumpFailed'))}
              compare={{
                running: compareRunning,
                failure: compare.failure,
                picking: compare.picking,
                onPick: (answer) => void pickAnswer(answer),
                onRetry: retryCompare,
              }}
              approvals={approvals}
              unanswered={unanswered}
            />
          </ArtifactCardsContext>
        )}
        <div
          className={cn(
            'shrink-0',
            atHome ? 'mt-4 [&>div>*]:max-w-none' : 'px-2 pb-1 min-[700px]:px-6 min-[700px]:pb-2',
          )}
        >
          <Composer
            ref={composer}
            onSend={send}
            onStop={() => (compareRunning ? compare.stop() : void requests.stopAnswer())}
            streaming={busy}
            disabled={selected === null}
            noApps={comparing !== null || chatOnly}
            locked={compareRunning || waitingForPick ? t('pickFirst') : null}
            files={{
              files: files.files,
              blocked: filesBlocked,
              add: files.add,
              remove: files.remove,
            }}
            note={
              filesNote ??
              (approvals.waits
                ? t('approval.elsewise')
                : appsLeftOut
                  ? t('chatOnlyNote', { model: selected.label })
                  : null)
            }
            belowSlot={picker}
            canListen={voice.listen}
            web={{
              on: webSearch,
              blocked: comparing
                ? t('web.notWhileComparing')
                : chatOnly
                  ? t('web.notWithModel', { model: selected.label })
                  : null,
              onChange: (on) => {
                webChosen.current = true;
                setWebSearch(on);
              },
            }}
            menuItems={[
              {
                id: 'compare',
                icon: Columns2Icon,
                label: t('compare'),
                hint: comparing
                  ? t('compareIsOn')
                  : models.length < 2
                    ? t('compareNeedsTwo', { count: models.length })
                    : t('compareHint'),
                disabled: comparing !== null || models.length < 2,
                onSelect: () => {
                  const other = models.find((m) => m.id !== selected?.id);
                  if (selected && other) setCompareIds([selected.id, other.id]);
                },
              },
              appsItem,
            ]}
            onMenuOpenChange={setMenuOpen}
            placeholder={project ? tProjects('composerPlaceholder') : undefined}
            menuBelow={atHome}
          />
        </div>
        {atHome && home.below}
      </div>
      <DropDraftDialog
        open={costly !== null}
        onClose={() => setCostly(null)}
        onDrop={() => {
          artifacts.dropDrafts(costly!.drafts);
          costly!.go();
        }}
      />
      {artifacts.open && (
        <ArtifactPanel
          {...artifacts.open}
          wide={artifacts.wide}
          draft={artifacts.draft}
          onDraft={artifacts.setDraft}
          onSave={artifacts.saveDraft}
          edits={artifacts.editsFailed ? 'failed' : artifacts.editsLoading ? 'loading' : 'ready'}
          onRetryEdits={artifacts.retryEdits}
          answering={busy}
          sharedFrom={exists ? id : null}
          onVersion={artifacts.setVersion}
          onClose={artifacts.close}
        />
      )}
    </div>
  );
}

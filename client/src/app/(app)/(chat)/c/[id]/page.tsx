import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { SessionGate } from '@/layouts/SessionGate';
import { SyncedChatView } from '@/components/Chat';
import { getConversation } from '@/requests/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('chat') };
}

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getConversation(id);
  // A 401 is an expired access token, not a missing chat: hand it to the SessionGate
  // (refresh, then re-render) exactly like the (app) layout does. Only a 404 is "gone".
  if (result.status === 'unauthenticated') return <SessionGate />;
  if (result.status === 'gone') notFound();
  return (
    <SyncedChatView
      key={id}
      id={id}
      initialMessages={result.messages}
      initialOlderCursor={result.olderCursor}
      initialTitle={result.conversation.title}
      isNew={false}
      project={result.project}
      initialPluginsOff={result.pluginsOff}
      initialWebSearch={result.webSearch}
    />
  );
}

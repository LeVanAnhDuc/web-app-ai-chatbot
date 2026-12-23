'use client';

import { usePathname } from 'next/navigation';
import { useState } from 'react';
import type { ProjectDetail } from '@ai-chatbot/shared';
import { SyncedChatView } from '@/components/chat/synced-chat-view';
import { useNewChatNonce } from '@/lib/new-chat';
import { useChatHandOver } from '@/lib/use-chat-hand-over';
import { DefaultModelCard } from './default-model-card';
import { DocumentsCard } from './documents-card';
import { InstructionsCard } from './instructions-card';
import { ProjectConversations } from './project-conversations';
import { ProjectHeader } from './project-header';

/**
 * The project page around the composer of a new chat. The first message turns it into that
 * chat in place, under /c/<id>, as `/` does, so the stream is never cut.
 */
export function ProjectChat({ project }: { project: ProjectDetail }) {
  useChatHandOver();
  const nonce = useNewChatNonce();
  // Coming back to this URL from the chat that started here (back, or the link in the top
  // bar) finds this same component, still showing that chat: every arrival starts over.
  const here = usePathname() === `/projects/${project.id}`;
  const [wasHere, setWasHere] = useState(here);
  const [visit, setVisit] = useState(0);
  if (here !== wasHere) {
    setWasHere(here);
    if (here) setVisit(visit + 1);
  }
  return <FreshChat key={`${visit}-${nonce}`} project={project} />;
}

function FreshChat({ project }: { project: ProjectDetail }) {
  const [id] = useState(() => crypto.randomUUID());
  return (
    <SyncedChatView
      id={id}
      initialMessages={[]}
      initialOlderCursor={null}
      initialTitle={null}
      isNew
      project={project}
      home={{
        above: <ProjectHeader project={project} />,
        below: (
          <>
            <ProjectConversations projectId={project.id} />
            <div className="mt-6 min-w-0 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:mt-0">
              <InstructionsCard project={project} />
              <DocumentsCard project={project} />
              <DefaultModelCard project={project} />
            </div>
          </>
        ),
      }}
    />
  );
}

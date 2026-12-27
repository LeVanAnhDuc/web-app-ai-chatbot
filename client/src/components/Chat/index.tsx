'use client';

import type { ProjectRef } from '@ai-chatbot/shared';
import { useConversationSync } from '@/hooks/useConversations';
import { useMarkOpenProject } from '@/hooks/useOpenProject';
import { useProject } from '@/hooks/useProjects';
import { ChatView, type ChatViewProps } from './mains/ChatView';

/**
 * ChatView wired to the conversation lists and to its project. A client component so server
 * pages can render it.
 */
export function SyncedChatView({
  project = null,
  ...props
}: Omit<ChatViewProps, 'onConversationActivity' | 'onStreamEnd' | 'project'> & {
  project?: ProjectRef | null;
}) {
  const projectId = project?.id ?? null;
  const sync = useConversationSync(projectId);
  // The page only knows the name; the default model comes with the project itself.
  const detail = useProject(projectId).data;
  useMarkOpenProject(projectId);
  return (
    <ChatView
      {...props}
      {...sync}
      project={
        project && {
          id: project.id,
          name: detail?.name ?? project.name,
          defaultModelId: detail?.defaultModelId ?? null,
        }
      }
    />
  );
}

export { SharedChat } from './mains/SharedChat';
export { SharedPage } from './mains/SharedPage';

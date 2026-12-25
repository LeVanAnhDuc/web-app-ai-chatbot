'use client';

import { Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import type { ProjectDetail } from '@ai-chatbot/shared';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useProjectActions } from '@/hooks/useProjects';
import { DeleteProjectDialog } from '../../components/DeleteProjectDialog';
import { ProjectDialog } from '@/components/ProjectDialog';
import { useDialog } from '@/hooks/useDialog';

export function ProjectHeader({ project }: { project: ProjectDetail }) {
  const t = useTranslations('projects');
  const actions = useProjectActions();
  const dialog = useDialog<'edit' | 'delete'>();
  const menu = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold break-words">{project.name}</h1>
        {project.description && (
          <p className="text-muted-foreground text-sm break-words">{project.description}</p>
        )}
      </div>
      {/* Not modal, as in the conversation menu: its items open dialogs. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          ref={menu}
          aria-label={t('menu')}
          className="hover:bg-accent focus-visible:outline-ring inline-flex size-11 shrink-0 items-center justify-center rounded-sm transition-colors duration-150 focus-visible:outline-2"
        >
          <Ellipsis aria-hidden="true" className="size-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="bottom" align="end">
          <DropdownMenuItem onSelect={() => dialog.open('edit', menu.current)}>
            <Pencil aria-hidden="true" />
            {t('edit')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              // The dialog names how much is lost: count again, chats may have been added.
              actions.refresh(project.id);
              dialog.open('delete', menu.current);
            }}
          >
            <Trash2 aria-hidden="true" />
            {t('delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog.shown === 'edit' && (
        <ProjectDialog
          project={project}
          onSubmit={(draft) => actions.save(project.id, draft)}
          onClose={dialog.close}
        />
      )}
      {dialog.shown === 'delete' && (
        <DeleteProjectDialog project={project} onClose={dialog.close} />
      )}
    </div>
  );
}

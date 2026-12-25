import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { ProjectSummary } from '@ai-chatbot/shared';

export function ProjectGrid({ projects }: { projects: ProjectSummary[] }) {
  const t = useTranslations('projects');
  return (
    <ul className="mt-5 grid gap-3 min-[700px]:grid-cols-2">
      {projects.map((project) => (
        <li key={project.id} className="min-w-0">
          <Link
            href={`/projects/${project.id}`}
            className="border-border bg-surface hover:bg-ghost-hover focus-visible:outline-ring block h-full rounded-md border p-4 transition-colors duration-150 focus-visible:outline-2"
          >
            <span className="block truncate leading-6 font-semibold">{project.name}</span>
            <span className="text-muted-foreground mt-1 line-clamp-2 min-h-10 text-sm break-words">
              {project.description}
            </span>
            <span className="text-muted-foreground mt-3 block text-xs">
              {t('counts', {
                conversations: project.conversationCount,
                documents: project.documentCount,
              })}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ProjectsView } from '@/components/projects/projects-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('projects') };
}

export default function ProjectsPage() {
  return <ProjectsView />;
}

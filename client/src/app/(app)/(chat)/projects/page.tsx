import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ProjectsView } from '@/views/Projects';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('projects') };
}

export default function ProjectsPage() {
  return <ProjectsView />;
}

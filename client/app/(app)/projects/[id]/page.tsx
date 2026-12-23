import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ProjectView } from '@/components/projects/project-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return { title: t('projects') };
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectView key={id} id={id} />;
}

'use client';

import { useMemo, useState } from 'react';
import type { SharedContent } from '@ai-chatbot/shared';
import { ArtifactView } from '../../components/ArtifactView';
import { FIRST_SCREEN } from '../../components/DevicePreview';
import type { Artifact } from '../../libs/artifacts';

type Page = Extract<SharedContent, { kind: 'page' }>;

/** One page behind a link, in the same closed frame as in the app (ADR-0024). */
export function SharedPage({ shared: { title, page } }: { shared: Page }) {
  const [screen, setScreen] = useState(FIRST_SCREEN);
  const artifact = useMemo<Artifact>(
    () => ({
      key: 'shared',
      kind: page.kind,
      title,
      versions: [{ code: page.code, closed: true, messageId: '' }],
    }),
    [page, title],
  );
  return (
    <ArtifactView
      artifact={artifact}
      version={0}
      writing={false}
      screen={screen}
      onScreen={setScreen}
    />
  );
}

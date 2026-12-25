'use client';

import { useTranslations } from 'next-intl';
import { PluginPage } from '@/components/PluginPage';
import { PluginSwitch } from '@/components/PluginSwitch';
import { Button } from '@/components/ui/button';
import { useDialog } from '@/hooks/useDialog';
import { usePlugin } from '@/hooks/usePlugins';
import { ApiError } from '@/libs/api';
import { ConnectionPanel } from './components/ConnectionPanel';
import { RemovePluginDialog } from './components/RemovePluginDialog';
import { ToolRuleSelect } from './components/ToolRuleSelect';

/** `/plugins/<id>`: an installed app. */
export function PluginView({ id }: { id: string }) {
  const t = useTranslations('plugins');
  const query = usePlugin(id);
  const dialog = useDialog();
  const plugin = query.data;
  // Also after the app was shown: another tab may have removed it since.
  const gone = query.error instanceof ApiError && query.error.status === 404;
  return (
    <>
      <PluginPage
        backHref="/plugins?tab=installed"
        plugin={plugin}
        custom={plugin?.catalogId === null}
        gone={gone}
        failed={query.isError && !query.isFetching}
        onRetry={() => void query.refetch()}
        action={
          plugin?.supported && (
            <div className="flex items-center gap-1 font-medium">
              <span aria-hidden="true">{t('enable')}</span>
              <PluginSwitch plugin={plugin} />
            </div>
          )
        }
        toolsTitle={plugin?.tools.some((tool) => tool.rule) ? t('toolRights') : undefined}
        toolControl={(tool) =>
          plugin &&
          tool.rule && <ToolRuleSelect pluginId={plugin.id} tool={tool} rule={tool.rule} />
        }
        footer={
          <Button
            type="button"
            variant="ghost"
            className="text-destructive hover:bg-destructive-tint mt-5 -ml-4"
            onClick={(e) => dialog.open('open', e.currentTarget)}
          >
            {t('remove')}
          </Button>
        }
      >
        {plugin && !plugin.supported && (
          <div className="bg-background mt-4 rounded-md px-4 py-3">
            <p className="font-medium">{t('unsupported')}</p>
            <p className="text-muted-foreground">{t('unsupportedHint')}</p>
          </div>
        )}
        {plugin?.supported && plugin.auth === 'oauth' && <ConnectionPanel plugin={plugin} />}
      </PluginPage>
      {dialog.shown && plugin && !gone && (
        <RemovePluginDialog plugin={plugin} onClose={dialog.close} />
      )}
    </>
  );
}

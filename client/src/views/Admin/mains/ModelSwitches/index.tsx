'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { toast } from 'sonner';
import type { ModelSwitch, ProviderId } from '@ai-chatbot/shared';
import { LoadState } from '@/components/LoadState';
import { ProviderDot } from '@/components/ProviderDot';
import { Switch } from '@/components/ui/switch';
import { isAccessLost, useAdminModels, useSwitchModel } from '@/hooks/useAdmin';
import { apiErrorKey } from '@/libs/errorMessage';
import { AccessLost } from '../../components/AccessLost';

const usable = (model: ModelSwitch) => model.hasKey && model.enabled;

/** Every model of the app with a switch that takes it from, or gives it back to, everyone. */
export function ModelSwitches() {
  const t = useTranslations('admin');
  const tProviders = useTranslations('providers');
  const id = useId();
  const query = useAdminModels();
  if (isAccessLost(query.error)) return <AccessLost />;
  const models = query.data;
  if (models === undefined) {
    return (
      <LoadState
        failed={query.isError && !query.isFetching}
        message={t('modelsLoadFailed')}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const count = models.filter(usable).length;
  const providers = [...new Set<ProviderId>(models.map((m) => m.provider))];
  return (
    <>
      <p className="text-muted-foreground mb-5 max-w-[72ch] text-sm">
        <span className="text-foreground font-medium">
          {t('modelsUsable', { count, total: models.length })}
        </span>{' '}
        {t('modelsHint')}
      </p>
      <div className="grid items-start gap-5 min-[1100px]:grid-cols-2 min-[1100px]:gap-6">
        {providers.map((provider) => (
          <section key={provider} aria-labelledby={`${id}-${provider}`}>
            <h2 id={`${id}-${provider}`} className="mb-2.5 text-sm font-semibold">
              {tProviders(provider)}
            </h2>
            <ul className="border-border bg-surface divide-border divide-y rounded-md border">
              {models
                .filter((m) => m.provider === provider)
                .map((model) => (
                  <Row key={model.modelId} model={model} last={count === 1 && usable(model)} />
                ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function Row({ model, last }: { model: ModelSwitch; last: boolean }) {
  const t = useTranslations('admin');
  const tAll = useTranslations();
  const switchModel = useSwitchModel();
  const id = useId();
  const { modelId, label, provider, enabled, hasKey } = model;
  const state = !hasKey ? 'modelNoKey' : last ? 'modelLast' : enabled ? 'modelOn' : 'modelOff';

  async function toggle(next: boolean) {
    try {
      await switchModel(modelId, next);
    } catch (err) {
      toast.error(tAll(apiErrorKey(err)));
    }
  }

  return (
    <li className="flex min-h-16 items-center gap-2.5 py-2 pr-2 pl-4">
      <ProviderDot provider={provider} className="size-2.5" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p id={id} className="text-muted-foreground text-xs">
          {t(state)}
        </p>
      </div>
      <Switch
        aria-label={label}
        aria-describedby={id}
        checked={hasKey && enabled}
        disabled={!hasKey || last}
        onCheckedChange={(next) => void toggle(next)}
        className="disabled:cursor-not-allowed disabled:opacity-40"
      />
    </li>
  );
}

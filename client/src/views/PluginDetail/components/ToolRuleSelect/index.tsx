'use client';

import { useTranslations } from 'next-intl';
import { usePackageText } from '@/hooks/usePackageText';
import { toast } from 'sonner';
import type { PluginToolInfo, ToolRule } from '@ai-chatbot/shared';
import { usePluginActions } from '@/hooks/usePlugins';
import { apiErrorKey } from '@/libs/errorMessage';

const LABELS = { auto: 'ruleAuto', ask: 'ruleAsk', block: 'ruleBlock' } as const;

/** Whether the AI may run a tool. A change is saved at once. */
export function ToolRuleSelect({
  pluginId,
  tool,
  rule,
}: {
  pluginId: string;
  tool: PluginToolInfo;
  rule: ToolRule;
}) {
  const t = useTranslations('plugins');
  const say = usePackageText();
  const tAll = useTranslations();
  const { setToolRule } = usePluginActions();

  async function change(next: ToolRule) {
    try {
      await setToolRule(pluginId, tool.name, next);
    } catch (err) {
      toast.error(tAll(apiErrorKey(err)));
    }
  }

  return (
    <select
      aria-label={t('ruleOf', { tool: say(tool.label) })}
      value={rule}
      onChange={(e) => void change(e.target.value as ToolRule)}
      className="border-input bg-surface text-foreground focus-visible:outline-ring h-11 w-[132px] shrink-0 cursor-pointer rounded-md border px-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      {(Object.keys(LABELS) as ToolRule[]).map((option) => (
        <option key={option} value={option}>
          {t(LABELS[option])}
        </option>
      ))}
    </select>
  );
}

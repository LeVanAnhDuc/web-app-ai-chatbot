import type { DynamicToolUIPart } from 'ai';
import type { useTranslations } from 'next-intl';
import { stepInfo } from './answerState';

/** "Notion muốn tạo trang". Only the first letter changes: a label may hold names. */
export function callTitle(t: ReturnType<typeof useTranslations<'chat'>>, call: DynamicToolUIPart) {
  const { plugin, label = call.toolName } = stepInfo(call);
  const action = label.charAt(0).toLocaleLowerCase('vi') + label.slice(1);
  return t('approval.title', { app: plugin ?? t('step.app'), action });
}

import type { DynamicToolUIPart } from 'ai';
import type { useTranslations } from 'next-intl';
import { stepInfo } from './answerState';

/**
 * "Notion muốn tạo trang". Only the first letter changes: a label may hold names. An app added
 * by its address has no words for a tool, only its name: "Kho nội bộ muốn chạy add_item".
 */
export function callTitle(t: ReturnType<typeof useTranslations<'chat'>>, call: DynamicToolUIPart) {
  const { plugin, custom, label = call.toolName } = stepInfo(call);
  const app = plugin ?? t('step.app');
  if (custom) return t('approval.runTitle', { app, tool: label });
  const action = label.charAt(0).toLocaleLowerCase('vi') + label.slice(1);
  return t('approval.title', { app, action });
}

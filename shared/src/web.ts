/** `ToolStepInfo.pluginId` of the built-in web tools, which belong to no app. */
export const WEB_TOOLS_ID = 'web';
export const WEB_SEARCH_TOOL = 'web_search';
export const WEB_READ_TOOL = 'web_read';

export interface WebPage {
  title: string;
  url: string;
}

const isWebUrl = (url: string) => /^https?:\/\/[^\s/]/i.test(url);

/**
 * The pages in the result of a web tool: a title line, right after it `URL: `. What a page
 * itself says may look the same, so this tells where to look and never what to trust.
 */
export function webPages(result: string): WebPage[] {
  const lines = result.split('\n');
  const pages: WebPage[] = [];
  for (const [i, line] of lines.entries()) {
    if (!line.startsWith('URL: ')) continue;
    const url = line.slice(5).trim();
    const title = (lines[i - 1] ?? '').replace(/^(?:Title:|#)\s*/, '').trim();
    if (isWebUrl(url)) pages.push({ title: title || url, url });
  }
  return pages;
}

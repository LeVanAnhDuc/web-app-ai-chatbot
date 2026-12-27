/** Every admin query starts with this. */
export const adminKey = ['admin'] as const;
export const statsKey = [...adminKey, 'stats'] as const;
export const providersKey = [...adminKey, 'providers'] as const;
export const limitsKey = [...adminKey, 'limits'] as const;
export const usersKey = [...adminKey, 'users'] as const;
/** An id may come from the URL in capitals. */
export const accountKey = (id: string) => [...adminKey, 'account', id.toLowerCase()] as const;

/** The sidebar list. As a prefix it also matches the list of every project. */
export const conversationsKey = ['conversations'] as const;
/** The conversations outside every project, or those of one. */
export const conversationListKey = (projectId: string | null) =>
  projectId === null ? conversationsKey : ([...conversationsKey, projectId] as const);

export const instructionsKey = ['instructions'] as const;

/** The list. As a prefix it also matches every project below. */
export const projectsKey = ['projects'] as const;
export const projectKey = (id: string) => [...projectsKey, id] as const;

export const searchKey = (q: string | null) => ['search', q] as const;

export const skillsKey = ['skills'] as const;

export const usageTodayKey = ['usage', 'today'] as const;
export const usageHistoryKey = ['usage', 'history'] as const;

/** As a prefix it matches everything about apps. */
export const pluginsKey = ['plugins'] as const;
export const catalogKey = [...pluginsKey, 'catalog'] as const;
export const installedKey = [...pluginsKey, 'installed'] as const;
export const pluginKey = (id: string) => [...pluginsKey, 'one', id] as const;

export const pageEditsKey = (conversationId: string) => ['page-edits', conversationId] as const;

export const pageDraftsPrefix = ['page-drafts'] as const;
export const pageDraftsKey = (conversationId: string) =>
  [...pageDraftsPrefix, conversationId] as const;

/** The sent files of the account. */
export const storedFilesKey = ['stored-files'] as const;
export const fileVersionsKey = (id: string) => ['file-versions', id] as const;
export const fileTextKey = (id: string) => ['file-text', id] as const;
export const fileContentKey = (id: string) => ['file-content', id] as const;

/** The links of the account that are on. As a prefix it also matches those of one chat. */
export const sharesKey = ['shares'] as const;
export const chatSharesKey = (conversationId: string) => [...sharesKey, conversationId] as const;
export const sharedKey = (token: string) => ['shared', token] as const;

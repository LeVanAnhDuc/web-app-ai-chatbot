'use client';

import { createContext } from 'react';

/**
 * The element inside the top bar that the current page may fill (chat title, and the
 * model picker below 700px). Null until the bar has mounted, or outside the app shell.
 */
export const TopBarSlotContext = createContext<HTMLElement | null>(null);

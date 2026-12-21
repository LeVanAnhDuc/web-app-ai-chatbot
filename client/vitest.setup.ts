import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// `globals: false` disables Testing Library's automatic cleanup, so unmount explicitly.
afterEach(cleanup);

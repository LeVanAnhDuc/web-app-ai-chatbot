import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Day grouping depends on the local time zone; pin it so tests do not depend on the machine.
process.env.TZ = 'Asia/Ho_Chi_Minh';

// `globals: false` disables Testing Library's automatic cleanup, so unmount explicitly.
afterEach(cleanup);

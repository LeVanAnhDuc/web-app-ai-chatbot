import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  // The frame that runs a page an AI wrote is filled from here (srcdoc) and may go nowhere
  // else: an address could carry what the page knows (ADR-0024).
  headers: () =>
    Promise.resolve([
      {
        source: '/:path*',
        headers: [{ key: 'Content-Security-Policy', value: "frame-src 'none'" }],
      },
    ]),
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default withNextIntl(nextConfig);

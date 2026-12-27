import type { Metadata, Viewport } from 'next';
import { Be_Vietnam_Pro, JetBrains_Mono } from 'next/font/google';
import { cookies } from 'next/headers';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { THEME_COOKIE, asTheme } from '@/libs/theme';
import './globals.css';

const beVietnamPro = Be_Vietnam_Pro({
  variable: '--font-be-vietnam-pro',
  subsets: ['vietnamese', 'latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
});

const jetBrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains-mono',
  subsets: ['vietnamese', 'latin'],
  weight: ['400', '600'],
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return {
    title: { default: t('title'), template: t('titleTemplate') },
    description: t('description'),
  };
}

const readTheme = async () => asTheme((await cookies()).get(THEME_COOKIE)?.value);

/** The browser's own bars, in the background colour of the page (MASTER). */
export async function generateViewport(): Promise<Viewport> {
  const theme = await readTheme();
  if (theme !== 'system') return { themeColor: theme === 'dark' ? '#14171c' : '#f5f6f8' };
  return {
    themeColor: [
      { media: '(prefers-color-scheme: light)', color: '#f5f6f8' },
      { media: '(prefers-color-scheme: dark)', color: '#14171c' },
    ],
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const messages = await getMessages();
  return (
    <html
      lang="vi"
      data-theme={await readTheme()}
      className={`${beVietnamPro.variable} ${jetBrainsMono.variable}`}
    >
      <body className="min-h-dvh">
        <NextIntlClientProvider locale="vi" messages={messages}>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

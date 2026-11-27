import type { Metadata, Viewport } from 'next';
import { Noto_Nastaliq_Urdu, Plus_Jakarta_Sans } from 'next/font/google';
import { SiteHeader } from '@/components/layout/site-header';
import { Providers } from './providers';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-jakarta' });
const nastaliq = Noto_Nastaliq_Urdu({
  subsets: ['arabic'],
  weight: ['400', '700'],
  variable: '--font-nastaliq',
});

export const metadata: Metadata = {
  title: { default: 'Dastras · Get local jobs done', template: '%s · Dastras' },
  description:
    'Post a task, get offers from local Taskers across Pakistan, and pay through a Protected Payment that is released only when the job is done.',
};

export const viewport: Viewport = { themeColor: '#1b365d', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" className={`${jakarta.variable} ${nastaliq.variable}`}>
      <body className="min-h-dvh antialiased">
        <Providers>
          <SiteHeader />
          <main>{children}</main>
        </Providers>
      </body>
    </html>
  );
}

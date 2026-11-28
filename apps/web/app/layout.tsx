import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Mono, Literata } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const literata = Literata({ subsets: ['latin', 'latin-ext'], variable: '--font-text', display: 'swap', axes: ['opsz'] });
const plexMono = IBM_Plex_Mono({ subsets: ['latin', 'latin-ext'], weight: ['400', '500'], variable: '--font-code', display: 'swap' });

export const metadata: Metadata = {
  title: 'ContractReaper',
  description: 'Finds the money your API loses when requests race, shrinks it to a repro, and hands Kiro a bugfix spec.',
};

export const viewport: Viewport = { themeColor: '#1e2a42' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${literata.variable} ${plexMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}

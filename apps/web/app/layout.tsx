import type { Metadata, Viewport } from 'next';
import { fontVariables } from './fonts';
import type { ReactNode } from 'react';
import './globals.css';


export const metadata: Metadata = {
  title: 'ContractReaper',
  description: 'Finds the money your API loses when requests race, shrinks it to a repro, and hands Kiro a bugfix spec.',
};

export const viewport: Viewport = { themeColor: '#12161c' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body>{children}</body>
    </html>
  );
}

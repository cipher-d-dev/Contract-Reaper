import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { RunResponse } from '@contractreaper/contracts';
import project from '../../../fixtures/project.json';
import vulnerable from '../../../fixtures/run-vulnerable.json';
import { Shell } from '@/components/Shell';
import { ReaperProvider, type Story } from '@/components/state';
import { fontVariables } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: 'ContractReaper',
  description: 'Finds the money your API loses when requests race, shrinks it to a repro, and hands Kiro a bugfix spec.',
};

export const viewport: Viewport = { themeColor: '#12161c' };

// The overview tells a real failure the engine found in the bundled Wallet
// API (fixtures/run-vulnerable.json). Every number on it comes from there.
const run = RunResponse.parse(vulnerable).run;
const result = run.results.find((r) => r.invariantId === 'inv_nonneg_withdraw');
if (!result?.failure) throw new Error('fixtures/run-vulnerable.json has no withdraw failure; run `bun run fixtures`.');
const story: Story = { run, result, failure: result.failure, wallets: project.fixture.wallets };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body>
        <ReaperProvider story={story}>
          <Shell>{children}</Shell>
        </ReaperProvider>
      </body>
    </html>
  );
}

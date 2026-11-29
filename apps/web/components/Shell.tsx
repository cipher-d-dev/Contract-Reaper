'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { bySeverity, targetLabel } from '@/lib/story';
import { useReaper } from './state';
import { Icon, Logo, SearchBox } from './ui';

const REPO = 'https://github.com/codewithemmax/Contract-Reaper';

/** Where "Fix" goes: the selected failure, the worst one in the last run, or the story's. */
function useFixHref(): string {
  const { selected, run, terms, story } = useReaper();
  if (selected) return `/fix/${encodeURIComponent(selected)}`;
  if (run.state === 'ready') {
    const worst = [...run.data.run.results].sort(bySeverity(terms)).find((r) => r.failure);
    if (worst?.failure) return `/fix/${encodeURIComponent(worst.failure.id)}`;
  }
  return `/fix/${encodeURIComponent(story.failure.id)}`;
}

function useSteps() {
  const { terms, run, fixed, analysis } = useReaper();
  const pending = terms.filter((t) => t.status === 'candidate').length;
  return {
    pending,
    counted: analysis.state === 'ready',
    approveDone: terms.some((t) => t.status === 'approved'),
    raceDone: run.state === 'ready',
    fixDone: fixed.size > 0,
  };
}

function Sidebar() {
  const path = usePathname();
  const fixHref = useFixHref();
  const { target, seed, project } = useReaper();
  const steps = useSteps();
  const name = project.state === 'ready' && project.data.mode === 'local' ? 'local project' : 'sample wallet API';
  const current = (prefix: string) => ((prefix === '/' ? path === '/' : path.startsWith(prefix)) ? 'page' : undefined);

  return (
    <aside className="sidebar">
      <Link href="/" className="brand">
        <Logo />
        ContractReaper
      </Link>
      <nav aria-label="Main" className="sidebar__nav">
        <Link href="/" className="navitem" aria-current={current('/')}>
          <Icon name="grid" />
          Overview
        </Link>
        <Link href="/approve" className="navitem" aria-current={current('/approve')}>
          <Icon name="check" />
          <span className="navitem__label">
            {steps.approveDone && '✓ '}1 Approve rules
          </span>
          {steps.counted && <span className="navitem__badge">{steps.pending} pending</span>}
        </Link>
        <Link href="/race" className="navitem" aria-current={current('/race')}>
          <Icon name="race" />
          <span className="navitem__label">{steps.raceDone && '✓ '}2 Race</span>
        </Link>
        <Link href={fixHref} className="navitem" aria-current={current('/fix')}>
          <Icon name="wrench" />
          <span className="navitem__label">{steps.fixDone && '✓ '}3 Fix</span>
        </Link>
        <div className="sidebar__rule" role="separator" />
        <Link href={`${fixHref}#spec`} className="navitem">
          <Icon name="doc" />
          Bugfix spec
        </Link>
        <a href={REPO} className="navitem">
          <Icon name="book" />
          Docs
        </a>
      </nav>
      <div className="sidebar__foot">
        <div>
          {name} · {targetLabel(target)}
        </div>
        <div>seed {seed}</div>
      </div>
    </aside>
  );
}

function MobileBar() {
  const path = usePathname();
  const fixHref = useFixHref();
  const { seed } = useReaper();
  const steps = useSteps();
  const items = [
    { href: '/', label: 'Overview', on: path === '/' },
    { href: '/approve', label: `${steps.approveDone ? '✓ ' : ''}1 Approve`, on: path.startsWith('/approve') },
    { href: '/race', label: `${steps.raceDone ? '✓ ' : ''}2 Race`, on: path.startsWith('/race') },
    { href: fixHref, label: `${steps.fixDone ? '✓ ' : ''}3 Fix`, on: path.startsWith('/fix') },
  ];
  return (
    <header className="mobilebar">
      <div className="mobilebar__top">
        <Link href="/" className="brand" style={{ padding: 0 }}>
          <Logo />
          ContractReaper
        </Link>
        <span className="mobilebar__seed">seed {seed}</span>
      </div>
      <nav aria-label="Steps" className="mobilebar__steps">
        {items.map((i) => (
          <Link key={i.label} href={i.href} className="steppill" aria-current={i.on ? 'page' : undefined}>
            {i.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

/** The glass bar over every desktop screen: target switch, search, seed, and the screen's main action. */
export function TopBar({ action, searchPlaceholder = 'Search rules, failures, seeds…' }: { action?: ReactNode; searchPlaceholder?: string }) {
  const { target, setTarget, run, query, setQuery, seed, local, waking } = useReaper();
  const running = run.state === 'loading';
  return (
    <>
      <header className="topbar">
        {local ? (
          <span className="chip">local project</span>
        ) : (
          <div role="group" aria-label="Target API" className="switch">
            <button type="button" aria-pressed={target === 'sandbox:vulnerable'} onClick={() => setTarget('sandbox:vulnerable')} disabled={running}>
              Buggy API
            </button>
            <button type="button" aria-pressed={target === 'sandbox:patched'} onClick={() => setTarget('sandbox:patched')} disabled={running}>
              Fixed API
            </button>
          </div>
        )}
        <div className="topbar__right">
          <SearchBox value={query} onChange={setQuery} placeholder={searchPlaceholder} label="Search" className="search--top" />
          <span className="chip">seed {seed}</span>
          {action}
        </div>
      </header>
      {waking && (
        <p className="waking" role="status">
          Waking the server. The hosted demo sleeps when nobody uses it.
        </p>
      )}
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="app">
      <Sidebar />
      <MobileBar />
      <div className="main">{children}</div>
    </div>
  );
}

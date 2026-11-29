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

/** The step number, or a tick once the step is done. Same width either way, so labels don't jump. */
function StepMark({ n, done }: { n: number; done: boolean }) {
  return (
    <span className="stepmark">
      {done ? '✓' : n}
      {done && <span className="sr-only"> (done)</span>}
    </span>
  );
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
          <span className="navitem__label">Overview</span>
        </Link>
        <Link href="/approve" className="navitem" aria-current={current('/approve')}>
          <Icon name="check" />
          <span className="navitem__label">
            <StepMark n={1} done={steps.approveDone} /> Approve rules
          </span>
          {steps.counted && (
            <span className="navitem__badge" title={`${steps.pending} pending`}>
              {steps.pending}
              <span className="sr-only"> pending</span>
            </span>
          )}
        </Link>
        <Link href="/race" className="navitem" aria-current={current('/race')}>
          <Icon name="race" />
          <span className="navitem__label">
            <StepMark n={2} done={steps.raceDone} /> Race
          </span>
        </Link>
        <Link href={fixHref} className="navitem" aria-current={current('/fix')}>
          <Icon name="wrench" />
          <span className="navitem__label">
            <StepMark n={3} done={steps.fixDone} /> Fix
          </span>
        </Link>
        <div className="sidebar__rule" role="separator" />
        <Link href={`${fixHref}#spec`} className="navitem">
          <Icon name="doc" />
          <span className="navitem__label">Bugfix spec</span>
        </Link>
        <a href={REPO} className="navitem">
          <Icon name="book" />
          <span className="navitem__label">Docs</span>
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
    { href: '/approve', label: `${steps.approveDone ? '✓' : '1'} Approve`, on: path.startsWith('/approve') },
    { href: '/race', label: `${steps.raceDone ? '✓' : '2'} Race`, on: path.startsWith('/race') },
    { href: fixHref, label: `${steps.fixDone ? '✓' : '3'} Fix`, on: path.startsWith('/fix') },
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

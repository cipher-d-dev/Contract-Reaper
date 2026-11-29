import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatKobo } from '@contractreaper/contracts';

type IconName = 'grid' | 'check' | 'race' | 'wrench' | 'doc' | 'book' | 'search' | 'calendar' | 'wallet' | 'up' | 'warn' | 'replay' | 'download' | 'copy' | 'open' | 'chevron-right' | 'chevron-left' | 'impact';

const PATHS: Record<IconName, ReactNode> = {
  grid: (
    <>
      <rect x="2" y="2" width="5" height="5" />
      <rect x="9" y="2" width="5" height="5" />
      <rect x="2" y="9" width="5" height="5" />
      <rect x="9" y="9" width="5" height="5" />
    </>
  ),
  check: (
    <>
      <rect x="2" y="2" width="12" height="12" />
      <path d="M5 8l2 2 4-4" />
    </>
  ),
  race: <path d="M2 4h9M2 8h12M2 12h7" />,
  wrench: <path d="M10 2a4 4 0 00-3.6 5.7L2 12v2h2l4.3-4.4A4 4 0 1010 2z" />,
  doc: (
    <>
      <path d="M4 2h6l3 3v9H4z" />
      <path d="M10 2v3h3" />
    </>
  ),
  book: <path d="M2 3h5v11H2zM9 3h5v11H9z" />,
  search: (
    <>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" />
    </>
  ),
  calendar: (
    <>
      <rect x="2" y="3" width="12" height="11" rx="2" />
      <path d="M2 6h12M5 1.5v3M11 1.5v3" />
    </>
  ),
  wallet: (
    <>
      <rect x="2" y="4" width="12" height="9" rx="1.5" />
      <path d="M2 7h12M10.5 10h1.5" />
    </>
  ),
  up: <path d="M8 13V3M4 7l4-4 4 4" />,
  warn: (
    <>
      <path d="M8 6v3M8 11.5h.01" />
      <path d="M6.9 2.6L1.6 12a1.3 1.3 0 001.1 2h10.6a1.3 1.3 0 001.1-2L9.1 2.6a1.3 1.3 0 00-2.2 0z" />
    </>
  ),
  replay: <path d="M2.7 8a5.3 5.3 0 109.3-3.5M12 2v2.7H9.3" />,
  download: <path d="M8 2v8M4.5 6.5L8 10l3.5-3.5M3 13h10" />,
  copy: (
    <>
      <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" />
      <path d="M3 10.5V3.5A1 1 0 014 2.5h6.5" />
    </>
  ),
  open: <path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5M11.5 9.5v3.5h-9v-9H6" />,
  'chevron-right': <path d="M6 3.5L10.5 8 6 12.5" />,
  'chevron-left': <path d="M10 3.5L5.5 8 10 12.5" />,
  impact: (
    <>
      <path d="M2 12l4-4 3 3 5-6" />
      <path d="M10 5h4v4" />
    </>
  ),
};

export function Icon({ name, size = 16, color = 'currentColor', strokeWidth = 1.5 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

export function Logo({ size = 20, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
      <path d="M5 21 L15 4" />
      <path d="M15 4 C19 5 21 8 21 11 C17 9 14 9 11 10" />
    </svg>
  );
}

export type BadgeKind = 'broken' | 'held' | 'pending' | 'approved' | 'rejected' | 'racing' | 'error';

const BADGE_TEXT: Record<BadgeKind, string> = {
  broken: '✝ BROKEN',
  held: '✓ HELD',
  pending: 'PENDING',
  approved: '✓ APPROVED',
  rejected: 'REJECTED',
  racing: 'RACING',
  error: 'ERROR',
};

export function Badge({ kind, children }: { kind: BadgeKind; children?: ReactNode }) {
  return <span className={`badge badge--${kind}`}>{children ?? BADGE_TEXT[kind]}</span>;
}

/** Navigation between screens: a green outline pill with a chevron and a word. */
export function NavPill({
  href,
  children,
  back = false,
  block = false,
  small = false,
}: {
  href: string;
  children: ReactNode;
  back?: boolean;
  block?: boolean;
  small?: boolean;
}) {
  const cls = `pill${back ? ' pill--back' : ''}${block ? ' pill--block' : ''}${small ? ' pill--sm' : ''}`;
  return (
    <Link href={href} className={cls}>
      {back && <Icon name="chevron-left" size={18} color="var(--go-border)" strokeWidth={2} />}
      {children}
      {!back && <Icon name="chevron-right" size={18} color="var(--go-border)" strokeWidth={2} />}
    </Link>
  );
}

/** Previous and next, as pills. Buttons, for in-page stepping. */
export function StepPill({ dir, onClick, disabled, children }: { dir: 'prev' | 'next'; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" className={`pill${dir === 'prev' ? ' pill--back' : ''}`} onClick={onClick} disabled={disabled}>
      {dir === 'prev' && <Icon name="chevron-left" size={18} color={disabled ? 'var(--rule-strong)' : 'var(--go-border)'} strokeWidth={2} />}
      {children}
      {dir === 'next' && <Icon name="chevron-right" size={18} color={disabled ? 'var(--rule-strong)' : 'var(--go-border)'} strokeWidth={2} />}
    </button>
  );
}

/** Naira from kobo, in Montserrat with tabular figures. Red when it's where money went wrong. */
export function Money({ kobo, bad = false, total = false, text, className = '' }: { kobo: number; bad?: boolean; total?: boolean; text?: string; className?: string }) {
  return <span className={`money${bad ? ' money--bad' : ''}${total ? ' money--total' : ''} ${className}`.trim()}>{text ?? formatKobo(kobo)}</span>;
}

export function SearchBox({ value, onChange, placeholder, label, className = '' }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; className?: string }) {
  return (
    <label className={`search ${className}`.trim()}>
      <Icon name="search" color="var(--ink-3)" />
      <span className="sr-only">{label}</span>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  );
}

export function ProblemNote({ message, next, children }: { message: string; next?: string; children?: ReactNode }) {
  return (
    <div className="tint-red problem" role="alert">
      <p>{message}</p>
      {next && <p>{next}</p>}
      {children}
    </div>
  );
}

/** Lower-case "matches the search" across any of the given strings. */
export function matches(query: string, ...fields: Array<string | undefined>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => f?.toLowerCase().includes(q));
}

'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Evidence, Invariant } from '@contractreaper/contracts';
import { DEFAULT_CASES } from '@/lib/story';
import { TopBar } from './Shell';
import { useReaper } from './state';
import { Badge, Icon, ProblemNote, matches, type BadgeKind } from './ui';

const KIND_NOTE: Record<Evidence['kind'], string> = {
  non_negative_field: 'The spec says a balance can’t go below zero.',
  idempotency_header: 'The spec accepts an Idempotency-Key, so a retry must not repeat the effect.',
  transfer_shape: 'Money moves from one wallet to another here, so the total must not change.',
  check_then_act: 'The code checks, waits, then writes. Another request can slip in between.',
  multi_write_no_tx: 'Two writes with no transaction around them.',
};

/** The line in a snippet that carries the evidence. */
const KEY_LINE: Record<Evidence['kind'], RegExp> = {
  non_negative_field: /minimum/,
  idempotency_header: /Idempotency-Key/,
  transfer_shape: /required/,
  check_then_act: /\bif\b/,
  multi_write_no_tx: /await/,
};

const statusBadge = (t: Invariant): BadgeKind => (t.status === 'approved' ? 'approved' : t.status === 'rejected' ? 'rejected' : 'pending');

function loadText(t: Invariant, long = false): string {
  if (t.family === 'non_negative_balance') return long ? `${t.concurrency} requests at once` : `${t.concurrency} at once`;
  if (t.family === 'idempotency') return long ? `${t.repeats} copies of one request` : `${t.repeats} copies`;
  return '—';
}

function keyIndex(e: Evidence): number {
  const lines = e.snippet.split('\n');
  const i = lines.findIndex((l) => KEY_LINE[e.kind].test(l));
  return i < 0 ? 0 : i;
}

function EvidenceFull({ e }: { e: Evidence }) {
  const k = keyIndex(e);
  return (
    <figure className="evfull">
      <figcaption className="evfull__head">
        <span>{e.file}</span>
        {e.endpoint && <span>{e.endpoint}</span>}
      </figcaption>
      <pre>
        {e.snippet.split('\n').map((l, i) => (
          <span key={i} className={`evfull__line${i === k ? ' mark' : ''}`}>
            <span className="evfull__no" aria-hidden="true">
              {e.line + i}
            </span>
            {l}
            {'\n'}
          </span>
        ))}
      </pre>
    </figure>
  );
}

function Stepper({ term, onDecide }: { term: Invariant; onDecide: (v: number) => void }) {
  if (term.family === 'transfer_conservation') return null;
  const race = term.family === 'non_negative_balance';
  const value = race ? term.concurrency : term.repeats;
  const label = race ? 'requests at once' : 'copies of the request';
  return (
    <div className="stepper" role="group" aria-label={`How many ${label}`}>
      <button type="button" onClick={() => onDecide(Math.max(2, value - 1))} disabled={value <= 2} aria-label="Fewer">
        −
      </button>
      <output aria-live="polite">
        {value} {label}
      </output>
      <button type="button" onClick={() => onDecide(Math.min(8, value + 1))} disabled={value >= 8} aria-label="More">
        +
      </button>
    </div>
  );
}

function RuleRow({ term, open, onToggle }: { term: Invariant; open: boolean; onToggle: () => void }) {
  const { analysis, decide } = useReaper();
  const evidence = analysis.state === 'ready' ? analysis.data.evidence.filter((e) => term.evidenceIds.includes(e.id)) : [];
  const notes = [...new Set(evidence.map((e) => KIND_NOTE[e.kind]))];
  const set = (v: number) => decide(term.id, { status: term.status, ...(term.family === 'non_negative_balance' ? { concurrency: v } : { repeats: v }) });
  const bodyId = `rule-${term.id}`;

  return (
    <li className={`rule rule--${term.status}`}>
      <div className="rule__head">
        <button type="button" className="rule__toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span className="rule__chev" aria-hidden="true">
            <Icon name="chevron-right" size={16} strokeWidth={2} />
          </span>
          <span className="rule__text">
            <span className="rule__title">{term.title}</span>
            <span className="rule__meta">
              <span className="mono">{term.endpoint}</span>
              <span>{term.confidence === 'high' ? 'Strong evidence' : 'Some evidence'}</span>
              {term.family !== 'transfer_conservation' && <span>{loadText(term, true)}</span>}
            </span>
          </span>
        </button>
        <div className="rule__actions">
          {term.status === 'candidate' ? (
            <>
              <button type="button" className="btn btn--primary btn--sm" onClick={() => decide(term.id, { status: 'approved' })} aria-label={`Approve ${term.title}`}>
                Approve
              </button>
              <button type="button" className="btn btn--text" onClick={() => decide(term.id, { status: 'rejected' })} aria-label={`Reject ${term.title}`}>
                Reject
              </button>
            </>
          ) : (
            <>
              <Badge kind={statusBadge(term)} />
              <button type="button" className="btn btn--text" onClick={() => decide(term.id, { status: 'candidate' })} aria-label={`Undo: move ${term.title} back to pending`}>
                Undo
              </button>
            </>
          )}
        </div>
      </div>
      {open && (
        <div id={bodyId} className="rule__body">
          <p className="rule__plain">{term.plainEnglish}</p>
          {notes.length > 0 && <p className="note">{notes.join(' ')}</p>}
          {evidence.map((e) => (
            <EvidenceFull key={e.id} e={e} />
          ))}
          {term.family !== 'transfer_conservation' && <Stepper term={term} onDecide={set} />}
        </div>
      )}
    </li>
  );
}

export function Approve() {
  const router = useRouter();
  const { terms, analysis, analyse, approved, decide, startRun, run, query, burst, setBurst, local } = useReaper();
  const evidence = analysis.state === 'ready' ? analysis.data.evidence : [];
  const [open, setOpen] = useState<Set<string>>(new Set());
  const opened = useRef(false);

  // Open the first pending rule once, so the evidence is one glance away.
  useEffect(() => {
    if (opened.current || terms.length === 0) return;
    opened.current = true;
    const first = terms.find((t) => t.status === 'candidate') ?? terms[0];
    if (first) setOpen(new Set([first.id]));
  }, [terms]);

  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows = terms.filter((t) => {
    const files = evidence.filter((e) => t.evidenceIds.includes(e.id)).map((e) => e.file);
    return matches(query, t.title, t.id, t.endpoint, t.plainEnglish, ...files);
  });
  const strongPending = terms.filter((t) => t.status === 'candidate' && t.confidence === 'high');
  const pending = terms.filter((t) => t.status === 'candidate').length;
  const running = run.state === 'loading';

  const race = () => {
    startRun();
    router.push('/race');
  };
  const raceLabel = `Race ${approved.length} approved ${approved.length === 1 ? 'rule' : 'rules'}`;
  const raceButton = (
    <button type="button" className="btn btn--danger btn--lift" onClick={race} disabled={approved.length === 0 || running}>
      {raceLabel}
    </button>
  );

  return (
    <>
      <TopBar action={raceButton} searchPlaceholder="Search by rule, endpoint or file…" />
      <main className="page page--approve" style={{ gap: 16 }}>
        <div className="titlerow">
          <div>
            <h1 className="h1">Approve rules</h1>
            {analysis.state === 'ready' && (
              <p className="body2 approve__lede">
                {approved.length} of {terms.length} approved{pending > 0 ? `, ${pending} waiting for you` : ''}. Only approved rules are raced.{' '}
                {local ? 'Approvals are saved in .contractreaper/.' : 'Your approvals stay in this browser.'}
              </p>
            )}
          </div>
          {strongPending.length > 0 && (
            <button type="button" className="btn btn--primary btn--lift" onClick={() => strongPending.forEach((t) => decide(t.id, { status: 'approved' }))}>
              Approve the {strongPending.length} with strong evidence
            </button>
          )}
        </div>

        {analysis.state === 'error' && (
          <ProblemNote message={analysis.error.message} next={analysis.error.next}>
            <button type="button" className="btn" style={{ marginTop: 12 }} onClick={analyse}>
              Read the OpenAPI file again
            </button>
          </ProblemNote>
        )}
        {(analysis.state === 'loading' || analysis.state === 'idle') && <p className="note">Reading the OpenAPI file and proposing rules…</p>}

        {analysis.state === 'ready' && (
          <>
            <ol className="glass glass--clip rules" aria-label="Rules found in the OpenAPI file">
              {rows.map((t) => (
                <RuleRow key={t.id} term={t} open={open.has(t.id)} onToggle={() => toggle(t.id)} />
              ))}
              {rows.length === 0 && <li className="rule rule--empty note">No rules match “{query}”.</li>}
            </ol>

            <div className="glass racebar">
              <label className="racebar__burst">
                <input type="checkbox" checked={burst} onChange={(e) => setBurst(e.target.checked)} disabled={running} />
                <span>
                  Also fire real HTTP bursts
                  <span className="note"> Slower. Shows how often it happens for real; never decides pass or fail.</span>
                </span>
              </label>
              <span className="racebar__go">
                {approved.length === 0 && <span className="note">Approve at least one rule to race.</span>}
                {raceButton}
              </span>
            </div>
            <p className="note">
              {DEFAULT_CASES} cases per rule. The Kiro agent can run approved rules but can’t approve them.
            </p>
          </>
        )}
      </main>
    </>
  );
}

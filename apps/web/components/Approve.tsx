'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Evidence, Invariant } from '@contractreaper/contracts';
import { DEFAULT_CASES } from '@/lib/story';
import { TopBar } from './Shell';
import { useReaper } from './state';
import { Badge, Icon, ProblemNote, SearchBox, matches, type BadgeKind } from './ui';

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

type Tab = 'candidate' | 'approved' | 'rejected' | 'all';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'candidate', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'all', label: 'All rules' },
];

const statusBadge = (t: Invariant): BadgeKind => (t.status === 'approved' ? 'approved' : t.status === 'rejected' ? 'rejected' : 'pending');
const strength = (t: Invariant) => (t.confidence === 'high' ? 'STRONG' : 'SOME');
const fileName = (path: string) => path.split('/').at(-1) ?? path;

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

/** A 3-line window around the key line, with the key line marked. */
function EvidenceCard({ e, open, onToggle }: { e: Evidence; open: boolean; onToggle: () => void }) {
  const lines = e.snippet.split('\n');
  const k = keyIndex(e);
  const from = Math.max(0, Math.min(k - 1, lines.length - 3));
  return (
    <button type="button" className="evcard" aria-expanded={open} onClick={onToggle} aria-label={`${open ? 'Close' : 'Open'} ${fileName(e.file)} at line ${e.line}`}>
      <pre>
        {lines.slice(from, from + 3).map((l, i) => (
          <span key={i} className={from + i === k ? 'mark' : undefined}>
            {l}
            {'\n'}
          </span>
        ))}
      </pre>
      <span className="evcard__cap">
        <span>
          {fileName(e.file)}:{e.line + k}
        </span>
        <Icon name="open" />
      </span>
    </button>
  );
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

function Details({ term }: { term: Invariant }) {
  const { analysis, decide, target, setTarget, burst, setBurst, local, run } = useReaper();
  const [openEv, setOpenEv] = useState<string | undefined>();
  useEffect(() => setOpenEv(undefined), [term.id]);
  const evidence = analysis.state === 'ready' ? analysis.data.evidence.filter((e) => term.evidenceIds.includes(e.id)) : [];
  const sources = [...new Set(evidence.map((e) => (e.source === 'openapi' ? 'spec' : 'code')))].join(' and ');
  const notes = [...new Set(evidence.map((e) => KIND_NOTE[e.kind]))];
  const shown = evidence.find((e) => e.id === openEv);
  const set = (v: number) => decide(term.id, { status: term.status, ...(term.family === 'non_negative_balance' ? { concurrency: v } : { repeats: v }) });
  const running = run.state === 'loading';

  return (
    <aside aria-label="Rule details" className="glass glass--clip aside detail">
      <div className="panel__head panel__head--rule">
        <h2 className="panel__title">Rule details</h2>
        <Badge kind={statusBadge(term)} />
      </div>
      <div className="section">
        <p className="detail__title">{term.title}</p>
        <p className="detail__plain">{term.plainEnglish}</p>
        <dl className="kv">
          <dt>Rule ID</dt>
          <dd className="mono">{term.id}</dd>
          <dt>Endpoint</dt>
          <dd className="mono">{term.endpoint}</dd>
          <dt>Evidence</dt>
          <dd>
            {term.confidence === 'high' ? 'Strong' : 'Some'}
            {sources && ` · ${sources}`}
          </dd>
          <dt>Load</dt>
          <dd>
            {term.family === 'transfer_conservation' ? 'One transfer at a time, with failures injected' : loadText(term, true)} · {DEFAULT_CASES} cases
          </dd>
        </dl>
      </div>
      <div className="section">
        <p className="detail__title" style={{ fontSize: 14, marginBottom: 10 }}>
          Evidence ({evidence.length})
        </p>
        <div className="evgrid">
          {evidence.map((e) => (
            <EvidenceCard key={e.id} e={e} open={openEv === e.id} onToggle={() => setOpenEv((o) => (o === e.id ? undefined : e.id))} />
          ))}
        </div>
        {shown && <EvidenceFull e={shown} />}
        {notes.length > 0 && (
          <p className="detail__plain" style={{ margin: '12px 0 0' }}>
            {notes.join(' ')}
          </p>
        )}
      </div>
      <div className="section decide">
        <button
          type="button"
          className="btn btn--primary btn--approve btn--lift"
          aria-pressed={term.status === 'approved'}
          onClick={() => decide(term.id, { status: term.status === 'approved' ? 'candidate' : 'approved' })}
        >
          {term.status === 'approved' ? '✓ Approved' : 'Approve'}
        </button>
        <button type="button" className="btn btn--text" onClick={() => decide(term.id, { status: 'rejected' })} disabled={term.status === 'rejected'}>
          Reject
        </button>
        <button type="button" className="btn btn--text" onClick={() => decide(term.id, { status: 'candidate' })} disabled={term.status === 'candidate'}>
          Undo
        </button>
      </div>
      {term.family !== 'transfer_conservation' && (
        <div className="section">
          <Stepper term={term} onDecide={set} />
        </div>
      )}
      <div className="section stack">
        <fieldset className="options">
          <legend className="label">TARGET</legend>
          {local ? (
            <label>
              <input type="radio" checked readOnly />
              Local project
            </label>
          ) : (
            <>
              <label>
                <input type="radio" name="target" checked={target === 'sandbox:vulnerable'} onChange={() => setTarget('sandbox:vulnerable')} disabled={running} />
                Buggy API
              </label>
              <label>
                <input type="radio" name="target" checked={target === 'sandbox:patched'} onChange={() => setTarget('sandbox:patched')} disabled={running} />
                Fixed API
              </label>
            </>
          )}
          <label>
            <input type="checkbox" checked={burst} onChange={(e) => setBurst(e.target.checked)} disabled={running} />
            Burst requests
          </label>
        </fieldset>
        <p className="note">
          {DEFAULT_CASES} cases each. {local ? 'Your approvals are saved in .contractreaper/.' : 'Your approvals stay in this browser.'} The Kiro agent can’t approve rules.
        </p>
      </div>
    </aside>
  );
}

export function Approve() {
  const router = useRouter();
  const { terms, analysis, analyse, approved, decide, startRun, run, query, setQuery } = useReaper();
  const [tab, setTab] = useState<Tab>('all');
  const [endpoint, setEndpoint] = useState('');
  const [weight, setWeight] = useState('');
  const [load, setLoad] = useState('');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [current, setCurrent] = useState<string | undefined>();

  const evidence = analysis.state === 'ready' ? analysis.data.evidence : [];
  const endpoints = useMemo(() => [...new Set(terms.map((t) => t.endpoint))], [terms]);
  const count = (s: Tab) => (s === 'all' ? terms.length : terms.filter((t) => t.status === s).length);

  const rows = terms.filter((t) => {
    if (tab !== 'all' && t.status !== tab) return false;
    if (endpoint && t.endpoint !== endpoint) return false;
    if (weight && t.confidence !== weight) return false;
    if (load && t.family !== load) return false;
    const files = evidence.filter((e) => t.evidenceIds.includes(e.id)).map((e) => e.file);
    return matches(query, t.title, t.id, t.endpoint, t.plainEnglish, ...files);
  });

  const term = terms.find((t) => t.id === current) ?? rows[0] ?? terms[0];
  const toggle = (id: string) =>
    setChecked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allChecked = rows.length > 0 && rows.every((r) => checked.has(r.id));
  const checkedTerms = terms.filter((t) => checked.has(t.id));
  const menu = useRef<HTMLDetailsElement>(null);
  const apply = (status: Invariant['status'], list: Invariant[]) => {
    list.forEach((t) => decide(t.id, { status }));
    setChecked(new Set());
    if (menu.current) menu.current.open = false;
  };
  const strongPending = terms.filter((t) => t.status === 'candidate' && t.confidence === 'high');

  const race = () => {
    startRun();
    router.push('/race');
  };
  const raceLabel = `Race ${approved.length} ${approved.length === 1 ? 'rule' : 'rules'}`;
  const raceButton = (
    <button type="button" className="btn btn--danger btn--lift" onClick={race} disabled={approved.length === 0 || run.state === 'loading'}>
      {raceLabel}
    </button>
  );

  return (
    <>
      <TopBar action={raceButton} searchPlaceholder="Search by rule, endpoint or file…" />
      <main className="page" style={{ gap: 16 }}>
        <div className="titlerow">
          <h1 className="h1">Approve rules</h1>
          <div className="titlerow__actions desktop-only">
            <details className="menu" ref={menu}>
              <summary className="btn">Bulk actions ▾</summary>
              <div className="menu__list" role="group" aria-label="Bulk actions">
                <button type="button" onClick={() => apply('approved', strongPending)} disabled={strongPending.length === 0}>
                  Approve the {strongPending.length} with strong evidence
                </button>
                <button type="button" onClick={() => apply('rejected', checkedTerms)} disabled={checkedTerms.length === 0}>
                  Reject selected ({checkedTerms.length})
                </button>
                <button type="button" onClick={() => apply('candidate', checkedTerms)} disabled={checkedTerms.length === 0}>
                  Move selected back to pending
                </button>
              </div>
            </details>
            <button type="button" className="btn btn--primary btn--approve btn--lift" onClick={() => apply('approved', checkedTerms)} disabled={checkedTerms.length === 0}>
              ✓ Approve selected ({checkedTerms.length})
            </button>
          </div>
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
            <div role="tablist" aria-label="Filter by status" className="tabs">
              {TABS.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="tab" onClick={() => setTab(t.id)}>
                  {t.label}{' '}
                  <span className={`tab__count${t.id === 'candidate' && count(t.id) > 0 ? '' : ' tab__count--plain'}`}>{count(t.id)}</span>
                </button>
              ))}
            </div>

            <div className="row" style={{ gap: 24 }}>
              <section className="grow-main">
                <div className="filters desktop-only">
                  <SearchBox value={query} onChange={setQuery} placeholder="Search by rule, endpoint or file…" label="Search rules" className="search--grow" />
                  <label className="sr-only" htmlFor="f-endpoint">
                    Endpoint
                  </label>
                  <select id="f-endpoint" className="select" value={endpoint} onChange={(e) => setEndpoint(e.target.value)}>
                    <option value="">Endpoint: any</option>
                    {endpoints.map((e) => (
                      <option key={e} value={e}>
                        {e}
                      </option>
                    ))}
                  </select>
                  <label className="sr-only" htmlFor="f-weight">
                    Evidence
                  </label>
                  <select id="f-weight" className="select" value={weight} onChange={(e) => setWeight(e.target.value)}>
                    <option value="">Evidence: any</option>
                    <option value="high">Strong</option>
                    <option value="medium">Some</option>
                  </select>
                  <label className="sr-only" htmlFor="f-load">
                    Load
                  </label>
                  <select id="f-load" className="select" value={load} onChange={(e) => setLoad(e.target.value)}>
                    <option value="">Load: any</option>
                    <option value="non_negative_balance">At once</option>
                    <option value="idempotency">Copies</option>
                    <option value="transfer_conservation">None</option>
                  </select>
                </div>

                <div className="glass glass--clip">
                  <div className="scroll-x table--rules-wrap">
                    <table className="table table--rules">
                      <thead>
                        <tr>
                          <th style={{ width: 44 }}>
                            <input
                              type="checkbox"
                              aria-label="Select all shown rules"
                              checked={allChecked}
                              onChange={() => setChecked(allChecked ? new Set() : new Set(rows.map((r) => r.id)))}
                            />
                          </th>
                          <th>RULE</th>
                          <th>ENDPOINT</th>
                          <th>EVIDENCE</th>
                          <th>LOAD</th>
                          <th>STATUS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((t) => (
                          <tr key={t.id} className={t.id === term?.id ? 'is-selected' : t.status === 'candidate' ? 'is-muted' : undefined} aria-selected={t.id === term?.id}>
                            <td>
                              <input type="checkbox" aria-label={`Select ${t.title}`} checked={checked.has(t.id)} onChange={() => toggle(t.id)} />
                            </td>
                            <td>
                              <button type="button" className="rowbtn" onClick={() => setCurrent(t.id)} aria-pressed={t.id === term?.id}>
                                {t.title}
                              </button>
                            </td>
                            <td className="mono">{t.endpoint}</td>
                            <td>
                              <span className={`badge ${t.confidence === 'high' ? 'badge--weight' : 'badge--weight-some'}`}>
                                {strength(t)} · {t.evidenceIds.length}
                              </span>
                            </td>
                            <td className={`mono${t.family === 'transfer_conservation' ? ' dim' : ''}`} style={{ whiteSpace: 'nowrap' }}>
                              {loadText(t)}
                            </td>
                            <td>
                              <Badge kind={statusBadge(t)} />
                            </td>
                          </tr>
                        ))}
                        {rows.length === 0 && (
                          <tr>
                            <td colSpan={6} className="dim">
                              No rules match.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <ul className="rulecards">
                    {rows.map((t) => (
                      <li key={t.id}>
                        <button type="button" className="rulecard" aria-pressed={t.id === term?.id} onClick={() => setCurrent(t.id)}>
                          <span className="rulecard__top">
                            <span>{t.title}</span>
                            <Badge kind={statusBadge(t)} />
                          </span>
                          <span className="rulecard__meta" style={{ display: 'block' }}>
                            {t.endpoint} · {strength(t)}
                            {t.family !== 'transfer_conservation' && ` · ${loadText(t)}`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="panel__foot">
                    <span>
                      Showing {rows.length === 0 ? 0 : 1}–{rows.length} of {terms.length} rules
                    </span>
                  </div>
                </div>
              </section>
              {term && <Details term={term} />}
            </div>
            <div className="mobile-only" style={{ flexDirection: 'column' }}>
              {raceButton}
            </div>
          </>
        )}
      </main>
    </>
  );
}

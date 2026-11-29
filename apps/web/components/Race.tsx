'use client';
import { useMemo, useState } from 'react';
import { formatKobo, type Failure, type Invariant, type InvariantResult, type RunResponse } from '@contractreaper/contracts';
import { formatElapsed, useCopy, useElapsed } from '@/lib/hooks';
import { DEFAULT_CASES, bySeverity, download, ledgerTotals, moneyImpact, reproLines, shortName, targetLabel } from '@/lib/story';
import { TopBar } from './Shell';
import { useReaper } from './state';
import { Badge, Icon, Logo, Money, NavPill, ProblemNote, SearchBox, matches } from './ui';

function Live() {
  const { approved, runStartedAt, seed, target, project } = useReaper();
  const elapsed = useElapsed(runStartedAt);
  const name = project.state === 'ready' && project.data.mode === 'local' ? 'local project' : 'sample wallet API';
  return (
    <main className="page">
      <div className="row" style={{ gap: 24 }}>
        <section className="grow-main" aria-live="polite" aria-busy="true">
          <div className="titlerow" style={{ alignItems: 'flex-end', marginBottom: 8 }}>
            <h1 className="h1">
              Racing {approved.length} {approved.length === 1 ? 'rule' : 'rules'}…
            </h1>
            <div className="elapsed">
              <div className="label">ELAPSED</div>
              <div className="elapsed__value" aria-hidden="true">
                {formatElapsed(elapsed)}
              </div>
            </div>
          </div>
          <div className="glass glass--clip">
            <div className="racing racing--head label">
              <span>STATUS</span>
              <span>RULE</span>
              <span>PROGRESS</span>
            </div>
            {approved.map((t) => (
              <div key={t.id} className="racing">
                <span>
                  <Badge kind="racing" />
                </span>
                <span className="racing__title">{t.title}</span>
                <span className="racing__progress">
                  <span className="stripes" aria-hidden="true" />
                  racing {DEFAULT_CASES} cases…
                </span>
              </div>
            ))}
          </div>
          <p className="note">Each case sends the requests together and reorders every slow step. Results appear when all of them finish.</p>
        </section>
        <section aria-label="Run log" className="terminal runlog runlog--tall aside">
          <div className="label">RUN LOG</div>
          <div>starting seed {seed}</div>
          <div className="dim">
            target {name} · {targetLabel(target)}
          </div>
          <div className="dim">
            {approved.length} {approved.length === 1 ? 'rule' : 'rules'} · {DEFAULT_CASES} cases each
          </div>
          <div style={{ marginTop: 4 }}>
            <span className="cursor" />
          </div>
        </section>
      </div>
    </main>
  );
}

function ReproPreview({ failure, result, numRuns, term }: { failure: Failure; result: InvariantResult; numRuns: number; term?: Invariant }) {
  const { wallets } = useReaper();
  const [copy, copied] = useCopy();
  const lines = reproLines(failure);
  const totals = ledgerTotals(failure, wallets);
  const href = `/fix/${encodeURIComponent(failure.id)}`;
  const cmd = `bun run reaper -- replay ${failure.id}`;
  return (
    <aside aria-label="Repro preview" className="glass glass--clip aside">
      <div className="panel__head panel__head--rule" style={{ padding: '12px 16px 12px 20px' }}>
        <h2 className="panel__title">Repro preview</h2>
        <div style={{ display: 'flex', gap: 4 }}>
          <button type="button" className="iconbtn" aria-label="Download repro" onClick={() => download(`${failure.id}.json`, JSON.stringify(failure, null, 2), 'application/json')}>
            <Icon name="download" size={18} />
          </button>
          <button type="button" className="iconbtn" aria-label="Copy replay command" onClick={() => copy(cmd)}>
            <Icon name="copy" size={18} />
          </button>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {copied ? 'Replay command copied.' : ''}
      </p>
      <div className="doc">
        <div className="doc__head">
          <span className="doc__brand">
            <Logo size={18} />
            ContractReaper
          </span>
          <div className="doc__kind">
            <strong>Repro</strong>
            <span className="doc__id">{failure.id}</span>
          </div>
        </div>
        <dl className="doc__facts">
          <div>
            <dt>Rule</dt>
            <dd style={{ fontWeight: 600 }}>{term?.title ?? failure.invariantId}</dd>
          </div>
          <div className="right">
            <dt>Status</dt>
            <dd style={{ marginTop: 2 }}>
              <Badge kind="broken" />
            </dd>
          </div>
          <div>
            <dt>Seed · path</dt>
            <dd className="mono">
              {failure.seed} · {failure.path}
            </dd>
          </div>
          <div className="right">
            <dt>Case</dt>
            <dd className="mono">
              {result.runsTried} of {numRuns}
            </dd>
          </div>
        </dl>
        <table>
          <thead>
            <tr>
              <th>REQ</th>
              <th>CALL</th>
              <th>STATUS</th>
              <th className="num">BALANCE</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const bad = l.balance !== undefined && l.balance < 0;
              return (
                <tr key={l.actor}>
                  <td>{l.actor}</td>
                  <td>{l.call}</td>
                  <td className="mono" style={{ fontSize: 12, color: bad || l.status >= 500 ? 'var(--red)' : undefined }}>
                    {l.status}
                  </td>
                  <td className="num">{l.balance === undefined ? '—' : <Money kobo={l.balance} bad={bad} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="doc__line">
          <span>Opening balance</span>
          <Money kobo={totals.opening} />
        </div>
        <div className="doc__line">
          <span>{totals.movedLabel}</span>
          <Money kobo={totals.moved} />
        </div>
        <div className="doc__total">
          <span>Closing balance</span>
          <Money kobo={totals.closing} total />
        </div>
      </div>
      <div style={{ padding: '0 16px 16px' }}>
        <NavPill href={href} block>
          Open the full repro
        </NavPill>
      </div>
    </aside>
  );
}

type Tab = 'all' | 'violated' | 'held';

function Results({ data }: { data: RunResponse }) {
  const { terms, wallets, startRun, target, local, selected, setSelected, query, setQuery, fixed } = useReaper();
  const [tab, setTab] = useState<Tab>('all');
  const [endpoint, setEndpoint] = useState('');
  const [sort, setSort] = useState<'worst' | 'name'>('worst');
  const run = data.run;
  const termOf = (id: string) => terms.find((t) => t.id === id);
  const title = (id: string) => termOf(id)?.title ?? id;

  const sorted = useMemo(() => [...run.results].sort(bySeverity(terms)), [run, terms]);
  const broken = sorted.filter((r) => r.status === 'violated');
  const held = sorted.filter((r) => r.status === 'held');
  const impacts = broken.map((r) => moneyImpact(r.failure!, wallets, termOf(r.invariantId)));
  const worst = impacts.reduce<number | undefined>((w, i) => (w === undefined || Math.abs(i.value) > Math.abs(w) ? i.value : w), undefined);
  const endpoints = [...new Set(run.results.map((r) => termOf(r.invariantId)?.endpoint).filter((e): e is string => Boolean(e)))];

  let rows = sorted.filter((r) => (tab === 'all' ? true : r.status === tab));
  if (endpoint) rows = rows.filter((r) => termOf(r.invariantId)?.endpoint === endpoint);
  rows = rows.filter((r) => matches(query, title(r.invariantId), r.invariantId, r.failure?.id, r.failure?.epitaph, String(run.seed)));
  if (sort === 'name') rows = [...rows].sort((a, b) => title(a.invariantId).localeCompare(title(b.invariantId)));

  const current = broken.find((r) => r.failure?.id === selected) ?? broken[0];
  const onPatched = target === 'sandbox:patched';

  return (
    <main className="page" style={{ gap: 16 }}>
      <div className="titlerow">
        <div aria-live="polite">
          <h1 className="h1">Race results</h1>
          {broken.length > 0 ? (
            <p className="sub sub--bad">
              {broken.length} of {run.results.length} {run.results.length === 1 ? 'rule' : 'rules'} broke.
            </p>
          ) : (
            <p className="sub">No rule broke in {run.numRuns} cases each. That isn’t proof the API is correct.</p>
          )}
        </div>
        <div className="titlerow__actions">
          <button type="button" className="btn" onClick={() => startRun({ newSeed: true })}>
            <Icon name="replay" />
            Race again, new seed
          </button>
          {!local && (
            <button type="button" className="btn btn--primary btn--lift" onClick={() => startRun({ target: onPatched ? 'sandbox:vulnerable' : 'sandbox:patched' })}>
              {onPatched ? 'Race the buggy API' : 'Race the fixed API'}
            </button>
          )}
        </div>
      </div>

      <section aria-label="Summary" className="kpis kpis--4">
        <div className="glass kpi kpi--center">
          <span className="kpi__icon">
            <Icon name="race" size={18} />
          </span>
          <div>
            <div className="kpi__label">Rules raced</div>
            <div className="kpi__value">{run.results.length}</div>
          </div>
        </div>
        <div className="tint-red kpi kpi--center">
          <span className="kpi__icon" aria-hidden="true">
            ✝
          </span>
          <div>
            <div className="kpi__label">Broke</div>
            <div className="kpi__value">{broken.length}</div>
          </div>
        </div>
        <div className="tint-held kpi kpi--center">
          <span className="kpi__icon" aria-hidden="true">
            ✓
          </span>
          <div>
            <div className="kpi__label">Held</div>
            <div className="kpi__value">{held.length}</div>
          </div>
        </div>
        <div className={`${worst ? 'tint-red' : 'glass'} kpi kpi--center`}>
          <span className="kpi__icon">
            <Icon name="impact" size={18} color={worst ? 'var(--red)' : undefined} />
          </span>
          <div>
            <div className="kpi__label">Worst money impact</div>
            <div className="kpi__value">{worst ? <Money kobo={worst} text={worst > 0 ? `+${formatKobo(worst)}` : formatKobo(worst)} /> : <Money kobo={0} />}</div>
          </div>
        </div>
      </section>

      <div role="tablist" aria-label="Filter results" className="tabs">
        <button type="button" role="tab" aria-selected={tab === 'all'} className="tab" onClick={() => setTab('all')}>
          All results <span className="tab__count tab__count--plain">{run.results.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'violated'} className="tab" onClick={() => setTab('violated')}>
          Broken <span className={`tab__count${broken.length ? ' tab__count--bad' : ' tab__count--plain'}`}>{broken.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'held'} className="tab" onClick={() => setTab('held')}>
          Held <span className="tab__count tab__count--plain">{held.length}</span>
        </button>
      </div>

      <div className="row" style={{ gap: 24 }}>
        <section className="grow-main">
          <div className="filters">
            <SearchBox value={query} onChange={setQuery} placeholder="Search by rule or failure ID…" label="Search results" className="search--grow" />
            <label className="sr-only" htmlFor="r-endpoint">
              Endpoint
            </label>
            <select id="r-endpoint" className="select" value={endpoint} onChange={(e) => setEndpoint(e.target.value)}>
              <option value="">Endpoint: any</option>
              {endpoints.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor="r-sort">
              Sort
            </label>
            <select id="r-sort" className="select" value={sort} onChange={(e) => setSort(e.target.value as 'worst' | 'name')}>
              <option value="worst">Sort: worst first</option>
              <option value="name">Sort: rule name</option>
            </select>
          </div>

          <div className="glass glass--clip">
            <div className="scroll-x">
              <table className="table table--results">
                <thead>
                  <tr>
                    <th>STATUS</th>
                    <th>RULE</th>
                    <th>CASE</th>
                    <th className="num">MONEY IMPACT</th>
                    <th>
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const f = r.failure;
                    const term = termOf(r.invariantId);
                    const isSel = f && f.id === current?.failure?.id;
                    return (
                      <tr key={r.invariantId} className={isSel ? 'is-selected' : undefined} aria-selected={Boolean(isSel)}>
                        <td className="top">
                          <Badge kind={r.status === 'violated' ? 'broken' : r.status === 'held' ? 'held' : 'error'} />
                        </td>
                        <td className="top">
                          {f ? (
                            <button type="button" className="rowbtn" onClick={() => setSelected(f.id)} aria-pressed={Boolean(isSel)}>
                              {title(r.invariantId)}
                            </button>
                          ) : (
                            <div style={{ fontWeight: 600 }}>{title(r.invariantId)}</div>
                          )}
                          <div className="cell-sub">
                            {f
                              ? `${f.epitaph}${fixed.has(f.id) ? ' Fixed on replay.' : ''}`
                              : r.status === 'error'
                                ? `The run errored: ${r.error ?? 'unknown error'}`
                                : `Held after ${r.runsTried} cases${r.burst ? `, ${r.burst.hits} of ${r.burst.bursts} real bursts broke it` : ''}.`}
                          </div>
                        </td>
                        <td className="top mono" style={{ whiteSpace: 'nowrap' }}>
                          {f ? `case ${r.runsTried} · ${f.steps.length} req` : '—'}
                        </td>
                        <td className="top num">{f ? <Money kobo={0} bad text={moneyImpact(f, wallets, term).label} /> : <span className="dim">—</span>}</td>
                        <td style={{ padding: '10px 16px 10px 12px', verticalAlign: 'top' }}>
                          {f && (
                            <NavPill href={`/fix/${encodeURIComponent(f.id)}`} small>
                              Open repro
                            </NavPill>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={5} className="dim">
                        No results match.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="panel__foot">
              Showing {rows.length === 0 ? 0 : 1}–{rows.length} of {run.results.length} results · {run.numRuns} cases per rule
            </div>
          </div>

          <section aria-label="Run log" className="terminal runlog">
            <div className="label">RUN LOG · SEED {run.seed}</div>
            {sorted.map((r, _, all) => {
              const width = Math.max(...all.map((x) => shortName(termOf(x.invariantId), x.invariantId).length)) + 2;
              const name = shortName(termOf(r.invariantId), r.invariantId).padEnd(width);
              if (r.status === 'violated' && r.failure) {
                const n = r.failure.steps.length;
                return (
                  <div key={r.invariantId}>
                    <span className="dim">{name}</span>
                    <span className="bad">case {r.runsTried} broke</span> → shrunk to {n} {n === 1 ? 'request' : 'requests'}
                  </div>
                );
              }
              return (
                <div key={r.invariantId}>
                  <span className="dim">{name}</span>
                  {r.status === 'error' ? <span className="bad">errored</span> : `held after ${r.runsTried} cases`}
                </div>
              );
            })}
          </section>
        </section>

        {current?.failure && <ReproPreview failure={current.failure} result={current} numRuns={run.numRuns} term={termOf(current.invariantId)} />}
      </div>
    </main>
  );
}

export function Race() {
  const { run, approved, startRun } = useReaper();
  return (
    <>
      <TopBar searchPlaceholder="Search rules, failures, seeds…" />
      {run.state === 'loading' && <Live />}
      {run.state === 'ready' && <Results data={run.data} />}
      {(run.state === 'idle' || run.state === 'error') && (
        <main className="page">
          <h1 className="h1">Race</h1>
          {run.state === 'error' && (
            <ProblemNote message={run.error.message} next={run.error.next}>
              {approved.length > 0 && (
                <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => startRun()}>
                  Try the race again
                </button>
              )}
            </ProblemNote>
          )}
          {run.state === 'idle' && (
            <div className="glass empty">
              <p>Nothing has been raced yet. Approve the rules you trust, then race them against the API.</p>
              {approved.length > 0 ? (
                <button type="button" className="btn btn--danger btn--lift" onClick={() => startRun()}>
                  Race {approved.length} {approved.length === 1 ? 'rule' : 'rules'}
                </button>
              ) : (
                <NavPill href="/approve">Go to Approve</NavPill>
              )}
            </div>
          )}
        </main>
      )}
    </>
  );
}

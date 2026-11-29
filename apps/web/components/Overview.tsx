'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { formatKobo, type Failure, type InvariantResult, type Run } from '@contractreaper/contracts';
import { usePlayer } from '@/lib/hooks';
import { headline, ledgerTotals, moneyImpact, ownerName, raceColumns, shortKobo, statusSummary, verbOf } from '@/lib/story';
import { TopBar } from './Shell';
import { useReaper } from './state';
import { Badge, Icon, Money, NavPill, matches, type BadgeKind } from './ui';

interface Told {
  key: string;
  label: string;
  run: Run;
  result: InvariantResult;
  failure: Failure;
}

export function Overview() {
  const { story, run, wallets, terms, query } = useReaper();

  // The sample run, and the person's own run when it broke the same rule.
  const options: Told[] = useMemo(() => {
    const out: Told[] = [{ key: 'sample', label: `Sample run · seed ${story.run.seed}`, run: story.run, result: story.result, failure: story.failure }];
    if (run.state === 'ready') {
      const r = run.data.run.results.find((x) => x.invariantId === story.failure.invariantId && x.failure);
      if (r?.failure) out.push({ key: 'yours', label: `Your run · seed ${run.data.run.seed}`, run: run.data.run, result: r, failure: r.failure });
    }
    return out;
  }, [story, run]);
  const [pick, setPick] = useState('sample');
  const told = options.find((o) => o.key === pick) ?? options[0]!;
  const { failure, result } = told;
  const term = terms.find((t) => t.id === failure.invariantId);

  const columns = raceColumns(failure, wallets);
  const player = usePlayer(columns.length, 800, false);
  const shown = player.frame;
  const [l1, l2, l3] = headline(failure, wallets, term);
  const totals = ledgerTotals(failure, wallets);
  const impact = moneyImpact(failure, wallets, term);
  const actors = failure.steps.map((s) => s.actor);
  const first = failure.steps[0];
  const max = Math.max(1, ...columns.map((c) => Math.abs(c.balance)));
  const verb = first ? verbOf(first.request.path) : 'request';

  const statusOf = (id: string): BadgeKind => {
    const r = told.run.results.find((x) => x.invariantId === id);
    if (r) return r.status === 'violated' ? 'broken' : r.status === 'held' ? 'held' : 'error';
    const t = terms.find((x) => x.id === id);
    return t?.status === 'approved' ? 'approved' : t?.status === 'rejected' ? 'rejected' : 'pending';
  };

  return (
    <>
      <TopBar action={<NavPill href="/approve">Approve rules</NavPill>} />
      <main className="page">
        <div className="titlerow">
          <h1 className="h1">Overview</h1>
          <div className="filters">
            <label className="sr-only" htmlFor="ov-run">
              Run
            </label>
            <select id="ov-run" className="select" value={told.key} onChange={(e) => setPick(e.target.value)} disabled={options.length < 2}>
              {options.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
            {first && <span className="filterchip mono">{term?.endpoint ?? `${first.request.method} ${first.request.path}`}</span>}
            {totals.wallet && (
              <span className="filterchip">
                <Icon name="wallet" color="var(--ink-3)" />
                Wallet {totals.wallet.id}
              </span>
            )}
          </div>
        </div>

        <div className="row row--stretch">
          <section className="glass incident grow-3">
            <p className="kicker">
              INCIDENT · {told.run.target === 'local' ? 'LOCAL PROJECT' : 'SAMPLE WALLET API'} · SEED {failure.seed}
            </p>
            <h2 className="incident__title">
              {l1}
              <br />
              {l2}
              <br />
              <em>{l3}</em>
            </h2>
            <p className="incident__lede">
              ContractReaper raced {numberWordLower(failure.steps.length)} requests against a wallet API and caught it: {failure.epitaph}
            </p>
            <div className="actions">
              <Link href="/approve" className="btn btn--danger btn--lift">
                Run it on the sample API
              </Link>
              <button type="button" className="btn" onClick={player.play} disabled={player.playing}>
                {player.playing ? 'Replaying…' : 'Replay the race'}
              </button>
            </div>
          </section>

          <section aria-label="Balance during the race" className="glass chartcard grow-2">
            <div className="panel__head" style={{ padding: 0 }}>
              <h2 className="panel__title">Balance during the race</h2>
              <span className="legend">
                <span>
                  <i />
                  {totals.wallet?.id ?? 'balance'}
                </span>
                <span>
                  <i className="bad" />
                  below zero
                </span>
              </span>
            </div>
            <div className="bars" role="img" aria-label={`Balance by step: ${columns.map((c) => formatKobo(c.balance)).join(', ')}`}>
              {columns.map((c) => {
                const h = Math.round((Math.abs(c.balance) / max) * 84);
                const neg = c.balance < 0;
                return (
                  <div key={c.index} className={`bar${neg ? ' is-bad' : ''}${c.index >= shown ? ' is-hidden' : ''}`}>
                    <div className="bar__up">
                      {!neg && <span className="bar__value">{shortKobo(c.balance)}</span>}
                      {!neg && h > 0 && <div className="bar__fill" style={{ height: h }} />}
                    </div>
                    <div className="bar__down">
                      {neg && <div className="bar__fill bar__fill--neg" style={{ height: h }} />}
                      {neg && <span className="bar__value bar__value--bad">{shortKobo(c.balance)}</span>}
                    </div>
                    <span className="bar__step">{c.index}</span>
                  </div>
                );
              })}
            </div>
            <p className="label bars__axis">STEP</p>
          </section>
        </div>

        <section aria-label="Key figures" className="kpis">
          <div className="glass kpi">
            <span className="kpi__icon">
              <Icon name="wallet" size={18} />
            </span>
            <div>
              <div className="kpi__label">Opening balance</div>
              <div className="kpi__value">{formatKobo(totals.opening)}</div>
              <div className="kpi__note">{totals.wallet ? `wallet ${totals.wallet.id} · ${ownerName(totals.wallet)}` : ''}</div>
            </div>
          </div>
          <div className="glass kpi">
            <span className="kpi__icon">
              <Icon name="up" size={18} />
            </span>
            <div>
              <div className="kpi__label">{totals.movedLabel}</div>
              <div className="kpi__value">{formatKobo(totals.moved)}</div>
              <div className="kpi__note">
                {failure.steps.length} {verb === 'withdraw' ? 'withdrawals' : `${verb}s`}, {statusSummary(failure)}
              </div>
            </div>
          </div>
          <div className="tint-red kpi">
            <span className="kpi__icon">
              <Icon name="warn" size={18} color="var(--red)" />
            </span>
            <div>
              <div className="kpi__label">Closing balance</div>
              <div className="kpi__value">
                <Money kobo={totals.closing} bad total />
              </div>
              <div className="kpi__note">
                {totals.closing < totals.opening ? '▼' : '▲'} {formatKobo(Math.abs(totals.closing - totals.opening))} vs opening · {term?.title ?? impact.label}
              </div>
            </div>
          </div>
          <div className="glass kpi">
            <span className="kpi__icon">
              <Icon name="replay" size={18} />
            </span>
            <div>
              <div className="kpi__label">Requests to reproduce</div>
              <div className="kpi__value">{failure.steps.length}</div>
              <div className="kpi__note">
                seed {failure.seed} · case {result.runsTried} of {told.run.numRuns}
              </div>
            </div>
          </div>
        </section>

        <div className="row">
          <section aria-label="The race as a ledger" className="glass glass--clip grow-3">
            <div className="panel__head">
              <h2 className="panel__title">The race · wallet {totals.wallet?.id}</h2>
              {first && (
                <span className="panel__meta">
                  {first.request.method} {first.request.path} × {failure.steps.length}
                </span>
              )}
            </div>
            <div className="scroll-x">
              <table className="table table--ledger">
                <thead>
                  <tr>
                    <th style={{ width: 40 }}>T</th>
                    {actors.map((a) => (
                      <th key={a}>REQUEST {a}</th>
                    ))}
                    <th className="num">BALANCE</th>
                  </tr>
                </thead>
                <tbody>
                  {columns.slice(0, shown).map((c) => (
                    <tr key={c.index} className={c.bad && c.index === columns.length - 1 ? 'is-bad' : undefined}>
                      <td className="mono dim">{c.index}</td>
                      {actors.map((a) => {
                        const cell = c.cells[a];
                        return (
                          <td key={a} className={cell?.tone === 'open' || cell?.tone === 'wait' ? 'dim' : undefined}>
                            {cell?.text} {cell?.detail && <span className="tx">{cell.detail}</span>}
                          </td>
                        );
                      })}
                      <td className="num">
                        <Money kobo={c.balance} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-label="Rules" className="glass glass--clip grow-2">
            <div className="panel__head panel__head--rule">
              <h2 className="panel__title">Rules</h2>
              <Link href="/race" className="textlink">
                View results
              </Link>
            </div>
            <ul className="ruleslist">
              {terms.length === 0 && <li className="is-dim">Reading the OpenAPI file…</li>}
              {terms
                .filter((t) => matches(query, t.title, t.endpoint, t.id))
                .map((t) => {
                  const kind = statusOf(t.id);
                  return (
                    <li key={t.id} className={kind === 'pending' || kind === 'rejected' ? 'is-dim' : undefined}>
                      <span>{t.title}</span>
                      <Badge kind={kind} />
                    </li>
                  );
                })}
            </ul>
          </section>
        </div>

        <section aria-label="Command line" className="terminal">
          <div>
            <span className="dim">$</span> bun run reaper -- run --seed {failure.seed}
          </div>
          <div>
            <span className="bad">✝ violated</span> {term?.title ?? failure.invariantId}{' '}
            <span className="soft">
              case {result.runsTried} · shrunk to {failure.steps.length} requests
            </span>
          </div>
        </section>
      </main>
    </>
  );
}

function numberWordLower(n: number): string {
  return ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
}

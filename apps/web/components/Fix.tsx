'use client';
import { useEffect, useRef } from 'react';
import type { Failure, ReplayResponse, Target } from '@contractreaper/contracts';
import { useCopy, usePlayer } from '@/lib/hooks';
import { download, moneyImpact, orderSentence, raceColumns, targetLabel, type RaceColumn } from '@/lib/story';
import { Markdown } from './Markdown';
import { TopBar } from './Shell';
import { useReaper, type Loadable } from './state';
import { Money, NavPill, ProblemNote, StepPill } from './ui';

function BalanceCell({ c, max, last, hidden }: { c: RaceColumn; max: number; last: boolean; hidden: boolean }) {
  const h = Math.round((Math.abs(c.balance) / max) * 88);
  const neg = c.balance < 0;
  return (
    <div className={`rg-bal${c.bad ? ' is-bad' : ''}${hidden ? ' is-future' : ''}`}>
      <div className="bar__up">
        {!neg && <span className="bar__value">{<Money kobo={c.balance} />}</span>}
        {!neg && h > 0 && <div className="bar__fill" style={{ height: h }} />}
      </div>
      <div className="bar__down">
        {neg && <div className="bar__fill bar__fill--neg" style={{ height: h }} />}
        {neg && <span className={`bar__value bar__value--bad${last ? ' bar__value--total' : ''}`}>{<Money kobo={c.balance} />}</span>}
      </div>
    </div>
  );
}

function RaceGrid({ failure }: { failure: Failure }) {
  const { wallets } = useReaper();
  const columns = raceColumns(failure, wallets);
  // Start with the whole race on screen; playing it is the reader's choice.
  const { frame, playing, play, stop, step, reduced } = usePlayer(columns.length, 800, false);
  const actors = failure.steps.map((s) => s.actor);
  const max = Math.max(1, ...columns.map((c) => Math.abs(c.balance)));
  const walletId = failure.timeline[0]?.walletId ?? '';
  const done = frame >= columns.length;
  const now = columns[frame - 1];
  const say = done ? orderSentence(failure) : `Step ${frame - 1} of ${columns.length - 1}.`;
  const cls = (c: RaceColumn) => `${c.bad ? ' is-bad' : ''}${c.index >= frame ? ' is-future' : ''}${!done && c === now ? ' is-now' : ''}`;

  return (
    <section aria-label="The race, step by step" className="glass glass--clip">
      <div className="scroll-x">
        <div className="racegrid" style={{ ['--cols' as string]: columns.length }}>
          <div className="rg-head">STEP</div>
          {columns.map((c) => (
            <div key={c.index} className={`rg-head${cls(c)}`}>
              {c.index === 0 ? '0 · OPEN' : c.index}
            </div>
          ))}
          {actors.map((a) => (
            <Row key={a} actor={a} columns={columns} cls={cls} />
          ))}
          <div className="rg-row rg-bal-label">Balance {walletId}</div>
          {columns.map((c, i) => (
            <BalanceCell key={c.index} c={c} max={max} last={i === columns.length - 1} hidden={c.index >= frame} />
          ))}
        </div>
      </div>
      <div className="player">
        <button type="button" className="btn btn--primary btn--sm" onClick={playing ? stop : play} disabled={reduced} aria-pressed={playing}>
          {playing ? 'Stop' : 'Play the race'}
        </button>
        <StepPill dir="prev" onClick={() => step(-1)} disabled={frame <= 1}>
          Previous
        </StepPill>
        <StepPill dir="next" onClick={() => step(1)} disabled={done}>
          Next
        </StepPill>
        <span className="player__say" aria-live="polite">
          {say}
        </span>
      </div>
    </section>
  );
}

function Row({ actor, columns, cls }: { actor: string; columns: RaceColumn[]; cls: (c: RaceColumn) => string }) {
  return (
    <>
      <div className="rg-row">Request {actor}</div>
      {columns.map((c) => {
        const cell = c.cells[actor];
        const dim = cell?.tone === 'open' || cell?.tone === 'wait';
        return (
          <div key={c.index} className={`${dim && !c.bad ? 'is-dim' : ''}${cls(c)}`.trim() || undefined}>
            {cell?.text}
            {cell?.detail && (
              <>
                {' '}
                <span className="tx" style={{ fontSize: 13 }}>
                  {cell.detail}
                </span>
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

function Verdict({ r, label, onRun }: { r: Loadable<ReplayResponse> | undefined; label: string; onRun: () => void }) {
  const state = r?.state ?? 'idle';
  const status = r?.state === 'ready' ? r.data.status : undefined;
  const tone = status === 'held' ? 'tint-held' : status === 'violated' || state === 'error' || status === 'error' ? 'tint-red' : 'glass';
  return (
    <div className={`proof__row ${tone}`} aria-live="polite">
      <span style={{ color: 'var(--ink)' }}>{label}</span>
      {state === 'idle' && (
        <button type="button" className="btn btn--sm" onClick={onRun}>
          Replay
        </button>
      )}
      {state === 'loading' && <span className="proof__verdict">REPLAYING…</span>}
      {status === 'held' && <span className="proof__verdict">✓ HELD</span>}
      {status === 'violated' && <span className="proof__verdict">✝ BROKE AGAIN</span>}
      {(status === 'error' || state === 'error') && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="proof__verdict">ERROR</span>
          <button type="button" className="btn btn--sm" onClick={onRun}>
            Try again
          </button>
        </span>
      )}
    </div>
  );
}

export function Fix({ failureId }: { failureId: string }) {
  const { findFailure, terms, wallets, replays, replay, specs, writeSpec, local, run } = useReaper();
  const found = findFailure(failureId);
  const [copy, copied] = useCopy();
  const auto = useRef<string | undefined>(undefined);

  const failure = found?.failure;
  const ranOn: Target = found ? found.run.target : 'sandbox:vulnerable';
  const targets: Target[] = local ? ['local'] : ['sandbox:vulnerable', 'sandbox:patched'];
  const spec = failure ? (specs[failure.id] ?? { state: 'idle' }) : { state: 'idle' as const };
  const busy = run.state === 'loading';

  // Prove the fix and write the spec once per failure, one request at a time (the server takes one at a time).
  useEffect(() => {
    if (!failure || local || busy || auto.current === failure.id) return;
    auto.current = failure.id;
    (async () => {
      for (const t of targets) if (!replays[`${failure.id}|${t}`]) await replay(failure, t);
      if (!specs[failure.id]) writeSpec(failure);
    })();
  }, [failure?.id, local, busy]);

  if (!found || !failure) {
    return (
      <>
        <TopBar />
        <main className="page">
          <NavPill href="/race" back>
            All results
          </NavPill>
          <ProblemNote message={`No failure called ${failureId} in this session.`} next="Race the rules again, then open a repro from the results." />
        </main>
      </>
    );
  }

  const term = terms.find((t) => t.id === failure.invariantId);
  const impact = moneyImpact(failure, wallets, term);
  const specData = spec.state === 'ready' ? spec.data : undefined;
  const specPath = specData?.path ?? `.kiro/specs/fix-${failure.invariantId}/bugfix.md`;
  const fileName = specPath.split('/').at(-1) ?? 'bugfix.md';
  const mcpCall = JSON.stringify({ tool: 'run_tests', arguments: { replayFailureId: failure.id } });

  return (
    <>
      <TopBar
        action={
          <a href="#spec" className="btn btn--primary btn--lift">
            Hand it to Kiro
          </a>
        }
      />
      <main className="page page--fix">
        <section className="col" style={{ gap: 0 }}>
          <div>
            <NavPill href="/race" back>
              All results
            </NavPill>
          </div>
          <p className="kicker" style={{ margin: '16px 0 8px' }}>
            ✝ BROKEN · CASE {found.result.runsTried} OF {found.run.numRuns} · SEED {failure.seed} · PATH {failure.path}
          </p>
          <h1 className="h1" style={{ marginBottom: 8 }}>
            {term?.title ?? failure.invariantId}
          </h1>
          <p className="body2" style={{ marginBottom: 16 }}>
            {failure.epitaph}
          </p>
          <dl className="glass facts">
            <div className="is-bad">
              <dt>MONEY IMPACT</dt>
              <dd>
                <Money kobo={impact.value} text={impact.label} />
              </dd>
            </div>
            <div>
              <dt>REQUESTS</dt>
              <dd>{failure.steps.length}</dd>
            </div>
            <div>
              <dt>SEED</dt>
              <dd>{failure.seed}</dd>
            </div>
            <div>
              <dt>TARGET</dt>
              <dd>{targetLabel(ranOn)}</dd>
            </div>
          </dl>
        </section>

        <RaceGrid key={failure.id} failure={failure} />

        <div className="row row--stretch" style={{ gap: 24 }}>
          <section className="col" style={{ flex: '1 1 480px', minWidth: 0 }}>
            <h2 className="h2">The requests</h2>
            <pre className="requests">
              {failure.steps.map((s) => {
                const body = s.response.body as { transactionId?: unknown; balance?: unknown } | undefined;
                const tx = typeof body?.transactionId === 'string' ? ` ${body.transactionId}` : '';
                const bad = s.response.status >= 500 || (typeof body?.balance === 'number' && body.balance < 0);
                return (
                  <span key={s.actor}>
                    <span className="dim">{s.actor}</span> {s.request.method} {s.request.path}
                    {s.request.headers ? ` ${Object.entries(s.request.headers).map(([k, v]) => `${k}: ${v}`).join(' ')}` : ''}
                    {s.request.body !== undefined ? ` ${JSON.stringify(s.request.body)}` : ''}{' '}
                    <span className={bad ? 'bad' : undefined}>
                      → {s.response.status}
                      {tx}
                    </span>
                    {'\n'}
                  </span>
                );
              })}
            </pre>
            <dl className="outcome">
              <dt>Should have happened</dt>
              <dd>{failure.expected}</dd>
              <dt className="bad">Happened</dt>
              <dd className="bad">{failure.actual}</dd>
            </dl>
          </section>

          <section className="glass proof col" style={{ flex: '1 1 400px', minWidth: 0 }}>
            <h2 className="h2">Prove the fix</h2>
            {targets.map((t) => (
              <Verdict key={t} r={replays[`${failure.id}|${t}`]} label={`Replay on ${targetLabel(t)} API`} onRun={() => void replay(failure, t)} />
            ))}
            <code>bun run reaper -- replay {failure.id}</code>
          </section>
        </div>

        <section id="spec" aria-label="Hand it to Kiro" className="handoff">
          <div className="handoff__side">
            <div className="label">HAND IT TO KIRO</div>
            <h2 className="h2">Bugfix spec for Kiro</h2>
            <p>Kiro reads this spec, fixes the handler, and replays the repro through MCP. Its suggested cause is a hypothesis to check.</p>
            {specData ? (
              <button type="button" className="btn btn--paper" onClick={() => download(fileName, specData.markdown)}>
                Download {fileName}
              </button>
            ) : (
              <button type="button" className="btn btn--paper" onClick={() => writeSpec(failure)} disabled={spec.state === 'loading'}>
                {spec.state === 'loading' ? 'Writing the spec…' : 'Write the bugfix spec'}
              </button>
            )}
            <button type="button" className="btn btn--outline-dark" onClick={() => copy(mcpCall)}>
              {copied ? 'Copied the MCP replay call' : 'Copy the MCP replay call'}
            </button>
            <code>{local && specData ? `Written to ${specPath}` : specPath}</code>
          </div>
          <article aria-label={fileName} className="handoff__doc">
            <div className="handoff__doc-head">
              <span>{fileName}</span>
              <span>from {failure.id}</span>
            </div>
            {spec.state === 'error' && <ProblemNote message={spec.error.message} next={spec.error.next} />}
            {spec.state === 'loading' && <p className="note">Writing the bugfix spec…</p>}
            {spec.state === 'idle' && <p className="note">The spec appears here once it’s written.</p>}
            {specData && <Markdown source={specData.markdown} />}
          </article>
        </section>
      </main>
    </>
  );
}

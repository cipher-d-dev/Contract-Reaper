'use client';
import { useEffect, useState } from 'react';
import { formatKobo, type Failure, type FixtureWallet, type Invariant, type RepairSpecResponse, type ReplayResponse, type Target } from '@contractreaper/contracts';
import { useReducedMotion } from '@/lib/hooks';
import { amountOf, balancesAt, slipsAt, verbOf } from '@/lib/story';
import type { Loadable } from './App';
import { BalanceScene, type Slip } from './BalanceScene';
import { Markdown } from './Markdown';

interface Props {
  failure: Failure;
  term: Invariant | undefined;
  wallets: FixtureWallet[];
  ranOn: Target;
  replays: Record<string, Loadable<ReplayResponse>>;
  spec: Loadable<RepairSpecResponse>;
  onReplay: (f: Failure, on: Target) => void;
  onWriteSpec: (f: Failure) => void;
  local: boolean;
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function ReplayResult({ r }: { r: Loadable<ReplayResponse> | undefined }) {
  if (!r || r.state === 'idle') return null;
  if (r.state === 'loading') return <p className="pending">Replaying…</p>;
  if (r.state === 'error') return <p className="problem">{r.error.message}</p>;
  if (r.data.status === 'held') return <p className="verdict verdict--held">Held. The same seed and path no longer break this term.</p>;
  if (r.data.status === 'violated') return <p className="verdict verdict--broke">Broke again, the same way: {r.data.failure?.epitaph}</p>;
  return <p className="problem">The replay errored: {r.data.error}</p>;
}

/** How one term broke, step by step, and what to do about it. */
export function Autopsy({ failure, term, wallets, ranOn, replays, spec, onReplay, onWriteSpec, local }: Props) {
  const reduced = useReducedMotion();
  const total = failure.timeline.length;
  const [frame, setFrame] = useState(reduced ? total : 0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    if (frame >= total) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setFrame((f) => f + 1), 900);
    return () => clearTimeout(t);
  }, [playing, frame, total]);

  useEffect(() => {
    if (reduced) setFrame(total);
  }, [reduced, total]);

  const involved = wallets.filter((w) => failure.timeline.some((e) => e.walletId === w.id) || failure.steps.some((s) => JSON.stringify(s.request).includes(`"${w.id}"`) || s.request.path.includes(`/${w.id}/`)));
  const shown = involved.length > 0 ? involved : wallets;
  const balances = balancesAt(shown, failure.timeline, frame);
  const slipStates = slipsAt(failure, frame);
  const scaleMax = Math.max(...shown.map((w) => Math.abs(w.balance)), ...failure.timeline.map((e) => Math.abs(e.balance)), 1);
  const slips: Slip[] = failure.steps
    .filter((s) => s.request.method !== 'GET')
    .map((s) => {
      const amount = amountOf(s);
      return {
        actor: s.actor,
        text: `${verbOf(s.request.path)} ${amount !== undefined ? formatKobo(amount) : ''}`.trim(),
        state: frame >= total ? 'done' : (slipStates[s.actor] ?? 'waiting'),
        status: frame >= total || slipStates[s.actor] === 'done' ? s.response.status : undefined,
      };
    });
  const current = frame > 0 ? failure.timeline[frame - 1] : undefined;
  const sum = (b: Record<string, number>) => Object.values(b).reduce((a, x) => a + x, 0);
  const startTotal = sum(balancesAt(shown, failure.timeline, 0));
  const nowTotal = sum(balances);

  const specData = spec.state === 'ready' ? spec.data : undefined;
  const fileName = specData ? specData.path.split('/').slice(-2).join('-') : 'bugfix.md';

  return (
    <section id="autopsy" className="chapter chapter--wide autopsy" aria-labelledby="autopsy-title">
      <div className="chapter__text">
        <h2 id="autopsy-title">{term?.title ?? failure.invariantId}</h2>
        <p className="autopsy__epitaph">{failure.epitaph}</p>
        <p>{term?.plainEnglish}</p>
      </div>

      <div className="autopsy__race">
        <div className="autopsy__scene">
          <BalanceScene wallets={shown} balances={balances} scaleMax={scaleMax} slips={slips} focus={failure.timeline[0]?.walletId} title="How the balance moved during the failing case" />
          <div className="player">
            <button className="button button--ink" onClick={() => { if (frame >= total) setFrame(0); setPlaying((p) => !p); }} disabled={reduced}>
              {playing ? 'Pause' : frame >= total ? 'Play again' : frame === 0 ? 'Play the race' : 'Resume'}
            </button>
            <button className="link" onClick={() => { setPlaying(false); setFrame((f) => Math.max(0, f - 1)); }} disabled={frame === 0}>Back a step</button>
            <button className="link" onClick={() => { setPlaying(false); setFrame((f) => Math.min(total, f + 1)); }} disabled={frame >= total}>Forward a step</button>
            <p className="player__now" aria-live="polite">
              {current ? `${current.label}: ${formatKobo(current.balance)}` : 'Before either request.'}
              {shown.length > 1 && ` Total across wallets ${formatKobo(nowTotal)}${nowTotal !== startTotal ? `, was ${formatKobo(startTotal)}` : ''}.`}
            </p>
          </div>
        </div>

        <div className="autopsy__facts">
          <h3>The requests</h3>
          <ol className="requests">
            {failure.steps.map((s, i) => (
              <li key={i}>
                <span className="requests__who">Request {s.actor}</span>
                <code className="requests__line">
                  {s.request.method} {s.request.path}
                  {s.request.headers ? ` ${Object.entries(s.request.headers).map(([k, v]) => `${k}: ${v}`).join(' ')}` : ''}
                  {s.request.body !== undefined ? ` ${JSON.stringify(s.request.body)}` : ''}
                </code>
                <code className="requests__line requests__line--reply">
                  {s.response.status} {JSON.stringify(s.response.body)}
                </code>
              </li>
            ))}
          </ol>
          {failure.schedule.length > 0 && (
            <>
              <h3>The order the slow steps finished in</h3>
              <ol className="order">
                {failure.schedule.map((s, i) => (
                  <li key={i}>
                    <code>{s}</code>
                  </li>
                ))}
              </ol>
            </>
          )}
          <dl className="outcome">
            <dt>Should have happened</dt>
            <dd>{failure.expected}</dd>
            <dt>Happened</dt>
            <dd>{failure.actual}</dd>
          </dl>
        </div>
      </div>

      <div className="autopsy__next">
        <div className="autopsy__replay">
          <h3>Replay it</h3>
          <p>
            Seed {failure.seed}, path <code>{failure.path}</code> reproduce this exact case. Replay it on the API it broke, then on the fixed one.
          </p>
          <div className="row">
            <button className="button" onClick={() => onReplay(failure, ranOn)}>
              Replay on the {ranOn === 'sandbox:patched' ? 'fixed' : ranOn === 'local' ? 'local' : 'buggy'} API
            </button>
            {ranOn !== 'sandbox:patched' && !local && (
              <button className="button button--moss" onClick={() => onReplay(failure, 'sandbox:patched')}>
                Replay on the fixed API
              </button>
            )}
          </div>
          <ReplayResult r={replays[`${failure.id}|${ranOn}`]} />
          {ranOn !== 'sandbox:patched' && <ReplayResult r={replays[`${failure.id}|sandbox:patched`]} />}
        </div>

        <div className="autopsy__spec">
          <h3>Hand it to Kiro</h3>
          <p>A bugfix spec Kiro can work from: what broke, how to reproduce it, what must not change, and how to tell it’s fixed. Its suggested cause is a hypothesis to check, not a verdict.</p>
          {spec.state !== 'ready' && (
            <button className="button button--ink" onClick={() => onWriteSpec(failure)} disabled={spec.state === 'loading'}>
              {spec.state === 'loading' ? 'Writing…' : 'Write the bugfix spec'}
            </button>
          )}
          {spec.state === 'error' && <p className="problem">{spec.error.message}</p>}
          {specData && (
            <>
              <div className="row">
                <button className="button button--ink" onClick={() => download(fileName, specData.markdown)}>
                  Download {fileName}
                </button>
                <span className="row__note">{local ? `Written to ${specData.path}` : `Save it as ${specData.path}`}</span>
              </div>
              <article className="spec" aria-label="Bugfix spec preview">
                <Markdown source={specData.markdown} />
              </article>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

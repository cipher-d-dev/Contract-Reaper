'use client';
import type { Invariant, RunResponse, Target } from '@contractreaper/contracts';
import type { Loadable } from './App';

interface Props {
  approved: Invariant[];
  terms: Invariant[];
  target: Target;
  onTarget: (t: Target) => void;
  burst: boolean;
  onBurst: (b: boolean) => void;
  run: Loadable<RunResponse>;
  onRun: () => void;
  selected: string | undefined;
  onSelect: (failureId: string) => void;
  /** Failures that replayed green against the fixed API. */
  fixed: Set<string>;
}

const TARGETS: Array<{ value: Target; label: string; note: string }> = [
  { value: 'sandbox:vulnerable', label: 'The buggy Wallet API', note: 'Three bugs planted on purpose' },
  { value: 'sandbox:patched', label: 'The fixed Wallet API', note: 'Same API with the three bugs fixed' },
];

export function Trial({ approved, terms, target, onTarget, burst, onBurst, run, onRun, selected, onSelect, fixed }: Props) {
  const running = run.state === 'loading';
  const result = run.state === 'ready' ? run.data : undefined;
  const title = (id: string) => terms.find((t) => t.id === id)?.title ?? id;

  return (
    <section id="trial" className="chapter chapter--wide" aria-labelledby="trial-title">
      <div className="chapter__text">
        <h2 id="trial-title">Now send the requests in together.</h2>
        <p>
          For each approved term, ContractReaper generates 100 cases and lets the requests overtake each other at every slow step, in every order. When a term breaks, it shrinks the case to the fewest, simplest requests that still break it, and saves the seed so it happens the same way again.
        </p>
      </div>

      <div className="controls">
        <fieldset className="choice">
          <legend>Test</legend>
          {TARGETS.map((t) => (
            <label key={t.value} className="choice__option">
              <input type="radio" name="target" value={t.value} checked={target === t.value} onChange={() => onTarget(t.value)} disabled={running} />
              <span>
                <span className="choice__label">{t.label}</span>
                <span className="choice__note">{t.note}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="check">
          <input type="checkbox" checked={burst} onChange={(e) => onBurst(e.target.checked)} disabled={running} />
          <span>
            Also fire the requests over real HTTP, 50 times
            <span className="choice__note">Shows how often it happens for real. Never decides pass or fail.</span>
          </span>
        </label>
        <div className="controls__go">
          <button className="button button--lantern" onClick={onRun} disabled={approved.length === 0 || running}>
            {running ? 'Running…' : `Run ${approved.length} approved ${approved.length === 1 ? 'term' : 'terms'}`}
          </button>
          {approved.length === 0 && <p className="controls__hint">Approve at least one term above first.</p>}
        </div>
      </div>

      <div className={running ? 'yard yard--running' : 'yard'} aria-live="polite" aria-busy={running}>
        {run.state === 'idle' && <p className="yard__empty">Nothing has been run yet.</p>}
        {running && <p className="yard__empty">Racing requests against {approved.length} {approved.length === 1 ? 'term' : 'terms'}. This takes a few seconds.</p>}
        {run.state === 'error' && (
          <div className="problem" role="alert">
            <p>{run.error.message}</p>
            {run.error.next && <p>{run.error.next}</p>}
          </div>
        )}
        {result && (
          <>
            <p className="yard__summary">
              {result.report.summary.violated === 0
                ? `No term broke in this run of ${result.run.numRuns} cases each. That is not proof the API is correct, only that these cases found nothing.`
                : `${result.report.summary.violated} of ${result.run.results.length} terms broke. Choose a stone to see how.`}{' '}
              Seed {result.run.seed}.
            </p>
            <ul className="plots">
              {result.run.results.map((r) => {
                if (r.status === 'violated' && r.failure) {
                  const f = r.failure;
                  const isFixed = fixed.has(f.id);
                  return (
                    <li key={r.invariantId} className="plot">
                      <button
                        className={`tomb${selected === f.id ? ' tomb--open' : ''}${isFixed ? ' tomb--raised' : ''}`}
                        onClick={() => {
                          onSelect(f.id);
                          requestAnimationFrame(() => document.getElementById('autopsy')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
                        }}
                        aria-pressed={selected === f.id}
                      >
                        <span className="tomb__title">{title(r.invariantId)}</span>
                        <span className="tomb__epitaph">{f.epitaph}</span>
                        <span className="tomb__foot">
                          {isFixed ? 'Fixed on replay' : `Broke on case ${r.runsTried}`}
                          {r.burst ? `, ${r.burst.hits} of ${r.burst.bursts} real bursts` : ''}
                        </span>
                      </button>
                    </li>
                  );
                }
                return (
                  <li key={r.invariantId} className={r.status === 'error' ? 'plot plot--error' : 'plot plot--held'}>
                    <div className="stake">
                      <span className="stake__title">{title(r.invariantId)}</span>
                      <span className="stake__note">{r.status === 'error' ? `The run errored: ${r.error ?? 'unknown error'}` : `Held after ${r.runsTried} cases${r.burst ? `, ${r.burst.hits} of ${r.burst.bursts} real bursts` : ''}`}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

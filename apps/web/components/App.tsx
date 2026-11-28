'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AnalyseResponse,
  Failure,
  Invariant,
  ProjectResponse,
  RepairSpecResponse,
  ReplayResponse,
  RunResponse,
  Target,
} from '@contractreaper/contracts';
import { api, ApiRequestError } from '@/lib/api';
import { Autopsy } from './Autopsy';
import { Contract } from './Contract';
import { Epilogue } from './Epilogue';
import { Prologue } from './Prologue';
import { Terms } from './Terms';
import { Trial } from './Trial';

export type Decision = { status: Invariant['status']; concurrency?: number; repeats?: number };
export type Loadable<T> = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; data: T } | { state: 'error'; error: ApiRequestError };

const STORAGE_KEY = 'contractreaper.decisions.v1';

function toError(err: unknown): ApiRequestError {
  return err instanceof ApiRequestError ? err : new ApiRequestError(0, 'client', err instanceof Error ? err.message : 'Something went wrong.');
}

function readStored(): Record<string, Decision> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, Decision>;
  } catch {
    return {};
  }
}

interface Props {
  story: { failure: Failure; wallets: ProjectResponse['fixture']['wallets'] };
}

export function App({ story }: Props) {
  const [waking, setWaking] = useState(false);
  const [project, setProject] = useState<Loadable<ProjectResponse>>({ state: 'idle' });
  const [analysis, setAnalysis] = useState<Loadable<AnalyseResponse>>({ state: 'idle' });
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [target, setTarget] = useState<Target>('sandbox:vulnerable');
  const [burst, setBurst] = useState(false);
  const [run, setRun] = useState<Loadable<RunResponse>>({ state: 'idle' });
  const [selected, setSelected] = useState<string | undefined>();
  const [replays, setReplays] = useState<Record<string, Loadable<ReplayResponse>>>({});
  const [specs, setSpecs] = useState<Record<string, Loadable<RepairSpecResponse>>>({});

  const local = project.state === 'ready' && project.data.mode === 'local';

  // Wake the host and load the project. A slow answer means a cold start.
  useEffect(() => {
    const slow = setTimeout(() => setWaking(true), 1200);
    setProject({ state: 'loading' });
    api
      .health()
      .then(() => api.project())
      .then((data) => setProject({ state: 'ready', data }))
      .catch((err: unknown) => setProject({ state: 'error', error: toError(err) }))
      .finally(() => {
        clearTimeout(slow);
        setWaking(false);
      });
    return () => clearTimeout(slow);
  }, []);

  useEffect(() => setDecisions(readStored()), []);
  useEffect(() => {
    if (local) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(decisions));
    } catch {
      // storage can be unavailable; decisions still work for this visit
    }
  }, [decisions, local]);

  const analyse = useCallback(() => {
    setAnalysis({ state: 'loading' });
    api
      .analyse()
      .then((data) => {
        setAnalysis({ state: 'ready', data });
        // Local mode: the server's stored statuses are the truth.
        if (data.candidates.some((c) => c.status !== 'candidate')) {
          setDecisions(Object.fromEntries(data.candidates.map((c) => [c.id, { status: c.status }])));
        }
      })
      .catch((err: unknown) => setAnalysis({ state: 'error', error: toError(err) }));
  }, []);

  /** Candidates with the person's decisions and edits applied. */
  const terms: Invariant[] = useMemo(() => {
    if (analysis.state !== 'ready') return [];
    return analysis.data.candidates.map((c) => {
      const d = decisions[c.id];
      if (!d) return c;
      let next: Invariant = { ...c, status: d.status };
      if (next.family === 'non_negative_balance' && d.concurrency) next = { ...next, concurrency: d.concurrency };
      if (next.family === 'idempotency' && d.repeats) next = { ...next, repeats: d.repeats };
      return next;
    });
  }, [analysis, decisions]);

  const decide = useCallback(
    (id: string, decision: Decision) => {
      setDecisions((prev) => ({ ...prev, [id]: { ...prev[id], ...decision } }));
      if (local) {
        api.patchInvariant(id, { status: decision.status, ...(decision.concurrency ? { concurrency: decision.concurrency } : {}) }).catch((err: unknown) => {
          setAnalysis((a) => (a.state === 'ready' ? a : { state: 'error', error: toError(err) }));
        });
      }
    },
    [local],
  );

  const approved = terms.filter((t) => t.status === 'approved');

  const startRun = useCallback(() => {
    setRun({ state: 'loading' });
    setSelected(undefined);
    setReplays({});
    setSpecs({});
    api
      .run(approved, target, burst ? 'both' : 'scheduler')
      .then((data) => {
        setRun({ state: 'ready', data });
        const first = data.run.results.find((r) => r.failure);
        if (first?.failure) setSelected(first.failure.id);
      })
      .catch((err: unknown) => setRun({ state: 'error', error: toError(err) }));
  }, [approved, target, burst]);

  const failures = run.state === 'ready' ? run.data.run.results.flatMap((r) => (r.failure ? [r.failure] : [])) : [];
  const failure = failures.find((f) => f.id === selected);
  const termOf = (f: Failure) => terms.find((t) => t.id === f.invariantId);

  const replay = useCallback(
    (f: Failure, on: Target) => {
      const key = `${f.id}|${on}`;
      setReplays((r) => ({ ...r, [key]: { state: 'loading' } }));
      api
        .replay(f, on, terms.find((t) => t.id === f.invariantId))
        .then((data) => setReplays((r) => ({ ...r, [key]: { state: 'ready', data } })))
        .catch((err: unknown) => setReplays((r) => ({ ...r, [key]: { state: 'error', error: toError(err) } })));
    },
    [terms],
  );

  const writeSpec = useCallback(
    (f: Failure) => {
      setSpecs((s) => ({ ...s, [f.id]: { state: 'loading' } }));
      api
        .repairSpec(f, terms.find((t) => t.id === f.invariantId))
        .then((data) => setSpecs((s) => ({ ...s, [f.id]: { state: 'ready', data } })))
        .catch((err: unknown) => setSpecs((s) => ({ ...s, [f.id]: { state: 'error', error: toError(err) } })));
    },
    [terms],
  );

  const fixedOnReplay = new Set(
    Object.entries(replays)
      .filter(([k, v]) => k.endsWith('|sandbox:patched') && v.state === 'ready' && v.data.status === 'held')
      .map(([k]) => k.split('|')[0]!),
  );

  const wallets = project.state === 'ready' ? project.data.fixture.wallets : story.wallets;

  return (
    <>
      {waking && (
        <p className="waking" role="status">
          Waking the server. The hosted demo sleeps when nobody is using it; this takes a few seconds.
        </p>
      )}
      <Prologue failure={story.failure} wallets={story.wallets} />
      <main>
        <Contract project={project} analysis={analysis} onAnalyse={analyse} />
        <Terms terms={terms} evidence={analysis.state === 'ready' ? analysis.data.evidence : []} ready={analysis.state === 'ready'} local={local} onDecide={decide} />
        <Trial
          approved={approved}
          target={target}
          onTarget={setTarget}
          burst={burst}
          onBurst={setBurst}
          run={run}
          onRun={startRun}
          terms={terms}
          selected={selected}
          onSelect={setSelected}
          fixed={fixedOnReplay}
        />
        {failure && (
          <Autopsy
            key={failure.id}
            failure={failure}
            term={termOf(failure)}
            wallets={wallets}
            ranOn={run.state === 'ready' ? run.data.run.target : target}
            replays={replays}
            spec={specs[failure.id] ?? { state: 'idle' }}
            onReplay={replay}
            onWriteSpec={writeSpec}
            local={local}
          />
        )}
      </main>
      <Epilogue />
    </>
  );
}

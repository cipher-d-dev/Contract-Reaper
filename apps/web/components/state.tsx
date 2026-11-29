'use client';
/**
 * The dashboard's shared state, held in the app layout so it survives moving
 * between screens. The API calls and the localStorage behaviour are the ones
 * the single-page dashboard had.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  AnalyseResponse,
  Failure,
  FixtureWallet,
  Invariant,
  InvariantResult,
  ProjectResponse,
  RepairSpecResponse,
  ReplayResponse,
  Run,
  RunResponse,
  Target,
} from '@contractreaper/contracts';
import { api, ApiRequestError } from '@/lib/api';
import { bySeverity } from '@/lib/story';

export type Decision = { status: Invariant['status']; concurrency?: number; repeats?: number };
export type Loadable<T> = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; data: T } | { state: 'error'; error: ApiRequestError };

/** A real run the engine produced (fixtures/run-vulnerable.json), told on the overview. */
export interface Story {
  run: Run;
  failure: Failure;
  result: InvariantResult;
  wallets: FixtureWallet[];
}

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

export interface StartRun {
  target?: Target;
  /** Pick a fresh random seed instead of reusing the last one. */
  newSeed?: boolean;
}

interface ReaperState {
  story: Story;
  waking: boolean;
  project: Loadable<ProjectResponse>;
  local: boolean;
  wallets: FixtureWallet[];
  analysis: Loadable<AnalyseResponse>;
  analyse: () => void;
  /** Candidates with the person's decisions and edits applied. */
  terms: Invariant[];
  approved: Invariant[];
  decide: (id: string, decision: Decision) => void;
  target: Target;
  setTarget: (t: Target) => void;
  burst: boolean;
  setBurst: (b: boolean) => void;
  run: Loadable<RunResponse>;
  /** The seed of the run in flight or the last one. */
  seed: number;
  runStartedAt: number | undefined;
  startRun: (opts?: StartRun) => void;
  failures: Failure[];
  selected: string | undefined;
  setSelected: (failureId: string | undefined) => void;
  findFailure: (id: string) => { failure: Failure; result: InvariantResult; run: Run } | undefined;
  replays: Record<string, Loadable<ReplayResponse>>;
  replay: (f: Failure, on: Target) => Promise<void>;
  specs: Record<string, Loadable<RepairSpecResponse>>;
  writeSpec: (f: Failure) => void;
  /** Failures that replayed green against the fixed API. */
  fixed: Set<string>;
  query: string;
  setQuery: (q: string) => void;
}

const Ctx = createContext<ReaperState | null>(null);

export function useReaper(): ReaperState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useReaper needs <ReaperProvider>.');
  return v;
}

export function ReaperProvider({ story, children }: { story: Story; children: ReactNode }) {
  const [waking, setWaking] = useState(false);
  const [project, setProject] = useState<Loadable<ProjectResponse>>({ state: 'idle' });
  const [analysis, setAnalysis] = useState<Loadable<AnalyseResponse>>({ state: 'idle' });
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [target, setTarget] = useState<Target>('sandbox:vulnerable');
  const [burst, setBurst] = useState(false);
  const [run, setRun] = useState<Loadable<RunResponse>>({ state: 'idle' });
  const [seed, setSeed] = useState(story.run.seed);
  const [runStartedAt, setRunStartedAt] = useState<number | undefined>();
  const [selected, setSelected] = useState<string | undefined>();
  const [replays, setReplays] = useState<Record<string, Loadable<ReplayResponse>>>({});
  const [specs, setSpecs] = useState<Record<string, Loadable<RepairSpecResponse>>>({});
  const [query, setQuery] = useState('');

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

  // Local projects have no sandbox variants to switch between.
  useEffect(() => {
    if (local) setTarget('local');
  }, [local]);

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

  // Every screen needs the rules (the sidebar counts pending ones), so read them once the project is up.
  useEffect(() => {
    if (project.state === 'ready' && analysis.state === 'idle') analyse();
  }, [project.state, analysis.state, analyse]);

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

  const approved = useMemo(() => terms.filter((t) => t.status === 'approved'), [terms]);

  const startRun = useCallback(
    (opts: StartRun = {}) => {
      if (run.state === 'loading') return;
      const on = opts.target ?? target;
      const useSeed = opts.newSeed ? Math.floor(Math.random() * 2 ** 31) : seed;
      if (opts.target) setTarget(opts.target);
      setSeed(useSeed);
      setRun({ state: 'loading' });
      setRunStartedAt(Date.now());
      setSelected(undefined);
      setReplays({});
      setSpecs({});
      api
        .run(approved, on, burst ? 'both' : 'scheduler', useSeed)
        .then((data) => {
          setRun({ state: 'ready', data });
          setSeed(data.run.seed);
          const first = [...data.run.results].sort(bySeverity(terms)).find((r) => r.failure);
          if (first?.failure) setSelected(first.failure.id);
        })
        .catch((err: unknown) => setRun({ state: 'error', error: toError(err) }))
        .finally(() => setRunStartedAt(undefined));
    },
    [run.state, target, seed, approved, burst, terms],
  );

  const failures = useMemo(() => (run.state === 'ready' ? run.data.run.results.flatMap((r) => (r.failure ? [r.failure] : [])) : []), [run]);

  const findFailure = useCallback(
    (id: string) => {
      if (run.state === 'ready') {
        const result = run.data.run.results.find((r) => r.failure?.id === id);
        if (result?.failure) return { failure: result.failure, result, run: run.data.run };
      }
      if (story.failure.id === id) return { failure: story.failure, result: story.result, run: story.run };
      return undefined;
    },
    [run, story],
  );

  // Replays share the server's one-at-a-time lock, so callers await each one.
  const replay = useCallback(
    async (f: Failure, on: Target) => {
      const key = `${f.id}|${on}`;
      setReplays((r) => ({ ...r, [key]: { state: 'loading' } }));
      try {
        const data = await api.replay(f, on, terms.find((t) => t.id === f.invariantId));
        setReplays((r) => ({ ...r, [key]: { state: 'ready', data } }));
      } catch (err: unknown) {
        setReplays((r) => ({ ...r, [key]: { state: 'error', error: toError(err) } }));
      }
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

  const fixed = useMemo(
    () =>
      new Set(
        Object.entries(replays)
          .filter(([k, v]) => k.endsWith('|sandbox:patched') && v.state === 'ready' && v.data.status === 'held')
          .map(([k]) => k.split('|')[0]!),
      ),
    [replays],
  );

  const wallets = project.state === 'ready' ? project.data.fixture.wallets : story.wallets;

  const value: ReaperState = {
    story,
    waking,
    project,
    local,
    wallets,
    analysis,
    analyse,
    terms,
    approved,
    decide,
    target,
    setTarget,
    burst,
    setBurst,
    run,
    seed,
    runStartedAt,
    startRun,
    failures,
    selected,
    setSelected,
    findFailure,
    replays,
    replay,
    specs,
    writeSpec,
    fixed,
    query,
    setQuery,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

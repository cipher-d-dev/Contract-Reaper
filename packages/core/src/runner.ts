import fc from 'fast-check';
import {
  ApprovedInvariant,
  type Failure,
  type Invariant,
  type InvariantResult,
  type ReaperReport,
  type Run,
  type RunMode,
  type Target,
  type TargetConfig,
  type TargetDatabase,
  type TargetVariant,
} from '@contractreaper/contracts';
import { executeBurst, executeScheduled, startBurstServer, type Scenario, type Trace } from './execute.js';
import { planFor, type FamilyPlan, type Verdict } from './families.js';
import { renderReport } from './report.js';

export interface RunOptions {
  /** fast-check seed. The same seed and target give the same result. */
  seed: number;
  /** Generated cases per invariant. */
  numRuns?: number;
  mode?: RunMode;
  /** Parallel bursts for the realism check. */
  bursts?: number;
  /** How long each boundary waits during a burst. */
  burstDelayMs?: number;
  /** Shown on the run; defaults to the current time. */
  now?: () => Date;
  runId?: string;
  /** Recorded on the run. Defaults to the bundled sandbox variant. */
  target?: Target;
}

const DEFAULTS = { numRuns: 100, mode: 'scheduler' as RunMode, bursts: 50, burstDelayMs: 5 };

type Outcome = { kind: 'checked'; trace: Trace; verdict: Verdict } | { kind: 'error'; message: string };

function initialBalances<Db extends TargetDatabase>(target: TargetConfig<Db>): Record<string, number> {
  const db = target.createDb();
  try {
    target.seed(db);
    return target.balances(db);
  } finally {
    db.close();
  }
}

/** The fast-check property for one invariant. `last` holds what the latest case did. */
function property<Db extends TargetDatabase>(target: TargetConfig<Db>, variant: TargetVariant, plan: FamilyPlan, last: { outcome?: Outcome }) {
  return fc.asyncProperty(fc.scheduler(), plan.arbitrary, async (s, scenario: Scenario) => {
    try {
      const trace = await executeScheduled(target, variant, scenario, s);
      const control = plan.control ? await executeScheduled(target, variant, plan.control(scenario), null) : undefined;
      const verdict = plan.check(trace, control);
      last.outcome = { kind: 'checked', trace, verdict };
      return verdict.ok;
    } catch (err) {
      last.outcome = { kind: 'error', message: err instanceof Error ? err.message : String(err) };
      throw err;
    }
  });
}

function failureId(inv: Invariant, seed: number): string {
  return `fail_${inv.id.replace(/^inv_/, '')}_${seed >>> 0}`;
}

function toFailure(inv: Invariant, seed: number, path: string, trace: Trace, verdict: Verdict): Failure {
  return {
    id: failureId(inv, seed),
    invariantId: inv.id,
    seed,
    path,
    steps: trace.steps,
    schedule: trace.schedule,
    timeline: trace.timeline,
    expected: verdict.expected,
    actual: verdict.actual,
    epitaph: verdict.epitaph,
  };
}

/**
 * Replays one case by seed and path and returns what it did. A failure found
 * by the search is always replayed this way, which both captures its details
 * and proves it reproduces.
 */
async function replayCase<Db extends TargetDatabase>(
  target: TargetConfig<Db>,
  variant: TargetVariant,
  plan: FamilyPlan,
  seed: number,
  path: string,
): Promise<Outcome | undefined> {
  const last: { outcome?: Outcome } = {};
  await fc.check(property(target, variant, plan, last), { seed, path, numRuns: 1, endOnFailure: true });
  return last.outcome;
}

async function burst<Db extends TargetDatabase>(
  target: TargetConfig<Db>,
  variant: TargetVariant,
  plan: FamilyPlan,
  bursts: number,
  delayMs: number,
): Promise<InvariantResult['burst']> {
  const scenario = plan.burst;
  if (!scenario) return undefined;
  const server = await startBurstServer();
  try {
    let hits = 0;
    // Families with a control run compare every burst against one plain, sequential request.
    const control = plan.control ? await executeScheduled(target, variant, plan.control(scenario), null) : undefined;
    for (let i = 0; i < bursts; i++) {
      const trace = await executeBurst(target, variant, scenario, delayMs, server.base, server.setApp);
      if (!plan.check(trace, control).ok) hits++;
    }
    return { bursts, hits };
  } finally {
    await server.close();
  }
}

/** Runs one approved invariant against the target. */
export async function runInvariant<Db extends TargetDatabase>(
  target: TargetConfig<Db>,
  variant: TargetVariant,
  invariant: Invariant,
  options: RunOptions,
): Promise<InvariantResult> {
  const inv = ApprovedInvariant.parse(invariant);
  const { numRuns, mode, bursts, burstDelayMs } = { ...DEFAULTS, ...options };
  const plan = planFor(inv, initialBalances(target));
  const result: InvariantResult = { invariantId: inv.id, status: 'held', runsTried: 0 };

  if (mode !== 'burst') {
    const last: { outcome?: Outcome } = {};
    const found = await fc.check(property(target, variant, plan, last), { seed: options.seed, numRuns, endOnFailure: false });
    result.runsTried = found.numRuns;
    if (found.failed) {
      const path = found.counterexamplePath ?? '';
      const replay = await replayCase(target, variant, plan, found.seed, path);
      if (replay?.kind === 'checked' && !replay.verdict.ok) {
        result.status = 'violated';
        result.failure = toFailure(inv, found.seed, path, replay.trace, replay.verdict);
      } else {
        result.status = 'error';
        result.error =
          replay?.kind === 'error'
            ? replay.message
            : 'The failing case did not reproduce on replay. The target may not be deterministic.';
      }
    }
  }

  if (mode !== 'scheduler') {
    const b = await burst(target, variant, plan, bursts, burstDelayMs);
    if (b) result.burst = b;
    if (mode === 'burst') result.runsTried = b?.bursts ?? 0;
  }
  return result;
}

/** Replays a saved failure against a variant: same seed, same path. */
export async function replayFailure<Db extends TargetDatabase>(
  target: TargetConfig<Db>,
  variant: TargetVariant,
  invariant: Invariant,
  failure: Failure,
): Promise<InvariantResult> {
  const inv = ApprovedInvariant.parse(invariant);
  if (failure.invariantId !== inv.id) throw new Error(`failure ${failure.id} belongs to ${failure.invariantId}, not ${inv.id}`);
  const plan = planFor(inv, initialBalances(target));
  const outcome = await replayCase(target, variant, plan, failure.seed, failure.path);
  if (!outcome) return { invariantId: inv.id, status: 'error', runsTried: 1, error: 'The replay did not run.' };
  if (outcome.kind === 'error') return { invariantId: inv.id, status: 'error', runsTried: 1, error: outcome.message };
  if (outcome.verdict.ok) return { invariantId: inv.id, status: 'held', runsTried: 1 };
  return {
    invariantId: inv.id,
    status: 'violated',
    runsTried: 1,
    failure: toFailure(inv, failure.seed, failure.path, outcome.trace, outcome.verdict),
  };
}

/** Runs every approved invariant and writes the Reaper Report. */
export async function runInvariants<Db extends TargetDatabase>(
  target: TargetConfig<Db>,
  variant: TargetVariant,
  invariants: Invariant[],
  options: RunOptions,
): Promise<{ run: Run; report: ReaperReport }> {
  const approved = invariants.map((i) => ApprovedInvariant.parse(i));
  if (approved.length === 0) throw new Error('approve at least one invariant before running');
  const { numRuns, mode } = { ...DEFAULTS, ...options };
  const startedAt = (options.now?.() ?? new Date()).toISOString();
  const results: InvariantResult[] = [];
  for (const inv of approved) results.push(await runInvariant(target, variant, inv, options));
  const run: Run = {
    id: options.runId ?? `run_${variant}_${options.seed >>> 0}`,
    startedAt,
    target: options.target ?? `sandbox:${variant}`,
    mode,
    seed: options.seed,
    numRuns,
    results,
  };
  return { run, report: renderReport(run, approved) };
}

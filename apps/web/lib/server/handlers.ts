/**
 * The /api/* handlers. Every body is a type from @contractreaper/contracts,
 * and every error is { error: { code, message, next? } }.
 *
 * Route files in app/api only re-export these, so they can be tested as
 * plain (Request) => Response functions.
 */
import {
  AnalyseRequest,
  ApprovedInvariant,
  Invariant,
  PatchInvariantRequest,
  RepairSpecRequest,
  ReplayRequest,
  RunRequest,
  type AnalyseResponse,
  type ProjectResponse,
  type RepairSpecResponse,
  type ReplayResponse,
  type RunResponse,
  type Target,
  type TargetVariant,
} from '@contractreaper/contracts';
import { loadCore } from './engine';
import { errorResponse, HttpError, json, readBody } from './http';
import { reaperMode, workspace } from './mode';
import { exclusive, SANDBOX_LIMITS, sandboxAnalysis, sandboxTarget } from './sandbox';

type Handler = (req: Request) => Promise<Response>;

/** Turns thrown errors into the contract's error shape. */
function handle(fn: Handler): Handler {
  return async (req) => {
    try {
      return await fn(req);
    } catch (err) {
      if (err instanceof HttpError) return errorResponse(err.status, err.code, err.message, err.next);
      const { WorkspaceError } = await loadCore();
      if (err instanceof WorkspaceError) {
        const status =
          err.code.startsWith('unknown_') || err.code.endsWith('_not_found') ? 404 : err.code === 'timeout' ? 504 : ['not_approved', 'nothing_approved', 'no_invariants', 'bad_edit'].includes(err.code) ? 409 : 500;
        return errorResponse(status, err.code, err.message, err.next);
      }
      console.error(err);
      return errorResponse(500, 'internal', err instanceof Error ? err.message : 'Something went wrong.');
    }
  };
}

function sandboxVariant(t: Target): TargetVariant {
  if (t === 'local') throw new HttpError(400, 'bad_target', 'The hosted sandbox can only test the bundled sample.', 'Use "sandbox:vulnerable" or "sandbox:patched".');
  return t === 'sandbox:patched' ? 'patched' : 'vulnerable';
}

function localVariant(t: Target): TargetVariant | undefined {
  return t === 'local' ? undefined : t === 'sandbox:patched' ? 'patched' : 'vulnerable';
}

/** The analysed invariant for a failure, as approved by the browser (sandbox only). */
async function sandboxInvariant(invariantId: string, provided?: Invariant): Promise<Invariant> {
  if (provided) {
    if (provided.id !== invariantId) throw new HttpError(400, 'invariant_mismatch', `The failure belongs to ${invariantId}, not ${provided.id}.`);
    const approved = ApprovedInvariant.safeParse(provided);
    if (!approved.success) throw new HttpError(409, 'not_approved', `${provided.id} is not approved.`, 'Approve it before replaying its failures.');
    return approved.data;
  }
  const analysed = (await sandboxAnalysis()).candidates.find((c) => c.id === invariantId);
  if (!analysed) throw new HttpError(404, 'unknown_invariant', `The sandbox has no invariant called ${invariantId}.`);
  return { ...analysed, status: 'approved' };
}

// GET /api/health
export const health: Handler = handle(async () => json({ ok: true }));

// GET /api/project
export const project: Handler = handle(async () => {
  if (reaperMode() === 'sandbox') {
    const analysis = await sandboxAnalysis();
    const { target, seedWallets } = await sandboxTarget();
    const body: ProjectResponse = {
      mode: 'sandbox',
      name: target.name,
      endpoints: analysis.endpoints.map((e) => ({ endpoint: e.endpoint, summary: e.summary ?? e.operationId ?? e.endpoint })),
      fixture: { wallets: seedWallets.map((w) => ({ ...w })) },
    };
    return json(body);
  }
  const ws = await workspace();
  const description = await ws.describeTarget();
  const body: ProjectResponse = {
    mode: 'local',
    name: description.name,
    endpoints: (ws.analysis()?.endpoints ?? []).map((e) => ({ endpoint: e.endpoint as ProjectResponse['endpoints'][number]['endpoint'], summary: e.summary ?? e.operationId ?? e.endpoint })),
    fixture: { wallets: Object.entries(description.balances).map(([id, balance]) => ({ id, owner: id, balance })) },
  };
  return json(body);
});

// POST /api/analyse
export const analyse: Handler = handle(async (req) => {
  await readBody(req, AnalyseRequest);
  if (reaperMode() === 'sandbox') {
    const { evidence, candidates } = await sandboxAnalysis();
    const body: AnalyseResponse = { evidence, candidates };
    return json(body);
  }
  const { analysis, invariants } = await (await workspace()).analyse();
  const body: AnalyseResponse = { evidence: analysis.evidence, candidates: invariants };
  return json(body);
});

// PATCH /api/invariants/:id (local only)
export async function patchInvariant(req: Request, id: string): Promise<Response> {
  return handle(async () => {
    if (reaperMode() === 'sandbox') {
      throw new HttpError(405, 'sandbox_is_stateless', 'The hosted sandbox does not store approvals.', 'Keep approvals in the browser and send them with POST /api/runs.');
    }
    const patch = await readBody(req, PatchInvariantRequest);
    const [updated] = (await workspace()).setStatus([id], patch.status, patch.concurrency !== undefined ? { concurrency: patch.concurrency } : {});
    return json(Invariant.parse(updated));
  })(req);
}

// POST /api/runs
export const runs: Handler = handle(async (req) => {
  const body = await readBody(req, RunRequest);
  if (reaperMode() === 'sandbox') {
    if (body.invariants.length > SANDBOX_LIMITS.maxInvariants) throw new HttpError(400, 'too_many_invariants', `Send at most ${SANDBOX_LIMITS.maxInvariants} invariants per run.`);
    const variant = sandboxVariant(body.target);
    const seed = body.seed ?? Math.floor(Math.random() * 2 ** 31);
    const { runInvariants } = await loadCore();
    const { target } = await sandboxTarget();
    const result: RunResponse = await exclusive(() =>
      runInvariants(target, variant, body.invariants, {
        seed,
        mode: body.mode,
        numRuns: SANDBOX_LIMITS.numRuns,
        bursts: SANDBOX_LIMITS.bursts,
        target: body.target,
        runId: `run_${Date.now().toString(36)}_${variant}`,
      }),
    );
    return json(result);
  }
  const { run, report } = await (await workspace()).run({
    invariantIds: body.invariants.map((i) => i.id),
    mode: body.mode,
    ...(body.seed !== undefined ? { seed: body.seed } : {}),
    ...(localVariant(body.target) ? { variant: localVariant(body.target)! } : {}),
  });
  const result: RunResponse = { run, report };
  return json(result);
});

// POST /api/runs/replay
export const replay: Handler = handle(async (req) => {
  const body = await readBody(req, ReplayRequest);
  if (reaperMode() === 'sandbox') {
    const inv = await sandboxInvariant(body.failure.invariantId, body.invariant);
    const { replayFailure } = await loadCore();
    const { target } = await sandboxTarget();
    const result: ReplayResponse = await exclusive(() => replayFailure(target, sandboxVariant(body.target), inv, body.failure));
    return json(result);
  }
  const variant = localVariant(body.target);
  const result: ReplayResponse = await (await workspace()).replay(body.failure.id, variant);
  return json(result);
});

// POST /api/repair-specs
export const repairSpecs: Handler = handle(async (req) => {
  const body = await readBody(req, RepairSpecRequest);
  if (reaperMode() === 'sandbox') {
    const inv = await sandboxInvariant(body.failure.invariantId, body.invariant);
    const { renderRepairSpec } = await loadCore();
    // Returned for preview and download; the sandbox writes no files.
    const spec: RepairSpecResponse = renderRepairSpec(body.failure, inv, (await sandboxAnalysis()).evidence, SANDBOX_LIMITS.numRuns);
    return json(spec);
  }
  const { path, markdown } = (await workspace()).repair(body.failure.id);
  const spec: RepairSpecResponse = { path, markdown };
  return json(spec);
});

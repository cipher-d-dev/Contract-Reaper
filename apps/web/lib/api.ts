/**
 * The dashboard's API client. Every response is validated against
 * @contractreaper/contracts, so a contract drift fails loudly in the UI.
 *
 * With NEXT_PUBLIC_USE_FIXTURES=1 it serves fixtures/*.json instead of
 * calling the server, with a short delay so loading states show.
 */
import {
  AnalyseResponse,
  ApiError,
  HealthResponse,
  Invariant,
  ProjectResponse,
  RepairSpecResponse,
  ReplayResponse,
  RunResponse,
  type Failure,
  type PatchInvariantRequest,
  type RunMode,
  type Target,
} from '@contractreaper/contracts';
import analyseFixture from '../../../fixtures/analyse.json';
import projectFixture from '../../../fixtures/project.json';
import repairFixture from '../../../fixtures/repair-spec.json';
import replayFixture from '../../../fixtures/replay-patched.json';
import runPatchedFixture from '../../../fixtures/run-patched.json';
import runVulnerableFixture from '../../../fixtures/run-vulnerable.json';

export const USE_FIXTURES = process.env.NEXT_PUBLIC_USE_FIXTURES === '1';

/** An error from the API, in the contract's shape. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly next?: string,
  ) {
    super(message);
  }
}

type Schema<T> = { parse: (v: unknown) => T };

async function call<T>(path: string, schema: Schema<T>, init?: { method: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init?.method ?? 'GET',
      headers: init?.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiRequestError(0, 'network', 'Could not reach the server.', 'Check your connection and try again.');
  }
  const data: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const err = ApiError.safeParse(data);
    if (err.success) throw new ApiRequestError(res.status, err.data.error.code, err.data.error.message, err.data.error.next);
    throw new ApiRequestError(res.status, 'http_error', `The server answered ${res.status}.`);
  }
  return schema.parse(data);
}

const delay = <T>(value: T, ms = 400) => new Promise<T>((r) => setTimeout(() => r(value), ms));

export const api = {
  health: () => (USE_FIXTURES ? delay(HealthResponse.parse({ ok: true }), 100) : call('/api/health', HealthResponse)),

  project: () => (USE_FIXTURES ? delay(ProjectResponse.parse(projectFixture)) : call('/api/project', ProjectResponse)),

  analyse: () => (USE_FIXTURES ? delay(AnalyseResponse.parse(analyseFixture), 600) : call('/api/analyse', AnalyseResponse, { method: 'POST', body: {} })),

  /** Local mode only: the sandbox keeps approvals in the browser. */
  patchInvariant: (id: string, patch: PatchInvariantRequest) => {
    if (USE_FIXTURES) {
      const inv = AnalyseResponse.parse(analyseFixture).candidates.find((c) => c.id === id);
      if (!inv) return Promise.reject(new ApiRequestError(404, 'unknown_invariant', `No invariant called ${id}.`));
      return delay(Invariant.parse({ ...inv, ...patch }));
    }
    return call(`/api/invariants/${encodeURIComponent(id)}`, Invariant, { method: 'PATCH', body: patch });
  },

  /** Takes a few seconds and sends no progress events. Show an indeterminate state, then play the timeline. */
  run: (invariants: Invariant[], target: Target, mode: RunMode, seed?: number) => {
    if (USE_FIXTURES) return delay(RunResponse.parse(target === 'sandbox:patched' ? runPatchedFixture : runVulnerableFixture), 1500);
    return call('/api/runs', RunResponse, { method: 'POST', body: { invariants, target, mode, ...(seed !== undefined ? { seed } : {}) } });
  },

  replay: (failure: Failure, target: Target, invariant?: Invariant) => {
    if (USE_FIXTURES) {
      const result = target === 'sandbox:patched' ? replayFixture : { invariantId: failure.invariantId, status: 'violated', runsTried: 1, failure };
      return delay(ReplayResponse.parse(result), 800);
    }
    return call('/api/runs/replay', ReplayResponse, { method: 'POST', body: { failure, target, ...(invariant ? { invariant } : {}) } });
  },

  repairSpec: (failure: Failure, invariant?: Invariant) =>
    USE_FIXTURES ? delay(RepairSpecResponse.parse(repairFixture)) : call('/api/repair-specs', RepairSpecResponse, { method: 'POST', body: { failure, ...(invariant ? { invariant } : {}) } }),
};

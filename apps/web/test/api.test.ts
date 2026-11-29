import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnalyseResponse, ApiError, ProjectResponse, RepairSpecResponse, ReplayResponse, RunResponse, type Invariant } from '@contractreaper/contracts';
import * as h from '../lib/server/handlers';
import { tempWorkspace } from '../../../packages/cli/test/helpers';

const req = (body?: unknown, method = 'POST') =>
  new Request('http://test/api', { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
const get = () => new Request('http://test/api');

/** Every file under `dir` with its contents, or null when `dir` doesn't exist. */
function snapshot(dir: string): Record<string, string> | null {
  if (!existsSync(dir)) return null;
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    const path = join(dir, name);
    if (statSync(path).isFile()) out[name] = readFileSync(path, 'utf8');
  }
  return out;
}

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  const body = ApiError.parse(await res.json());
  expect(body.error.code).toBe(code);
  return body;
}

describe('sandbox mode', () => {
  let approved: Invariant[];
  beforeAll(async () => {
    delete process.env.REAPER_MODE;
    const { candidates } = AnalyseResponse.parse(await (await h.analyse(req({}))).json());
    approved = candidates.map((c) => ({ ...c, status: 'approved' }));
  });

  it('answers health and project', async () => {
    expect(await (await h.health(get())).json()).toEqual({ ok: true });
    const project = ProjectResponse.parse(await (await h.project(get())).json());
    expect(project.mode).toBe('sandbox');
    expect(project.fixture.wallets.map((w) => w.id)).toEqual(['w1', 'w2']);
    expect(project.endpoints).toHaveLength(5);
  });

  it('analyses the bundled OpenAPI file', async () => {
    const body = AnalyseResponse.parse(await (await h.analyse(req({}))).json());
    expect(body.candidates.map((c) => c.id)).toContain('inv_nonneg_withdraw');
    expect(body.candidates.every((c) => c.status === 'candidate')).toBe(true);
  });

  it('runs approved invariants, replays green on patched, and returns a repair spec', async () => {
    const res = await h.runs(req({ invariants: approved, target: 'sandbox:vulnerable', mode: 'scheduler', seed: 1729 }));
    expect(res.status).toBe(200);
    const { run, report } = RunResponse.parse(await res.json());
    expect(report.summary).toEqual({ held: 2, violated: 3 });
    expect(run.target).toBe('sandbox:vulnerable');
    const failure = run.results.find((r) => r.invariantId === 'inv_nonneg_withdraw')!.failure!;

    const red = ReplayResponse.parse(await (await h.replay(req({ failure, target: 'sandbox:vulnerable' }))).json());
    expect(red.status).toBe('violated');
    const green = ReplayResponse.parse(await (await h.replay(req({ failure, target: 'sandbox:patched' }))).json());
    expect(green.status).toBe('held');

    // The repo commits a .kiro/ folder, so "writes nothing" means it is unchanged.
    const before = snapshot(join(process.cwd(), '.kiro'));
    const spec = RepairSpecResponse.parse(await (await h.repairSpecs(req({ failure }))).json());
    expect(spec.path).toBe('.kiro/specs/fix-inv_nonneg_withdraw/bugfix.md');
    expect(spec.markdown).toContain('openapi.yaml');
    expect(snapshot(join(process.cwd(), '.kiro'))).toEqual(before); // the sandbox writes nothing
  });

  it('holds everything on the patched variant', async () => {
    const { report } = RunResponse.parse(await (await h.runs(req({ invariants: approved, target: 'sandbox:patched', mode: 'scheduler', seed: 3 }))).json());
    expect(report.summary.violated).toBe(0);
  });

  it('rejects bad requests in the contract error shape', async () => {
    await expectError(await h.runs(req('not json')), 400, 'invalid_json');
    await expectError(await h.runs(req({ invariants: [], target: 'sandbox:vulnerable', mode: 'scheduler' })), 400, 'invalid_body');
    await expectError(await h.runs(req({ invariants: [{ ...approved[0], status: 'candidate' }], target: 'sandbox:vulnerable', mode: 'scheduler' })), 400, 'invalid_body');
    await expectError(await h.runs(req({ invariants: approved, target: 'local', mode: 'scheduler' })), 400, 'bad_target');
    await expectError(await h.analyse(req({ extra: 1 })), 400, 'invalid_body');
    const patch = await expectError(await h.patchInvariant(req({ status: 'approved' }, 'PATCH'), 'inv_nonneg_withdraw'), 405, 'sandbox_is_stateless');
    expect(patch.error.next).toMatch(/POST \/api\/runs/);
  });

  it('refuses a replay with an unapproved or mismatched invariant', async () => {
    const { run } = RunResponse.parse(await (await h.runs(req({ invariants: approved, target: 'sandbox:vulnerable', mode: 'scheduler', seed: 1729 }))).json());
    const failure = run.results.find((r) => r.failure)!.failure!;
    const own = approved.find((i) => i.id === failure.invariantId)!;
    await expectError(await h.replay(req({ failure, target: 'sandbox:patched', invariant: { ...own, status: 'candidate' } })), 409, 'not_approved');
    const other = approved.find((i) => i.id !== failure.invariantId)!;
    await expectError(await h.replay(req({ failure, target: 'sandbox:patched', invariant: other })), 400, 'invariant_mismatch');
  });

  it('runs one at a time', async () => {
    const body = { invariants: approved, target: 'sandbox:vulnerable', mode: 'scheduler' };
    const [a, b] = await Promise.all([h.runs(req(body)), h.runs(req(body))]);
    expect([a.status, b.status].sort()).toEqual([200, 429]);
  });
});

describe('local mode', () => {
  const temp = tempWorkspace();
  beforeAll(async () => {
    process.env.REAPER_MODE = 'local';
    process.env.REAPER_WORKSPACE = temp.root;
    const { Workspace } = await import('@contractreaper/core');
    new Workspace(temp.root).init('wallet-api/src/reaper.config.ts');
  });
  afterAll(() => {
    delete process.env.REAPER_MODE;
    delete process.env.REAPER_WORKSPACE;
    temp.cleanup();
  });

  it('runs the whole loop against a project on disk', async () => {
    const project = ProjectResponse.parse(await (await h.project(get())).json());
    expect(project).toMatchObject({ mode: 'local', name: 'Wallet API (bundled sample)' });
    expect(project.fixture.wallets).toEqual([
      { id: 'w1', owner: 'w1', balance: 500_000 },
      { id: 'w2', owner: 'w2', balance: 200_000 },
    ]);

    const { candidates } = AnalyseResponse.parse(await (await h.analyse(req({}))).json());
    const inv = candidates.find((c) => c.id === 'inv_nonneg_withdraw')!;

    // Not approved yet: the stored state decides, not the request body.
    await expectError(await h.runs(req({ invariants: [{ ...inv, status: 'approved' }], target: 'local', mode: 'scheduler' })), 409, 'not_approved');

    const patched = await h.patchInvariant(req({ status: 'approved', concurrency: 2 }, 'PATCH'), inv.id);
    expect((await patched.json()).status).toBe('approved');

    const { run } = RunResponse.parse(await (await h.runs(req({ invariants: [{ ...inv, status: 'approved' }], target: 'local', mode: 'scheduler', seed: 1729 }))).json());
    const failure = run.results[0]!.failure!;
    expect(failure.id).toBe('fail_nonneg_withdraw_1729');

    const spec = RepairSpecResponse.parse(await (await h.repairSpecs(req({ failure }))).json());
    expect(existsSync(join(temp.root, spec.path))).toBe(true);

    expect(ReplayResponse.parse(await (await h.replay(req({ failure, target: 'local' }))).json()).status).toBe('violated');
    temp.fixWithdraw();
    expect(ReplayResponse.parse(await (await h.replay(req({ failure, target: 'local' }))).json()).status).toBe('held');
  });

  it('maps workspace errors to HTTP statuses', async () => {
    await expectError(await h.patchInvariant(req({ status: 'approved' }, 'PATCH'), 'inv_nope'), 404, 'unknown_invariant');
    const fake = { id: 'fail_nope', invariantId: 'inv_nonneg_withdraw', seed: 1, path: '0', steps: [{ actor: 'A', request: { method: 'GET', path: '/' }, response: { status: 200, body: null } }], schedule: [], timeline: [], expected: 'x', actual: 'y', epitaph: 'z' };
    await expectError(await h.repairSpecs(req({ failure: fake })), 404, 'unknown_failure');
  });
});

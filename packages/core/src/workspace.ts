/**
 * Local mode: the state the CLI, the MCP server and the Kiro hook share,
 * kept as JSON files in .contractreaper/ so it's git-diffable and readable
 * by every door.
 *
 *   .contractreaper/config.json     which target and variant to test
 *   .contractreaper/evidence.json   what analysis found
 *   .contractreaper/invariants.json candidates and their approval status
 *   .contractreaper/runs/<id>.json  each run and its report
 *   .contractreaper/reports/<id>.md the Reaper Report as Markdown
 *   .kiro/specs/fix-<id>/bugfix.md  bugfix specs written by `repair`
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
  Evidence,
  Invariant,
  InvariantResult,
  RepairSpec,
  RunMode,
  RunResponse,
  type Failure,
  type InvariantStatus,
  type TargetVariant,
} from '@contractreaper/contracts';
import { analyseOpenApi, type AnalysedEndpoint } from './analyse.js';
import { isInside, toPosix } from './paths.js';
import { renderRepairSpec } from './repair.js';
import type { RunOptions } from './runner.js';
import type { TargetDescription, WorkerRequest, WorkerResponse } from './worker.js';

/** An error a person can act on: `code` for tools, `message` and `next` for people. */
export class WorkspaceError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly next?: string,
  ) {
    super(message);
  }
}

export const WorkspaceConfig = z
  .object({
    /** Path to the target's reaper.config.ts, relative to the workspace root. */
    target: z.string().min(1),
    variant: z.enum(['vulnerable', 'patched']).default('vulnerable'),
  })
  .strict();
export type WorkspaceConfig = z.infer<typeof WorkspaceConfig>;

/** Where the bundled sample's adapter lives in this repo. */
export const BUNDLED_TARGET = 'packages/wallet-api/src/reaper.config.ts';

const RunFile = RunResponse;

export interface StoredAnalysis {
  target: string;
  openapi: string;
  endpoints: AnalysedEndpoint[];
  evidence: Evidence[];
  warnings: string[];
}

const StoredAnalysisSchema = z.object({
  target: z.string(),
  openapi: z.string(),
  endpoints: z.array(z.object({ endpoint: z.string(), operationId: z.string().optional(), summary: z.string().optional() })),
  evidence: z.array(Evidence),
  warnings: z.array(z.string()),
});

export interface WorkspaceRunOptions {
  seed?: number;
  numRuns?: number;
  mode?: RunMode;
  variant?: TargetVariant;
  /** Run only these approved invariants; default all approved. */
  invariantIds?: string[];
  timeoutMs?: number;
}

const WORKER_TIMEOUT_MS = 120_000;

function workerEntry(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const js = join(here, 'worker.js');
  return existsSync(js) ? js : join(here, 'worker.ts');
}

function readJson<T>(file: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, what: string): T {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new WorkspaceError('corrupt_state', `${what} at ${file} is not valid JSON: ${(err as Error).message}`, 'Fix or delete the file, then run `reaper analyse` again.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new WorkspaceError('corrupt_state', `${what} at ${file} does not match the expected shape: ${parsed.error.issues[0]?.message}`, 'Fix or delete the file, then run `reaper analyse` again.');
  }
  return parsed.data;
}

function writeJson(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

/** An invariant's definition without the fields a person may edit. */
function definition(inv: Invariant): string {
  const { status: _s, ...rest } = inv as Invariant & { concurrency?: number; repeats?: number };
  delete (rest as { concurrency?: number }).concurrency;
  delete (rest as { repeats?: number }).repeats;
  return JSON.stringify(rest, Object.keys(rest).sort());
}

/** A short, sortable timestamp for run ids: 20261128T120000Z. */
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

export class Workspace {
  readonly root: string;
  readonly dir: string;

  constructor(root: string) {
    this.root = resolve(root);
    this.dir = join(this.root, '.contractreaper');
  }

  private path(...parts: string[]) {
    return join(this.dir, ...parts);
  }

  // ------------------------------------------------------------ config

  /** Writes config.json. Refuses a target outside the workspace. */
  init(target = BUNDLED_TARGET, variant: TargetVariant = 'vulnerable'): WorkspaceConfig {
    const abs = resolve(this.root, target);
    if (!isInside(this.root, abs)) throw new WorkspaceError('target_outside_workspace', `${target} is outside ${this.root}.`, 'Point --target at a reaper.config.ts inside this project.');
    if (!existsSync(abs)) throw new WorkspaceError('target_not_found', `No target adapter at ${target}.`, 'Create a reaper.config.ts that default-exports a TargetConfig, or use the bundled sample.');
    const config: WorkspaceConfig = { target: toPosix(relative(this.root, abs)), variant };
    writeJson(this.path('config.json'), config);
    return config;
  }

  config(): WorkspaceConfig {
    const file = this.path('config.json');
    if (existsSync(file)) return readJson(file, WorkspaceConfig, 'The workspace config');
    if (existsSync(join(this.root, BUNDLED_TARGET))) return { target: BUNDLED_TARGET, variant: 'vulnerable' };
    throw new WorkspaceError('not_initialised', `${this.root} has no .contractreaper/config.json.`, 'Run `reaper init --target <path to reaper.config.ts>`.');
  }

  private targetPath(): string {
    const abs = resolve(this.root, this.config().target);
    if (!existsSync(abs)) throw new WorkspaceError('target_not_found', `The configured target ${this.config().target} does not exist.`, 'Run `reaper init --target <path>` again.');
    return abs;
  }

  // ------------------------------------------------------------ worker

  private callWorker<T>(req: WorkerRequest, timeoutMs = WORKER_TIMEOUT_MS): Promise<T> {
    const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
    return new Promise<T>((resolvePromise, reject) => {
      const child = spawn(process.execPath, ['--import', tsx, workerEntry()], {
        cwd: this.root,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, NODE_NO_WARNINGS: '1' },
      });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new WorkspaceError('timeout', `The run took longer than ${Math.round(timeoutMs / 1000)}s and was stopped.`, 'Lower --runs, or check the target for a request that never answers.'));
      }, timeoutMs);
      child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
      child.stderr.on('data', (d: Buffer) => (err += d.toString('utf8')));
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(new WorkspaceError('worker_failed', `Could not start the engine: ${e.message}`));
      });
      child.on('close', () => {
        clearTimeout(timer);
        const last = out.trim().split('\n').at(-1);
        let res: WorkerResponse | undefined;
        try {
          res = last ? (JSON.parse(last) as WorkerResponse) : undefined;
        } catch {
          res = undefined;
        }
        if (!res) {
          reject(new WorkspaceError('worker_failed', `The engine exited without a result.${err.trim() ? ` ${err.trim().split('\n').slice(-5).join(' ')}` : ''}`));
        } else if (!res.ok) {
          reject(new WorkspaceError(res.error.code, res.error.message));
        } else {
          resolvePromise(res.result as T);
        }
      });
      child.stdin.end(JSON.stringify(req));
    });
  }

  describeTarget(): Promise<TargetDescription> {
    return this.callWorker<TargetDescription>({ op: 'describe', target: this.targetPath() });
  }

  // ------------------------------------------------------------ analyse and approve

  /**
   * Reads the target's OpenAPI file and proposes candidates. Keeps the
   * status of a candidate whose definition hasn't changed, so re-analysing
   * doesn't undo approvals; a changed definition goes back to `candidate`.
   */
  async analyse(): Promise<{ analysis: StoredAnalysis; invariants: Invariant[]; added: string[]; reset: string[] }> {
    const target = await this.describeTarget();
    if (!existsSync(target.openapi)) {
      throw new WorkspaceError('openapi_not_found', `The target says its OpenAPI file is ${target.openapi}, but it does not exist.`, 'Fix `openapi` in reaper.config.ts.');
    }
    const openapiRel = toPosix(relative(this.root, target.openapi));
    let result;
    try {
      result = analyseOpenApi(openapiRel, readFileSync(target.openapi, 'utf8'));
    } catch (err) {
      throw new WorkspaceError('invalid_openapi', (err as Error).message, 'Fix the OpenAPI file and run `reaper analyse` again.');
    }

    const previous = new Map(this.invariants().map((i) => [i.id, i]));
    const added: string[] = [];
    const reset: string[] = [];
    const invariants = result.candidates.map((c) => {
      const old = previous.get(c.id);
      if (!old) {
        added.push(c.id);
        return c;
      }
      // A person's edits (status, concurrency, repeats) survive; any other change resets approval.
      if (definition(c) !== definition(old)) {
        reset.push(c.id);
        return c;
      }
      return old;
    });

    const analysis: StoredAnalysis = {
      target: this.config().target,
      openapi: openapiRel,
      endpoints: result.endpoints,
      evidence: result.evidence,
      warnings: result.warnings,
    };
    writeJson(this.path('evidence.json'), analysis);
    this.saveInvariants(invariants);
    return { analysis, invariants, added, reset };
  }

  analysis(): StoredAnalysis | undefined {
    const file = this.path('evidence.json');
    return existsSync(file) ? (readJson(file, StoredAnalysisSchema, 'The analysis') as StoredAnalysis) : undefined;
  }

  invariants(): Invariant[] {
    const file = this.path('invariants.json');
    return existsSync(file) ? readJson(file, z.array(Invariant), 'The invariants') : [];
  }

  private saveInvariants(invariants: Invariant[]) {
    writeJson(this.path('invariants.json'), invariants.map((i) => Invariant.parse(i)));
  }

  /** Approve, reject or reset invariants. Only a person should call this; the MCP server does not expose it. */
  setStatus(ids: string[], status: InvariantStatus, edit: { concurrency?: number; repeats?: number } = {}): Invariant[] {
    const all = this.invariants();
    if (all.length === 0) throw new WorkspaceError('no_invariants', 'There are no invariants yet.', 'Run `reaper analyse` first.');
    const missing = ids.filter((id) => !all.some((i) => i.id === id));
    if (missing.length) throw new WorkspaceError('unknown_invariant', `No invariant called ${missing.join(', ')}.`, 'Run `reaper list` to see the ids.');
    const changed: Invariant[] = [];
    const next = all.map((inv) => {
      if (!ids.includes(inv.id)) return inv;
      let updated: Invariant = { ...inv, status };
      if (edit.concurrency !== undefined) {
        if (updated.family !== 'non_negative_balance') throw new WorkspaceError('bad_edit', `${inv.id} has no concurrency setting.`);
        updated = { ...updated, concurrency: edit.concurrency };
      }
      if (edit.repeats !== undefined) {
        if (updated.family !== 'idempotency') throw new WorkspaceError('bad_edit', `${inv.id} has no repeats setting.`);
        updated = { ...updated, repeats: edit.repeats };
      }
      const parsed = Invariant.safeParse(updated);
      if (!parsed.success) throw new WorkspaceError('bad_edit', `${inv.id}: ${parsed.error.issues[0]?.message}`);
      changed.push(parsed.data);
      return parsed.data;
    });
    this.saveInvariants(next);
    return changed;
  }

  /** Approves every high-confidence candidate. */
  approveRecommended(): Invariant[] {
    const ids = this.invariants().filter((i) => i.status === 'candidate' && i.confidence === 'high').map((i) => i.id);
    return ids.length ? this.setStatus(ids, 'approved') : [];
  }

  // ------------------------------------------------------------ run and replay

  async run(options: WorkspaceRunOptions = {}): Promise<RunResponse & { reportPath: string }> {
    const config = this.config();
    const variant = options.variant ?? config.variant;
    let approved = this.invariants().filter((i) => i.status === 'approved');
    if (options.invariantIds?.length) {
      const unknown = options.invariantIds.filter((id) => !approved.some((i) => i.id === id));
      if (unknown.length) {
        throw new WorkspaceError('not_approved', `${unknown.join(', ')} ${unknown.length === 1 ? 'is' : 'are'} not approved (or does not exist).`, 'A person must approve invariants with `reaper approve <id>` before they can run.');
      }
      approved = approved.filter((i) => options.invariantIds!.includes(i.id));
    }
    if (approved.length === 0) {
      throw new WorkspaceError('nothing_approved', 'No invariants are approved, so there is nothing to run.', 'Review the candidates with `reaper list`, then `reaper approve <id>` or `reaper approve --all-recommended`.');
    }
    const now = new Date();
    const seed = options.seed ?? Math.floor(Math.random() * 2 ** 31);
    const runOptions: RunOptions = {
      seed,
      numRuns: options.numRuns ?? 100,
      mode: options.mode ?? 'scheduler',
      runId: `run_${stamp(now)}_${variant}`,
      target: `sandbox:${variant}`,
    };
    const result = await this.callWorker<unknown>(
      { op: 'run', target: this.targetPath(), variant, invariants: approved, options: runOptions },
      options.timeoutMs,
    );
    const parsed = RunFile.parse(result);
    writeJson(this.path('runs', `${parsed.run.id}.json`), parsed);
    const reportPath = this.path('reports', `${parsed.run.id}.md`);
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, parsed.report.markdown + '\n');
    return { ...parsed, reportPath: toPosix(relative(this.root, reportPath)) };
  }

  runs(): RunResponse[] {
    const dir = this.path('runs');
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => readJson(join(dir, f), RunFile, 'A saved run'));
  }

  latestRun(): RunResponse | undefined {
    return this.runs().at(-1);
  }

  /** The newest saved failure with this id, with its run and invariant. */
  findFailure(failureId: string): { failure: Failure; run: RunResponse; invariant: Invariant } {
    for (const run of this.runs().reverse()) {
      const result = run.run.results.find((r) => r.failure?.id === failureId);
      if (result?.failure) {
        const invariant = this.invariants().find((i) => i.id === result.invariantId);
        if (!invariant) throw new WorkspaceError('unknown_invariant', `${result.invariantId} is no longer in invariants.json.`, 'Run `reaper analyse` again.');
        return { failure: result.failure, run, invariant };
      }
    }
    throw new WorkspaceError('unknown_failure', `No saved failure called ${failureId}.`, 'Run the tests first, then use a failure id from the report.');
  }

  /** Replays a saved failure with its seed and path, against the target's current code. */
  async replay(failureId: string, variant?: TargetVariant): Promise<InvariantResult> {
    const { failure, invariant } = this.findFailure(failureId);
    if (invariant.status !== 'approved') {
      throw new WorkspaceError('not_approved', `${invariant.id} is no longer approved.`, 'Approve it again to replay its failures.');
    }
    const result = await this.callWorker<unknown>({
      op: 'replay',
      target: this.targetPath(),
      variant: variant ?? this.config().variant,
      invariant,
      failure,
    });
    return InvariantResult.parse(result);
  }

  // ------------------------------------------------------------ repair

  /** Writes a Kiro bugfix spec. Only ever writes .kiro/specs/fix-<id>/bugfix.md inside this workspace. */
  repair(failureId: string): RepairSpec & { written: boolean } {
    const { failure, invariant, run } = this.findFailure(failureId);
    const spec = RepairSpec.parse(renderRepairSpec(failure, invariant, this.analysis()?.evidence ?? [], run.run.numRuns));
    const abs = resolve(this.root, spec.path);
    if (!isInside(join(this.root, '.kiro', 'specs'), abs)) {
      throw new WorkspaceError('unsafe_path', `Refusing to write ${spec.path} outside .kiro/specs/.`);
    }
    const existed = existsSync(abs);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, spec.markdown);
    return { ...spec, written: !existed };
  }

  // ------------------------------------------------------------ summary

  summary() {
    const config = this.config();
    const analysis = this.analysis();
    const invariants = this.invariants();
    const last = this.latestRun();
    const count = (s: InvariantStatus) => invariants.filter((i) => i.status === s).length;
    return {
      root: this.root,
      target: config.target,
      variant: config.variant,
      analysed: analysis !== undefined,
      openapi: analysis?.openapi,
      endpoints: analysis?.endpoints.map((e) => e.endpoint) ?? [],
      invariants: { candidate: count('candidate'), approved: count('approved'), rejected: count('rejected') },
      lastRun: last
        ? {
            id: last.run.id,
            target: last.run.target,
            seed: last.run.seed,
            held: last.report.summary.held,
            violated: last.report.summary.violated,
            failures: last.run.results.flatMap((r) => (r.failure ? [{ id: r.failure.id, invariantId: r.invariantId, epitaph: r.failure.epitaph }] : [])),
          }
        : undefined,
    };
  }
}

/**
 * Runs one engine job in a child process, so every run loads the target's
 * current source (with tsx) and a hung target can be killed.
 *
 * Reads one JSON request on stdin, writes one JSON response on stdout.
 */
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Failure, Invariant, TargetConfig, TargetVariant } from '@contractreaper/contracts';
import { replayFailure, runInvariants, type RunOptions } from './runner.js';
import { findPackageRoot } from './paths.js';

export type WorkerRequest =
  | { op: 'describe'; target: string }
  | { op: 'run'; target: string; variant: TargetVariant; invariants: Invariant[]; options: RunOptions }
  | { op: 'replay'; target: string; variant: TargetVariant; invariant: Invariant; failure: Failure };

export type WorkerResponse = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } };

export interface TargetDescription {
  name: string;
  root: string;
  openapi: string;
  sources: string[];
  boundaries: string[];
  /** Balances right after seeding, keyed by account id. */
  balances: Record<string, number>;
}

async function loadTarget(path: string): Promise<TargetConfig> {
  const mod = (await import(pathToFileURL(path).href)) as { default?: TargetConfig };
  const config = mod.default;
  if (!config || typeof config.createApp !== 'function' || typeof config.createDb !== 'function') {
    throw new Error(`${path} must default-export a TargetConfig (createDb, seed, balances, createApp, ...).`);
  }
  return config;
}

async function handle(req: WorkerRequest): Promise<unknown> {
  const target = await loadTarget(req.target);
  switch (req.op) {
    case 'describe': {
      const root = findPackageRoot(dirname(req.target));
      const db = target.createDb();
      let balances: Record<string, number>;
      try {
        target.seed(db);
        balances = target.balances(db);
      } finally {
        db.close();
      }
      const d: TargetDescription = {
        name: target.name,
        root,
        openapi: resolve(root, target.openapi),
        sources: target.sources,
        boundaries: target.boundaries,
        balances,
      };
      return d;
    }
    case 'run':
      return runInvariants(target, req.variant, req.invariants, req.options);
    case 'replay':
      return replayFailure(target, req.variant, req.invariant, req.failure);
  }
}

async function main() {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  let response: WorkerResponse;
  try {
    const req = JSON.parse(Buffer.concat(chunks).toString('utf8')) as WorkerRequest;
    response = { ok: true, result: await handle(req) };
  } catch (err) {
    response = { ok: false, error: { code: 'engine_error', message: err instanceof Error ? err.message : String(err) } };
  }
  process.stdout.write(JSON.stringify(response) + '\n', () => process.exit(0));
}

void main();

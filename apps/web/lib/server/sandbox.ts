/**
 * Sandbox mode: the bundled Wallet API, run in this process. Stateless: the
 * browser holds approvals and sends them with each request, so nothing is
 * stored on the server and a restart loses nothing.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Analysis } from '@contractreaper/core';
import { loadCore, loadWalletApi } from './engine';
import { HttpError } from './http';

export async function sandboxTarget() {
  const { reaperConfig, SEED_WALLETS } = await loadWalletApi();
  return { target: reaperConfig, seedWallets: SEED_WALLETS };
}

/** Path shown in evidence, as it appears in the repo. */
const OPENAPI_LABEL = 'packages/wallet-api/openapi.yaml';

let cached: Analysis | undefined;

export async function sandboxAnalysis(): Promise<Analysis> {
  if (!cached) {
    const { analyseOpenApi } = await loadCore();
    const spec = ['@contractreaper', 'wallet-api', 'openapi.yaml'].join('/');
    const file = createRequire(import.meta.url).resolve(/* turbopackIgnore: true */ spec);
    cached = analyseOpenApi(OPENAPI_LABEL, readFileSync(file, 'utf8'));
  }
  return cached;
}

/**
 * One run at a time. A run is CPU-bound for a few seconds; queueing more on
 * a small hosted instance would only make every request time out.
 */
let busy = false;

export async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (busy) throw new HttpError(429, 'busy', 'Another run is in progress.', 'Wait a few seconds and try again.');
  busy = true;
  try {
    return await fn();
  } finally {
    busy = false;
  }
}

/** Sandbox limits, so one request can't tie the server up. */
export const SANDBOX_LIMITS = { numRuns: 100, bursts: 50, maxInvariants: 10 } as const;

import type { TargetDeps } from '@contractreaper/contracts';
import type { WalletDb } from './db.js';

/** A handler's result. The router sends it as JSON. */
export interface Result {
  status: number;
  body: unknown;
}

export interface AppContext {
  db: WalletDb;
  deps: TargetDeps;
  /** Idempotent requests still running, keyed by scoped key. Per app instance. */
  inflight: Map<string, Promise<Result>>;
}

export function errorResult(status: number, code: string, message: string): Result {
  return { status, body: { error: { code, message } } };
}

export const notFound = (walletId: string): Result =>
  errorResult(404, 'wallet_not_found', `No wallet with id ${walletId}.`);

export const insufficientFunds = (walletId: string): Result =>
  errorResult(409, 'insufficient_funds', `Wallet ${walletId} does not have enough money.`);

/** Appends a ledger entry and returns its id. */
export function recordTransaction(ctx: AppContext, walletId: string, type: string, amount: number): string {
  const id = ctx.deps.ids('tx');
  ctx.db
    .prepare('INSERT INTO transactions (id, wallet_id, type, amount, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, walletId, type, amount, ctx.deps.clock());
  return id;
}

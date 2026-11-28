import express, { type NextFunction, type Request, type Response } from 'express';
import type { TargetDeps, TargetVariant } from '@contractreaper/contracts';
import { errorResult, notFound, type AppContext, type Result } from './context.js';
import { findWallet, type WalletDb } from './db.js';
import type { VariantHandlers } from './handlers.js';
import { idempotent } from './idempotency.js';
import { patched } from './patched/index.js';
import { vulnerable } from './vulnerable/index.js';

/** Largest single amount accepted: ₦1,000,000,000.00 in kobo. */
export const MAX_AMOUNT = 100_000_000_000;

class BadRequest extends Error {}

function parseAmount(value: unknown, field = 'amount'): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_AMOUNT) {
    throw new BadRequest(`${field} must be a whole number of kobo between 1 and ${MAX_AMOUNT}.`);
  }
  return value;
}

function parseId(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
    throw new BadRequest(`${field} must be a wallet id.`);
  }
  return value;
}

function body(req: Request): Record<string, unknown> {
  return typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
}

function idempotencyKey(req: Request, scope: string): string | undefined {
  const key = req.get('Idempotency-Key');
  if (key === undefined) return undefined;
  if (key.length === 0 || key.length > 255) throw new BadRequest('Idempotency-Key must be 1 to 255 characters.');
  return `${scope}:${key}`;
}

function route(fn: (req: Request) => Promise<Result> | Result) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve()
      .then(() => fn(req))
      .then((r) => res.status(r.status).json(r.body))
      .catch(next);
  };
}

export interface CreateAppOptions {
  db: WalletDb;
  deps: TargetDeps;
  variant: TargetVariant;
}

export function createApp({ db, deps, variant }: CreateAppOptions): express.Express {
  const ctx: AppContext = { db, deps, inflight: new Map() };
  const h: VariantHandlers = variant === 'patched' ? patched : vulnerable;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.post(
    '/wallets',
    route((req) => {
      const owner = body(req).owner;
      if (typeof owner !== 'string' || owner.length === 0 || owner.length > 100) {
        throw new BadRequest('owner must be a name of 1 to 100 characters.');
      }
      const id = deps.ids('w');
      db.prepare('INSERT INTO wallets (id, owner, balance) VALUES (?, ?, 0)').run(id, owner);
      return { status: 201, body: { id, owner, balance: 0 } };
    }),
  );

  app.get(
    '/wallets/:id',
    route((req) => {
      const wallet = findWallet(db, req.params.id!);
      return wallet ? { status: 200, body: wallet } : notFound(req.params.id!);
    }),
  );

  app.post(
    '/wallets/:id/deposit',
    route((req) => {
      const id = req.params.id!;
      return h.deposit(ctx, id, parseAmount(body(req).amount), idempotencyKey(req, `deposit:${id}`));
    }),
  );

  // Withdraw idempotency is implemented correctly in both variants.
  app.post(
    '/wallets/:id/withdraw',
    route((req) => {
      const id = req.params.id!;
      const amount = parseAmount(body(req).amount);
      return idempotent(ctx, idempotencyKey(req, `withdraw:${id}`), () => h.withdraw(ctx, id, amount));
    }),
  );

  app.post(
    '/transfers',
    route((req) => {
      const b = body(req);
      const fromWalletId = parseId(b.fromWalletId, 'fromWalletId');
      const toWalletId = parseId(b.toWalletId, 'toWalletId');
      if (fromWalletId === toWalletId) throw new BadRequest('fromWalletId and toWalletId must differ.');
      return h.transfer(ctx, { fromWalletId, toWalletId, amount: parseAmount(b.amount) });
    }),
  );

  app.use((req, res) => {
    const r = errorResult(404, 'not_found', `No route for ${req.method} ${req.path}.`);
    res.status(r.status).json(r.body);
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    let r: Result;
    if (err instanceof BadRequest) r = errorResult(400, 'bad_request', err.message);
    else if (err instanceof SyntaxError || (err as { type?: string })?.type === 'entity.parse.failed') {
      r = errorResult(400, 'bad_request', 'Request body must be valid JSON.');
    } else r = errorResult(500, 'internal', err instanceof Error ? err.message : 'Something went wrong.');
    res.status(r.status).json(r.body);
  });

  return app;
}

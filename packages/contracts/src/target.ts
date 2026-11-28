/**
 * The target adapter. An API opts in to ContractReaper with a reaper.config.ts
 * at its root whose default export matches TargetConfig. Plain TypeScript,
 * not Zod: it holds functions, not data.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

/** Anything that handles a Node request, e.g. an Express app. */
export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

/** Logs every balance read and write. The engine turns this into Failure.timeline. */
export interface BalanceRecorder {
  balance(op: 'read' | 'write', walletId: string, balance: number): void;
}

/** Async steps the scheduler may reorder or make throw. */
export interface TargetBoundaries {
  fraudCheck(input: { walletId: string; amount: number }): Promise<void>;
  auditLog(entry: Record<string, unknown>): Promise<void>;
}

export interface TargetDeps extends TargetBoundaries {
  /** Injected so replays produce byte-identical output. */
  clock(): string;
  /** Returns the next id for a prefix, e.g. ids('tx') -> "tx_0001". */
  ids(prefix: string): string;
  recorder: BalanceRecorder;
}

export type TargetVariant = 'vulnerable' | 'patched';

/** The minimal synchronous SQLite surface a target needs (better-sqlite3 fits). */
export interface TargetDatabase {
  exec(sql: string): unknown;
  close(): unknown;
}

export interface TargetConfig<Db extends TargetDatabase = TargetDatabase> {
  name: string;
  /** Path to the OpenAPI file, relative to the target package root. */
  openapi: string;
  /** Globs for handler files, relative to the target package root. */
  sources: string[];
  /** A fresh, empty, schema-ready database. */
  createDb(): Db;
  /** Loads the starting fixture. */
  seed(db: Db): void;
  /** Every account's balance in kobo, keyed by id. The engine checks invariants against this. */
  balances(db: Db): Record<string, number>;
  createApp(options: { db: Db; deps: TargetDeps; variant: TargetVariant }): RequestHandler;
  /** Names of the injected async steps the scheduler may reorder. */
  boundaries: Array<keyof TargetBoundaries>;
}

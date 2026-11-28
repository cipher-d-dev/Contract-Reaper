import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach } from 'vitest';
import type { TargetDeps, TargetVariant } from '@contractreaper/contracts';
import { createApp, createDb, createIds, seed, type WalletDb } from '../src/index.js';

interface Pending {
  name: string;
  resolve: () => void;
  reject: (err: Error) => void;
}

/**
 * Holds every fraudCheck and auditLog call until the test releases it, so a
 * test can force an exact interleaving. A stand-in for fast-check's scheduler.
 */
export function createGate() {
  const pending: Pending[] = [];
  const boundary = (name: string) => () =>
    new Promise<void>((resolve, reject) => {
      pending.push({ name, resolve, reject });
    });
  return {
    fraudCheck: boundary('fraudCheck'),
    auditLog: boundary('auditLog'),
    get count() {
      return pending.length;
    },
    /** Waits until n calls are parked at a boundary. */
    async waitFor(n: number) {
      const deadline = Date.now() + 5000;
      while (pending.length < n && Date.now() < deadline) await new Promise((r) => setTimeout(r, 1));
      if (pending.length < n) throw new Error(`only ${pending.length} of ${n} calls reached a boundary`);
    },
    /** Lets the oldest parked call continue. */
    releaseNext() {
      const p = pending.shift();
      if (!p) throw new Error('nothing to release');
      p.resolve();
    },
    /** Makes the oldest parked call throw. */
    failNext(message: string) {
      const p = pending.shift();
      if (!p) throw new Error('nothing to fail');
      p.reject(new Error(message));
    },
  };
}

export type Gate = ReturnType<typeof createGate>;

export interface Harness {
  db: WalletDb;
  gate: Gate;
  events: Array<{ op: 'read' | 'write'; walletId: string; balance: number }>;
  request(method: 'GET' | 'POST', url: string, payload?: unknown, headers?: Record<string, string>): Promise<{ status: number; body: any }>;
}

export function createHarness(variant: TargetVariant, gated = true): Harness {
  const db = createDb();
  seed(db);
  const gate = createGate();
  const events: Harness['events'] = [];
  const deps: TargetDeps = {
    fraudCheck: gated ? gate.fraudCheck : async () => {},
    auditLog: gated ? gate.auditLog : async () => {},
    clock: () => '2026-11-28T12:00:00.000Z',
    ids: createIds(),
    recorder: { balance: (op, walletId, balance) => events.push({ op, walletId, balance }) },
  };
  const app = createApp({ db, deps, variant });
  let base: Promise<string> | undefined;
  const start = () =>
    new Promise<string>((resolve) => {
      const server = createServer(app);
      open.add(server);
      server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
    });
  return {
    db,
    gate,
    events,
    async request(method, url, payload, headers) {
      base ??= start();
      const res = await fetch((await base) + url, {
        method,
        headers: { ...(payload === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      return { status: res.status, body: await res.json() };
    },
  };
}

/**
 * Requests go over loopback HTTP. light-my-request was tried first, but on an
 * Express app it rewrites Express's shared request prototype, which breaks
 * every real HTTP server in the same process.
 */
const open = new Set<Server>();
afterEach(async () => {
  await Promise.all([...open].map((s) => new Promise((r) => s.close(r))));
  open.clear();
});

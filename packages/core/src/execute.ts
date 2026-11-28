import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type fc from 'fast-check';
import type {
  RequestHandler,
  Step,
  TargetBoundaries,
  TargetConfig,
  TargetDatabase,
  TargetDeps,
  TargetVariant,
  TimelineEntry,
} from '@contractreaper/contracts';
import { createIds, FIXED_CLOCK } from './ids.js';
import { inject, type InjectRequest } from './inject.js';

/** One request in a scenario, sent by one actor. */
export interface RequestSpec extends InjectRequest {
  actor: string;
}

export interface Scenario {
  requests: RequestSpec[];
  /** Index of the boundary call (counted across all actors) that throws, if any. */
  faultAt?: number | undefined;
}

/** Everything observed while running a scenario once. */
export interface Trace {
  before: Record<string, number>;
  after: Record<string, number>;
  steps: Step[];
  schedule: string[];
  timeline: TimelineEntry[];
}

export class ExecutionError extends Error {}

const actorStore = new AsyncLocalStorage<string>();
const currentActor = () => actorStore.getStore() ?? '?';

/** Lets every runnable continuation finish. In-process requests do no I/O, so a few turns are enough. */
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
}

function toStep(spec: RequestSpec, response: { status: number; body: unknown }): Step {
  const request: Step['request'] = { method: spec.method as Step['request']['method'], path: spec.path };
  if (spec.headers) request.headers = spec.headers;
  if (spec.body !== undefined) request.body = spec.body;
  return { actor: spec.actor, request, response: { status: response.status, body: response.body } };
}

/**
 * Runs a scenario against a fresh, seeded app, in-process.
 *
 * With a scheduler, every boundary call (fraudCheck, auditLog, ...) parks
 * until fast-check picks it, so the scheduler alone decides the interleaving.
 * In-process requests do no I/O, so they reach the scheduler in a fixed
 * order too (A, then B, ...). That's what makes a seed and path replay
 * exactly.
 *
 * Without a scheduler, boundaries resolve at once: a plain sequential run.
 */
export async function executeScheduled<Db extends TargetDatabase>(
  target: TargetConfig<Db>,
  variant: TargetVariant,
  scenario: Scenario,
  scheduler: fc.Scheduler | null,
): Promise<Trace> {
  const db = target.createDb();
  try {
    target.seed(db);
    const before = target.balances(db);
    const schedule: string[] = [];
    const timeline: TimelineEntry[] = [];
    let boundaryCalls = 0;

    const boundary = (name: keyof TargetBoundaries) => async () => {
      const actor = currentActor();
      const call = boundaryCalls++;
      const label = `${name}(${actor})`;
      if (scheduler && target.boundaries.includes(name)) {
        await scheduler.schedule(Promise.resolve(label), label);
      }
      const fails = call === scenario.faultAt;
      schedule.push(fails ? `${label} throws` : label);
      if (fails) throw new Error(`${name} unavailable (fault injected by ContractReaper)`);
    };

    const deps: TargetDeps = {
      fraudCheck: boundary('fraudCheck'),
      auditLog: boundary('auditLog'),
      clock: () => FIXED_CLOCK,
      ids: createIds(),
      recorder: {
        balance(op, walletId, balance) {
          const actor = currentActor();
          timeline.push({
            t: timeline.length,
            walletId,
            balance,
            label: `${actor} ${op === 'read' ? 'reads' : 'writes'} ${walletId}`,
          });
        },
      },
    };
    const app = target.createApp({ db, deps, variant });

    const responses: Array<{ status: number; body: unknown } | undefined> = scenario.requests.map(() => undefined);
    const failures: unknown[] = [];
    const pending = scenario.requests.map((spec, i) =>
      actorStore
        .run(spec.actor, () => inject(app, spec))
        .then(
          (r) => {
            responses[i] = r;
          },
          (err: unknown) => {
            failures.push(err);
          },
        ),
    );

    if (scheduler) {
      // Let every request run up to its first boundary (or finish).
      await settle();
      while (responses.some((r) => r === undefined) && failures.length === 0) {
        if (scheduler.count() === 0) {
          await settle();
          if (scheduler.count() === 0 && responses.some((r) => r === undefined) && failures.length === 0) {
            throw new ExecutionError('requests are waiting but nothing is scheduled (deadlock in the target?)');
          }
          continue;
        }
        await scheduler.waitOne();
        await settle();
      }
    }
    await Promise.all(pending);
    if (failures.length > 0) throw failures[0];

    return {
      before,
      after: target.balances(db),
      steps: scenario.requests.map((spec, i) => toStep(spec, responses[i]!)),
      schedule,
      timeline,
    };
  } finally {
    db.close();
  }
}

/**
 * Runs a scenario over real HTTP on 127.0.0.1, all requests at once, with
 * boundaries that just wait a few milliseconds. Not deterministic: it only
 * shows the bug happens for real, and never decides pass or fail.
 */
export async function executeBurst<Db extends TargetDatabase>(
  target: TargetConfig<Db>,
  variant: TargetVariant,
  scenario: Scenario,
  delayMs: number,
  base: string,
  setApp: (app: RequestHandler) => void,
): Promise<Trace> {
  const db = target.createDb();
  try {
    target.seed(db);
    const before = target.balances(db);
    const wait = () => new Promise<void>((r) => setTimeout(r, delayMs));
    setApp(
      target.createApp({
        db,
        variant,
        deps: { fraudCheck: wait, auditLog: wait, clock: () => FIXED_CLOCK, ids: createIds(), recorder: { balance() {} } },
      }),
    );
    const responses = await Promise.all(
      scenario.requests.map(async (spec) => {
        const res = await fetch(base + spec.path, {
          method: spec.method,
          headers: { ...(spec.body === undefined ? {} : { 'content-type': 'application/json' }), ...spec.headers },
          body: spec.body === undefined ? undefined : JSON.stringify(spec.body),
        });
        const text = await res.text();
        let body: unknown = text;
        try {
          body = JSON.parse(text);
        } catch {
          // not JSON
        }
        return { status: res.status, body };
      }),
    );
    return {
      before,
      after: target.balances(db),
      steps: scenario.requests.map((spec, i) => toStep(spec, responses[i]!)),
      schedule: [],
      timeline: [],
    };
  } finally {
    db.close();
  }
}

/** A loopback server whose handler can be swapped between bursts. */
export async function startBurstServer(): Promise<{ base: string; setApp: (app: RequestHandler) => void; close: () => Promise<void> }> {
  let current: RequestHandler | undefined;
  const server = createServer((req, res) => {
    if (!current) {
      res.statusCode = 503;
      res.end();
      return;
    }
    current(req, res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    setApp: (app) => {
      current = app;
    },
    close: () => new Promise((r) => server.close(() => r())),
  };
}

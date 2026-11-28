/**
 * One plan per invariant family: what to generate, what to send, and how to
 * judge the result.
 *
 * Request shapes follow the bundled Wallet API: an endpoint with `{id}` in
 * its path takes `{ amount }` in the body; a transfer endpoint takes the
 * from/to/amount fields named in the invariant. Other APIs are future work.
 */
import fc from 'fast-check';
import { formatKobo, type Invariant } from '@contractreaper/contracts';
import type { RequestSpec, Scenario, Trace } from './execute.js';
import { actorAt } from './ids.js';

export interface Verdict {
  ok: boolean;
  expected: string;
  actual: string;
  epitaph: string;
}

export interface FamilyPlan {
  arbitrary: fc.Arbitrary<Scenario>;
  /** A fixed scenario for the real-HTTP burst; undefined when a burst can't show this bug. */
  burst: Scenario | undefined;
  /** A sequential reference run to compare against, if the family needs one. */
  control?: (scenario: Scenario) => Scenario;
  check(trace: Trace, control?: Trace): Verdict;
}

/** Biggest amount generated, so shrinking stays fast even for large balances. */
const AMOUNT_CAP = 10_000_000;

function splitEndpoint(endpoint: string): { method: string; template: string } {
  const space = endpoint.indexOf(' ');
  return { method: endpoint.slice(0, space), template: endpoint.slice(space + 1) };
}

function walletRequest(endpoint: string, actor: string, walletId: string, amount: number, headers?: Record<string, string>): RequestSpec {
  const { method, template } = splitEndpoint(endpoint);
  return { actor, method, path: template.replace('{id}', encodeURIComponent(walletId)), body: { amount }, ...(headers ? { headers } : {}) };
}

interface TransferFields {
  fromField: string;
  toField: string;
  amountField: string;
}

const DEFAULT_TRANSFER_FIELDS: TransferFields = { fromField: 'fromWalletId', toField: 'toWalletId', amountField: 'amount' };

function transferRequest(endpoint: string, fields: TransferFields, actor: string, from: string, to: string, amount: number): RequestSpec {
  const { method, template } = splitEndpoint(endpoint);
  return { actor, method, path: template, body: { [fields.fromField]: from, [fields.toField]: to, [fields.amountField]: amount } };
}

/**
 * An amount from 1 to max that shrinks toward max, not 1. A minimal repro
 * then uses whole balances ("two ₦5,000.00 withdrawals from ₦5,000.00")
 * instead of a kobo here and there.
 */
const amountUpTo = (max: number) => fc.nat({ max: max - 1 }).map((k) => max - k);

const isWalletPath = (endpoint: string) => endpoint.includes('{');
const sum = (b: Record<string, number>) => Object.values(b).reduce((a, x) => a + x, 0);
const statuses = (t: Trace) => t.steps.map((s) => s.response.status).join(', ');

function changes(t: Trace): string {
  const moved = Object.keys(t.after).filter((id) => t.after[id] !== t.before[id]);
  if (moved.length === 0) return 'no balance changed';
  return moved.map((id) => `${id} ${formatKobo(t.before[id] ?? 0)} → ${formatKobo(t.after[id]!)}`).join(', ');
}

function funded(initial: Record<string, number>): string[] {
  const ids = Object.keys(initial).filter((id) => (initial[id] ?? 0) > 0);
  if (ids.length === 0) throw new Error('the target fixture has no wallet with money in it');
  return ids;
}

// ---------------------------------------------------------------- non-negative balance

function nonNegative(inv: Extract<Invariant, { family: 'non_negative_balance' }>, initial: Record<string, number>): FamilyPlan {
  const n = inv.concurrency;
  const ids = funded(initial);
  const others = Object.keys(initial);
  const build = (walletId: string, to: string, amounts: number[]): Scenario => ({
    requests: amounts.map((amount, i) =>
      isWalletPath(inv.endpoint)
        ? walletRequest(inv.endpoint, actorAt(i), walletId, amount)
        : transferRequest(inv.endpoint, DEFAULT_TRANSFER_FIELDS, actorAt(i), walletId, to, amount),
    ),
  });

  const arbitrary = fc.constantFrom(...ids).chain((walletId) => {
    const max = Math.min(initial[walletId]!, AMOUNT_CAP);
    const targets = others.filter((id) => id !== walletId);
    return fc
      .tuple(fc.constantFrom(...(targets.length > 0 ? targets : [walletId])), fc.array(amountUpTo(max), { minLength: n, maxLength: n }))
      .map(([to, amounts]) => build(walletId, to, amounts));
  });

  const first = ids[0]!;
  return {
    arbitrary,
    burst: build(first, others.find((id) => id !== first) ?? first, Array.from({ length: n }, () => initial[first]!)),
    check(t) {
      const negative = Object.entries(t.after).filter(([, b]) => b < 0);
      const worst = negative.sort((a, b) => a[1] - b[1])[0];
      return {
        ok: worst === undefined,
        expected: 'Every wallet stays at or above ₦0.00; a request the wallet can no longer afford is refused.',
        actual: worst
          ? `${worst[0]} ended at ${formatKobo(worst[1])} after ${t.steps.length} concurrent requests (statuses ${statuses(t)}).`
          : 'Every wallet stayed at or above ₦0.00.',
        epitaph: worst
          ? `${t.steps.length} requests, one balance check, ${formatKobo(-worst[1])} from nowhere.`
          : 'Held.',
      };
    },
  };
}

// ---------------------------------------------------------------- idempotency

function idempotency(inv: Extract<Invariant, { family: 'idempotency' }>, initial: Record<string, number>): FamilyPlan {
  if (!isWalletPath(inv.endpoint)) throw new Error(`idempotency is supported on wallet endpoints only, not ${inv.endpoint}`);
  const ids = funded(initial);
  const build = (walletId: string, amount: number, key: string, repeats: number): Scenario => ({
    requests: Array.from({ length: repeats }, (_, i) => walletRequest(inv.endpoint, actorAt(i), walletId, amount, { [inv.header]: key })),
  });

  const arbitrary = fc
    .tuple(fc.constantFrom(...ids), fc.nat({ max: 0xffff }))
    .chain(([walletId, k]) =>
      amountUpTo(Math.min(initial[walletId]!, AMOUNT_CAP)).map((amount) => build(walletId, amount, `key-${k.toString(16)}`, inv.repeats)),
    );

  const first = ids[0]!;
  return {
    arbitrary,
    burst: build(first, Math.min(100_000, initial[first]!), 'burst-key', inv.repeats),
    control: (s) => ({ requests: s.requests.slice(0, 1) }),
    check(t, control) {
      if (!control) throw new Error('idempotency needs a control run');
      const once = control.steps[0]!.response;
      const sameEffect = Object.keys(t.after).every((id) => t.after[id] === control.after[id]);
      const different = t.steps.filter((s) => JSON.stringify(s.response) !== JSON.stringify(once));
      const ok = sameEffect && different.length === 0;

      const deltaOnce = sum(control.after) - sum(control.before);
      const deltaMany = sum(t.after) - sum(t.before);
      const times = deltaOnce !== 0 ? deltaMany / deltaOnce : NaN;
      const epitaph =
        Number.isInteger(times) && times > 1
          ? `Asked once, applied ${times} times.`
          : `One ${inv.header}, ${new Set(t.steps.map((s) => JSON.stringify(s.response))).size} different answers.`;

      const ids = [...new Set(t.steps.map((s) => (s.response.body as { transactionId?: string } | null)?.transactionId).filter(Boolean))];
      return {
        ok,
        expected: `Sending it ${t.steps.length} times with one ${inv.header} has the same effect as sending it once (${changes(control)}) and every repeat gets the first response (${once.status}).`,
        actual: `${changes(t)}; statuses ${statuses(t)}${ids.length > 1 ? `; ${ids.length} different transactions (${ids.join(', ')})` : ''}.`,
        epitaph,
      };
    },
  };
}

// ---------------------------------------------------------------- transfer conservation

function conservation(inv: Extract<Invariant, { family: 'transfer_conservation' }>, initial: Record<string, number>): FamilyPlan {
  const all = Object.keys(initial);
  if (all.length < 2) throw new Error('transfer conservation needs at least two wallets in the fixture');
  const ids = funded(initial);
  const maxCalls = 3 * 2; // up to 3 transfers, a couple of boundaries each

  const transfer = fc.constantFrom(...ids).chain((from) =>
    fc
      .tuple(fc.constantFrom(...all.filter((id) => id !== from)), amountUpTo(Math.min(initial[from]!, AMOUNT_CAP)))
      .map(([to, amount]) => ({ from, to, amount })),
  );

  const arbitrary = fc
    .tuple(fc.array(transfer, { minLength: 1, maxLength: 3 }), fc.option(fc.nat({ max: maxCalls - 1 }), { nil: undefined }))
    .map(([transfers, faultAt]) => ({
      requests: transfers.map((x, i) => transferRequest(inv.endpoint, inv, actorAt(i), x.from, x.to, x.amount)),
      faultAt,
    }));

  return {
    arbitrary,
    // The real bug needs a step to fail halfway, which only the scheduler can inject.
    burst: undefined,
    check(t) {
      const before = sum(t.before);
      const after = sum(t.after);
      const d = after - before;
      return {
        ok: d === 0,
        expected: `The total across all wallets stays ${formatKobo(before)}, even when a transfer fails halfway.`,
        actual: d === 0 ? `The total stayed ${formatKobo(before)}.` : `The total is ${formatKobo(after)} (${changes(t)}; statuses ${statuses(t)}).`,
        epitaph: d < 0 ? `${formatKobo(-d)} left one wallet and never arrived at the other.` : `${formatKobo(d)} appeared from nowhere.`,
      };
    },
  };
}

export function planFor(inv: Invariant, initial: Record<string, number>): FamilyPlan {
  switch (inv.family) {
    case 'non_negative_balance':
      return nonNegative(inv, initial);
    case 'idempotency':
      return idempotency(inv, initial);
    case 'transfer_conservation':
      return conservation(inv, initial);
  }
}

import { describe, expect, it } from 'vitest';
import { Invariant, RepairSpec, RunResponse, type Failure } from '@contractreaper/contracts';
import walletApi from '../../wallet-api/src/reaper.config.js';
import { inject, renderRepairSpec, replayFailure, runInvariant, runInvariants } from '../src/index.js';

const base = { confidence: 'high', origin: 'template', status: 'approved', evidenceIds: ['ev'] } as const;

const nonNegWithdraw = Invariant.parse({
  ...base,
  id: 'inv_nonneg_withdraw',
  family: 'non_negative_balance',
  endpoint: 'POST /wallets/{id}/withdraw',
  field: 'balance',
  concurrency: 2,
  title: 'Balance never goes below zero',
  plainEnglish: 'Two withdrawals at the same time must not spend money the wallet does not have.',
});
const idemDeposit = Invariant.parse({
  ...base,
  id: 'inv_idem_deposit',
  family: 'idempotency',
  endpoint: 'POST /wallets/{id}/deposit',
  header: 'Idempotency-Key',
  repeats: 2,
  title: 'A retried deposit credits once',
  plainEnglish: 'Sending the same deposit twice with one key must credit once.',
});
const conservation = Invariant.parse({
  ...base,
  id: 'inv_conservation_transfer',
  family: 'transfer_conservation',
  endpoint: 'POST /transfers',
  fromField: 'fromWalletId',
  toField: 'toWalletId',
  amountField: 'amount',
  title: 'Transfers never create or destroy money',
  plainEnglish: 'The total across all wallets stays the same after any transfer.',
});
const nonNegTransfer = Invariant.parse({
  ...nonNegWithdraw,
  id: 'inv_nonneg_transfer',
  endpoint: 'POST /transfers',
  title: 'Transfers never overdraw the sender',
});
const idemWithdraw = Invariant.parse({ ...idemDeposit, id: 'inv_idem_withdraw', endpoint: 'POST /wallets/{id}/withdraw' });

const all = [nonNegWithdraw, idemDeposit, conservation, nonNegTransfer, idemWithdraw];
const fixedNow = () => new Date('2026-11-28T12:00:00.000Z');

describe('inject', () => {
  it('sends a request in-process and parses JSON', async () => {
    const db = walletApi.createDb();
    walletApi.seed(db);
    const app = walletApi.createApp({
      db,
      variant: 'patched',
      deps: { fraudCheck: async () => {}, auditLog: async () => {}, clock: () => 'now', ids: () => 'tx_1', recorder: { balance() {} } },
    });
    expect(await inject(app, { method: 'GET', path: '/wallets/w2' })).toEqual({
      status: 200,
      body: { id: 'w2', owner: 'Tunde (synthetic)', balance: 200_000 },
    });
    expect(await inject(app, { method: 'POST', path: '/wallets/w1/withdraw', body: { amount: 1 } })).toMatchObject({ status: 200 });
    expect((await inject(app, { method: 'POST', path: '/wallets/w1/withdraw', body: 'nope' })).status).toBe(400);
  });
});

describe('the vulnerable Wallet API', () => {
  it('violates the three planted invariants and holds the other two', async () => {
    const { run, report } = await runInvariants(walletApi, 'vulnerable', all, { seed: 1729, now: fixedNow });
    expect(RunResponse.parse({ run, report })).toBeTruthy();
    expect(Object.fromEntries(run.results.map((r) => [r.invariantId, r.status]))).toEqual({
      inv_nonneg_withdraw: 'violated',
      inv_idem_deposit: 'violated',
      inv_conservation_transfer: 'violated',
      inv_nonneg_transfer: 'held',
      inv_idem_withdraw: 'held',
    });
    expect(report.summary).toEqual({ held: 2, violated: 3 });
    expect(report.tombstones).toHaveLength(3);
  });

  it('shrinks the withdraw race to two full-balance withdrawals', async () => {
    const r = await runInvariant(walletApi, 'vulnerable', nonNegWithdraw, { seed: 1729 });
    const f = r.failure!;
    expect(f.steps.map((s) => [s.request.path, s.request.body, s.response.status])).toEqual([
      ['/wallets/w1/withdraw', { amount: 500_000 }, 200],
      ['/wallets/w1/withdraw', { amount: 500_000 }, 200],
    ]);
    expect(f.epitaph).toBe('2 requests, one balance check, ₦5,000.00 from nowhere.');
    expect(f.timeline.map((e) => e.label)).toEqual(['A reads w1', 'B reads w1', expect.stringMatching(/writes w1/), expect.stringMatching(/writes w1/)]);
    expect(f.timeline.at(-1)!.balance).toBe(-500_000);
  });

  it('shows the deposit credited twice for one key', async () => {
    const f = (await runInvariant(walletApi, 'vulnerable', idemDeposit, { seed: 1729 })).failure!;
    expect(f.steps).toHaveLength(2);
    expect(new Set(f.steps.map((s) => s.request.headers?.['Idempotency-Key'])).size).toBe(1);
    expect(f.epitaph).toBe('Asked once, applied 2 times.');
  });

  it('finds the half-finished transfer by making auditLog throw', async () => {
    const f = (await runInvariant(walletApi, 'vulnerable', conservation, { seed: 1729 })).failure!;
    expect(f.steps).toHaveLength(1);
    expect(f.steps[0]!.response.status).toBe(500);
    expect(f.schedule).toEqual(['auditLog(A) throws']);
    expect(f.epitaph).toBe('₦5,000.00 left one wallet and never arrived at the other.');
  });

  it('finds every planted bug from other seeds too', async () => {
    for (const seed of [1, 42, 2026, 99_999]) {
      for (const inv of [nonNegWithdraw, idemDeposit, conservation]) {
        const r = await runInvariant(walletApi, 'vulnerable', inv, { seed, numRuns: 100 });
        expect(r.status, `${inv.id} seed ${seed}`).toBe('violated');
      }
    }
  });

  it('confirms each bug over real HTTP in the burst layer', async () => {
    const r = await runInvariant(walletApi, 'vulnerable', nonNegWithdraw, { seed: 1, mode: 'burst', bursts: 10 });
    expect(r.burst).toEqual({ bursts: 10, hits: 10 });
    const d = await runInvariant(walletApi, 'vulnerable', idemDeposit, { seed: 1, mode: 'burst', bursts: 10 });
    expect(d.burst!.hits).toBeGreaterThan(0);
    expect((await runInvariant(walletApi, 'vulnerable', conservation, { seed: 1, mode: 'burst' })).burst).toBeUndefined();
  });
});

describe('the patched Wallet API', () => {
  it('holds every invariant', async () => {
    const { run, report } = await runInvariants(walletApi, 'patched', all, { seed: 1729, mode: 'both', bursts: 10 });
    expect(run.results.map((r) => r.status)).toEqual(['held', 'held', 'held', 'held', 'held']);
    expect(run.results.every((r) => r.runsTried === 100)).toBe(true);
    expect(report.tombstones).toEqual([]);
    expect(run.results.filter((r) => r.burst).every((r) => r.burst!.hits === 0)).toBe(true);
  });
});

describe('replay', () => {
  it('reproduces a failure byte for byte from its seed and path', async () => {
    const first = (await runInvariant(walletApi, 'vulnerable', nonNegWithdraw, { seed: 7 })).failure!;
    const again = await replayFailure(walletApi, 'vulnerable', nonNegWithdraw, first);
    expect(again.status).toBe('violated');
    expect(again.failure).toEqual(first);
  });

  it('goes green on the patched variant', async () => {
    for (const inv of [nonNegWithdraw, idemDeposit, conservation]) {
      const f = (await runInvariant(walletApi, 'vulnerable', inv, { seed: 1729 })).failure!;
      expect((await replayFailure(walletApi, 'patched', inv, f)).status, inv.id).toBe('held');
    }
  });

  it('gives the same run for the same seed', async () => {
    const a = await runInvariants(walletApi, 'vulnerable', all, { seed: 5, now: fixedNow });
    const b = await runInvariants(walletApi, 'vulnerable', all, { seed: 5, now: fixedNow });
    expect(b).toEqual(a);
  });

  it('refuses a failure that belongs to another invariant', async () => {
    const f = { invariantId: 'inv_other' } as Failure;
    await expect(replayFailure(walletApi, 'patched', nonNegWithdraw, f)).rejects.toThrow(/belongs to/);
  });
});

describe('safety and errors', () => {
  it('refuses to run an invariant that is not approved', async () => {
    await expect(runInvariant(walletApi, 'vulnerable', { ...nonNegWithdraw, status: 'candidate' }, { seed: 1 })).rejects.toThrow();
    await expect(runInvariants(walletApi, 'vulnerable', [], { seed: 1 })).rejects.toThrow(/approve/);
  });

  it('reports a target that never answers as an error, not a violation', async () => {
    const hanging = { ...walletApi, createApp: () => () => {} };
    const r = await runInvariant(hanging, 'vulnerable', nonNegWithdraw, { seed: 1, numRuns: 5 });
    expect(r.status).toBe('error');
    expect(r.error).toMatch(/nothing is scheduled/);
    expect(r.failure).toBeUndefined();
  });
});

describe('repair spec', () => {
  it('writes a Kiro bugfix spec under .kiro/specs/', async () => {
    const f = (await runInvariant(walletApi, 'vulnerable', nonNegWithdraw, { seed: 1729 })).failure!;
    const spec = RepairSpec.parse(renderRepairSpec(f, nonNegWithdraw, []));
    expect(spec.path).toBe('.kiro/specs/fix-inv_nonneg_withdraw/bugfix.md');
    for (const heading of ['### Current behavior', '### Expected behavior', '### Unchanged behavior', '## Reproduction', '## Suggested investigation (hypothesis)', '## Acceptance criteria', '## Do not']) {
      expect(spec.markdown).toContain(heading);
    }
    expect(spec.markdown).toContain(`replayFailureId: "${f.id}"`);
    expect(() => renderRepairSpec(f, idemDeposit, [])).toThrow(/belongs to/);
  });
});

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { TargetVariant } from '@contractreaper/contracts';
import { balanceOf, createApp, createDb, createRealDeps, reaperConfig, seed, totalBalance } from '../src/index.js';
import { createHarness } from './harness.js';

const variants: TargetVariant[] = ['vulnerable', 'patched'];
const withdraw = (amount: number) => ({ amount });
const KEY = { 'Idempotency-Key': 'dep-7f3a' };

describe.each(variants)('%s: ordinary behaviour', (variant) => {
  it('reads a seeded wallet', async () => {
    const h = createHarness(variant, false);
    expect(await h.request('GET', '/wallets/w1')).toEqual({
      status: 200,
      body: { id: 'w1', owner: 'Ada (synthetic)', balance: 500_000 },
    });
  });

  it('returns 404 for an unknown wallet or route', async () => {
    const h = createHarness(variant, false);
    expect((await h.request('GET', '/wallets/nope')).status).toBe(404);
    expect((await h.request('POST', '/wallets/nope/withdraw', withdraw(1))).status).toBe(404);
    expect((await h.request('GET', '/nowhere')).body.error.code).toBe('not_found');
  });

  it('creates a wallet with a zero balance', async () => {
    const h = createHarness(variant, false);
    const res = await h.request('POST', '/wallets', { owner: 'Chidi (synthetic)' });
    expect(res).toEqual({ status: 201, body: { id: 'w_0001', owner: 'Chidi (synthetic)', balance: 0 } });
  });

  it('deposits, withdraws and transfers one at a time', async () => {
    const h = createHarness(variant, false);
    expect((await h.request('POST', '/wallets/w1/deposit', { amount: 100_000 })).body.balance).toBe(600_000);
    expect((await h.request('POST', '/wallets/w1/withdraw', withdraw(50_000))).body).toEqual({
      walletId: 'w1',
      balance: 550_000,
      transactionId: 'tx_0002',
    });
    const t = await h.request('POST', '/transfers', { fromWalletId: 'w1', toWalletId: 'w2', amount: 50_000 });
    expect(t.status).toBe(200);
    expect(balanceOf(h.db, 'w1')).toBe(500_000);
    expect(balanceOf(h.db, 'w2')).toBe(250_000);
  });

  it('refuses a withdrawal or transfer the wallet cannot afford', async () => {
    const h = createHarness(variant, false);
    expect((await h.request('POST', '/wallets/w1/withdraw', withdraw(500_001))).status).toBe(409);
    const t = await h.request('POST', '/transfers', { fromWalletId: 'w2', toWalletId: 'w1', amount: 200_001 });
    expect(t.body.error.code).toBe('insufficient_funds');
    expect(totalBalance(h.db)).toBe(700_000);
  });

  it('rejects bad input with 400', async () => {
    const h = createHarness(variant, false);
    for (const amount of [0, -5, 1.5, '100', null, 100_000_000_001]) {
      expect((await h.request('POST', '/wallets/w1/withdraw', { amount })).status, String(amount)).toBe(400);
    }
    expect((await h.request('POST', '/transfers', { fromWalletId: 'w1', toWalletId: 'w1', amount: 1 })).status).toBe(400);
    expect((await h.request('POST', '/wallets', {})).status).toBe(400);
    expect((await h.request('POST', '/wallets/w1/deposit', { amount: 1 }, { 'Idempotency-Key': '' })).status).toBe(400);
  });

  it('returns the saved response for a sequential retry (happy-path tests pass on both variants)', async () => {
    const h = createHarness(variant, false);
    const first = await h.request('POST', '/wallets/w2/deposit', { amount: 100_000 }, KEY);
    const retry = await h.request('POST', '/wallets/w2/deposit', { amount: 100_000 }, KEY);
    expect(retry).toEqual(first);
    expect(balanceOf(h.db, 'w2')).toBe(300_000);
  });

  it('keeps withdraw idempotent, even for concurrent repeats', async () => {
    const h = createHarness(variant);
    const headers = { 'Idempotency-Key': 'wd-1' };
    const a = h.request('POST', '/wallets/w1/withdraw', withdraw(100_000), headers);
    const b = h.request('POST', '/wallets/w1/withdraw', withdraw(100_000), headers);
    await h.gate.waitFor(1);
    h.gate.releaseNext();
    const [ra, rb] = await Promise.all([a, b]);
    expect(rb).toEqual(ra);
    expect(h.gate.count).toBe(0);
    expect(balanceOf(h.db, 'w1')).toBe(400_000);
  });

  it('conserves money across concurrent transfers in opposite directions', async () => {
    const h = createHarness(variant);
    const a = h.request('POST', '/transfers', { fromWalletId: 'w1', toWalletId: 'w2', amount: 100_000 });
    const b = h.request('POST', '/transfers', { fromWalletId: 'w2', toWalletId: 'w1', amount: 50_000 });
    await h.gate.waitFor(2);
    h.gate.releaseNext();
    h.gate.releaseNext();
    await Promise.all([a, b]);
    expect(balanceOf(h.db, 'w1')).toBe(450_000);
    expect(balanceOf(h.db, 'w2')).toBe(250_000);
  });

  it('never overdraws the sender of concurrent transfers', async () => {
    const h = createHarness(variant);
    const t = () => h.request('POST', '/transfers', { fromWalletId: 'w2', toWalletId: 'w1', amount: 200_000 });
    const a = t();
    const b = t();
    await h.gate.waitFor(variant === 'patched' ? 2 : 1);
    while (h.gate.count > 0) h.gate.releaseNext();
    const statuses = (await Promise.all([a, b])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(balanceOf(h.db, 'w2')).toBe(0);
    expect(totalBalance(h.db)).toBe(700_000);
  });
});

describe('planted bug 1: withdraw race', () => {
  async function twoWithdrawals(variant: TargetVariant) {
    const h = createHarness(variant);
    const a = h.request('POST', '/wallets/w1/withdraw', withdraw(500_000));
    const b = h.request('POST', '/wallets/w1/withdraw', withdraw(500_000));
    await h.gate.waitFor(2); // both passed the balance check and are parked at fraudCheck
    h.gate.releaseNext();
    h.gate.releaseNext();
    return { h, results: await Promise.all([a, b]) };
  }

  it('vulnerable: both ₦5,000 withdrawals succeed and w1 ends at −₦5,000', async () => {
    const { h, results } = await twoWithdrawals('vulnerable');
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(balanceOf(h.db, 'w1')).toBe(-500_000);
    expect(h.events).toEqual([
      { op: 'read', walletId: 'w1', balance: 500_000 },
      { op: 'read', walletId: 'w1', balance: 500_000 },
      { op: 'write', walletId: 'w1', balance: 0 },
      { op: 'write', walletId: 'w1', balance: -500_000 },
    ]);
  });

  it('patched: one succeeds, the other gets 409, w1 ends at ₦0', async () => {
    const { h, results } = await twoWithdrawals('patched');
    expect(results.map((r) => r.status)).toEqual([200, 409]);
    expect(balanceOf(h.db, 'w1')).toBe(0);
  });

  it('vulnerable: reproduces with real async deps and no test gate', async () => {
    const db = createDb();
    seed(db);
    const app = createApp({ db, deps: createRealDeps({ delayMs: 5 }), variant: 'vulnerable' });
    const server = createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    try {
      const call = () =>
        fetch(`http://127.0.0.1:${port}/wallets/w1/withdraw`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(withdraw(500_000)),
        });
      const statuses = (await Promise.all([call(), call()])).map((r) => r.status);
      expect(statuses).toEqual([200, 200]);
      expect(balanceOf(db, 'w1')).toBe(-500_000);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe('planted bug 2: late idempotency key on deposit', () => {
  async function twoDeposits(variant: TargetVariant) {
    const h = createHarness(variant);
    const a = h.request('POST', '/wallets/w2/deposit', { amount: 100_000 }, KEY);
    const b = h.request('POST', '/wallets/w2/deposit', { amount: 100_000 }, KEY);
    await h.gate.waitFor(variant === 'vulnerable' ? 2 : 1);
    while (h.gate.count > 0) h.gate.releaseNext();
    return { h, results: await Promise.all([a, b]) };
  }

  it('vulnerable: the same key credits twice with different transactions', async () => {
    const { h, results } = await twoDeposits('vulnerable');
    expect(results.map((r) => r.body.transactionId)).toEqual(['tx_0001', 'tx_0002']);
    expect(balanceOf(h.db, 'w2')).toBe(400_000);
  });

  it('patched: credits once and the repeat gets the first response', async () => {
    const { h, results } = await twoDeposits('patched');
    expect(results[1]).toEqual(results[0]);
    expect(results[0]!.body.transactionId).toBe('tx_0001');
    expect(balanceOf(h.db, 'w2')).toBe(300_000);
  });

  it('patched: a failed deposit frees the key so a retry can succeed', async () => {
    const h = createHarness('patched');
    const a = h.request('POST', '/wallets/w2/deposit', { amount: 100_000 }, KEY);
    await h.gate.waitFor(1);
    h.gate.failNext('audit log unavailable');
    expect((await a).status).toBe(500);
    const retry = h.request('POST', '/wallets/w2/deposit', { amount: 100_000 }, KEY);
    await h.gate.waitFor(1);
    h.gate.releaseNext();
    expect((await retry).status).toBe(201);
    expect(balanceOf(h.db, 'w2')).toBe(300_000);
  });
});

describe('planted bug 3: non-atomic transfer', () => {
  async function transferWhileAuditFails(variant: TargetVariant) {
    const h = createHarness(variant);
    const a = h.request('POST', '/transfers', { fromWalletId: 'w1', toWalletId: 'w2', amount: 100_000 });
    await h.gate.waitFor(1);
    h.gate.failNext('audit log unavailable');
    return { h, result: await a };
  }

  it('vulnerable: w1 is debited, w2 is never credited, ₦1,000 disappears', async () => {
    const { h, result } = await transferWhileAuditFails('vulnerable');
    expect(result).toEqual({ status: 500, body: { error: { code: 'internal', message: 'audit log unavailable' } } });
    expect(balanceOf(h.db, 'w1')).toBe(400_000);
    expect(balanceOf(h.db, 'w2')).toBe(200_000);
    expect(totalBalance(h.db)).toBe(600_000);
  });

  it('patched: the failed transfer changes nothing', async () => {
    const { h, result } = await transferWhileAuditFails('patched');
    expect(result.status).toBe(500);
    expect(balanceOf(h.db, 'w1')).toBe(500_000);
    expect(balanceOf(h.db, 'w2')).toBe(200_000);
  });
});

describe('target adapter', () => {
  it('builds a fresh, seeded app from reaper.config', async () => {
    const db = reaperConfig.createDb();
    reaperConfig.seed(db);
    expect(totalBalance(db)).toBe(700_000);
    expect(reaperConfig.boundaries).toEqual(['fraudCheck', 'auditLog']);
    expect(typeof reaperConfig.createApp({ db, deps: createRealDeps(), variant: 'patched' })).toBe('function');
  });

  it('seed resets everything to the documented state', async () => {
    const h = createHarness('vulnerable', false);
    await h.request('POST', '/wallets/w1/deposit', { amount: 1 }, KEY);
    await h.request('POST', '/wallets', { owner: 'x' });
    seed(h.db);
    expect(h.db.prepare('SELECT id, balance FROM wallets ORDER BY id').all()).toEqual([
      { id: 'w1', balance: 500_000 },
      { id: 'w2', balance: 200_000 },
    ]);
    expect(h.db.prepare('SELECT COUNT(*) AS n FROM transactions').get()).toEqual({ n: 0 });
    expect(h.db.prepare('SELECT COUNT(*) AS n FROM idempotency_keys').get()).toEqual({ n: 0 });
  });
});

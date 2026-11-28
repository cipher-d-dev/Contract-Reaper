import { notFound, recordTransaction, type AppContext, type Result } from '../context.js';
import { balanceOf, findWallet } from '../db.js';
import { idempotent } from '../idempotency.js';

// FIX: the key is claimed before the await, so a repeat waits for the first
// request and gets the same response instead of crediting again.
export function deposit(ctx: AppContext, id: string, amount: number, key: string | undefined): Promise<Result> {
  return idempotent(ctx, key, async () => {
    const { db, deps } = ctx;
    const wallet = findWallet(db, id);
    if (!wallet) return notFound(id);
    deps.recorder.balance('read', id, wallet.balance);
    await deps.auditLog({ type: 'deposit', walletId: id, amount });
    db.prepare('UPDATE wallets SET balance = balance + ? WHERE id = ?').run(amount, id);

    const balance = balanceOf(db, id);
    deps.recorder.balance('write', id, balance);
    const transactionId = recordTransaction(ctx, id, 'deposit', amount);
    return { status: 201, body: { walletId: id, balance, transactionId } };
  });
}

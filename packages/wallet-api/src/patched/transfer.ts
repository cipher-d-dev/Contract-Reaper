import { errorResult, insufficientFunds, notFound, recordTransaction, type AppContext, type Result } from '../context.js';
import { balanceOf, findWallet } from '../db.js';
import type { TransferInput } from '../handlers.js';

class InsufficientFunds extends Error {}

// FIX: the audit log is written first, then the debit and credit run together
// in one synchronous SQLite transaction, so they land together or not at all.
//
// The transaction must not span an await: requests share one connection, so
// another request's writes would run inside it. That's why auditLog moved
// out of the middle instead of wrapping the old code in BEGIN ... COMMIT.
export async function transfer(ctx: AppContext, { fromWalletId, toWalletId, amount }: TransferInput): Promise<Result> {
  const { db, deps } = ctx;
  const from = findWallet(db, fromWalletId);
  if (!from) return notFound(fromWalletId);
  if (!findWallet(db, toWalletId)) return notFound(toWalletId);
  deps.recorder.balance('read', fromWalletId, from.balance);
  if (from.balance < amount) return insufficientFunds(fromWalletId);

  await deps.auditLog({ type: 'transfer', fromWalletId, toWalletId, amount });

  const debit = db.prepare('UPDATE wallets SET balance = balance - ? WHERE id = ? AND balance >= ?');
  const credit = db.prepare('UPDATE wallets SET balance = balance + ? WHERE id = ?');
  let transactionId: string;
  try {
    transactionId = db.transaction(() => {
      if (debit.run(amount, fromWalletId, amount).changes !== 1) throw new InsufficientFunds();
      if (credit.run(amount, toWalletId).changes !== 1) throw new Error(`credit to ${toWalletId} failed`);
      const id = recordTransaction(ctx, fromWalletId, 'transfer_out', -amount);
      recordTransaction(ctx, toWalletId, 'transfer_in', amount);
      return id;
    })();
  } catch (err) {
    if (err instanceof InsufficientFunds) return insufficientFunds(fromWalletId);
    return errorResult(500, 'internal', err instanceof Error ? err.message : 'transfer failed');
  }
  deps.recorder.balance('write', fromWalletId, balanceOf(db, fromWalletId));
  deps.recorder.balance('write', toWalletId, balanceOf(db, toWalletId));
  return { status: 200, body: { transactionId, fromWalletId, toWalletId, amount } };
}

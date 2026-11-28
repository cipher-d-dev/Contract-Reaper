import { insufficientFunds, notFound, recordTransaction, type AppContext, type Result } from '../context.js';
import { balanceOf, findWallet } from '../db.js';
import type { TransferInput } from '../handlers.js';

// PLANTED BUG (non-atomic transfer): the debit and the credit are separate
// writes with an await between them and no transaction. If auditLog throws,
// the sender has been debited and the receiver is never credited.
export async function transfer(ctx: AppContext, { fromWalletId, toWalletId, amount }: TransferInput): Promise<Result> {
  const { db, deps } = ctx;
  const from = findWallet(db, fromWalletId);
  if (!from) return notFound(fromWalletId);
  if (!findWallet(db, toWalletId)) return notFound(toWalletId);
  deps.recorder.balance('read', fromWalletId, from.balance);

  const debit = db.prepare('UPDATE wallets SET balance = balance - ? WHERE id = ? AND balance >= ?');
  const credit = db.prepare('UPDATE wallets SET balance = balance + ? WHERE id = ?');
  if (debit.run(amount, fromWalletId, amount).changes !== 1) return insufficientFunds(fromWalletId);
  deps.recorder.balance('write', fromWalletId, balanceOf(db, fromWalletId));
  await deps.auditLog({ type: 'transfer', fromWalletId, toWalletId, amount });
  credit.run(amount, toWalletId);
  deps.recorder.balance('write', toWalletId, balanceOf(db, toWalletId));

  const transactionId = recordTransaction(ctx, fromWalletId, 'transfer_out', -amount);
  recordTransaction(ctx, toWalletId, 'transfer_in', amount);
  return { status: 200, body: { transactionId, fromWalletId, toWalletId, amount } };
}

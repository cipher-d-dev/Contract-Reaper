import { insufficientFunds, notFound, recordTransaction, type AppContext, type Result } from '../context.js';
import { balanceOf } from '../db.js';

// FIX: the subtraction only happens if the money is still there at write
// time. The early check stays for a fast 409, but it no longer decides.
export async function withdraw(ctx: AppContext, id: string, amount: number): Promise<Result> {
  const { db, deps } = ctx;
  const wallet = db.prepare('SELECT balance FROM wallets WHERE id = ?').get(id) as { balance: number } | undefined;
  if (!wallet) return notFound(id);
  deps.recorder.balance('read', id, wallet.balance);
  if (wallet.balance < amount) return insufficientFunds(id);
  await deps.fraudCheck({ walletId: id, amount });
  const { changes } = db.prepare('UPDATE wallets SET balance = balance - ? WHERE id = ? AND balance >= ?').run(amount, id, amount);
  if (changes !== 1) return insufficientFunds(id);

  const balance = balanceOf(db, id);
  deps.recorder.balance('write', id, balance);
  const transactionId = recordTransaction(ctx, id, 'withdraw', -amount);
  return { status: 200, body: { walletId: id, balance, transactionId } };
}

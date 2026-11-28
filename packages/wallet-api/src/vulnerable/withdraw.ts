import { insufficientFunds, notFound, recordTransaction, type AppContext, type Result } from '../context.js';
import { balanceOf } from '../db.js';

// PLANTED BUG (withdraw race): the balance is checked on a read, then the
// handler awaits fraudCheck, then subtracts with no guard. Two withdrawals
// can both pass the same check and take the balance below zero.
export async function withdraw(ctx: AppContext, id: string, amount: number): Promise<Result> {
  const { db, deps } = ctx;
  const wallet = db.prepare('SELECT balance FROM wallets WHERE id = ?').get(id) as { balance: number } | undefined;
  if (!wallet) return notFound(id);
  deps.recorder.balance('read', id, wallet.balance);
  if (wallet.balance < amount) return insufficientFunds(id);
  await deps.fraudCheck({ walletId: id, amount });
  db.prepare('UPDATE wallets SET balance = balance - ? WHERE id = ?').run(amount, id);

  const balance = balanceOf(db, id);
  deps.recorder.balance('write', id, balance);
  const transactionId = recordTransaction(ctx, id, 'withdraw', -amount);
  return { status: 200, body: { walletId: id, balance, transactionId } };
}

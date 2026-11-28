import { notFound, recordTransaction, type AppContext, type Result } from '../context.js';
import { balanceOf, findWallet } from '../db.js';

// PLANTED BUG (late idempotency key): the key is looked up, the handler
// awaits auditLog, and only then is the key saved. Two requests with the
// same key can both miss the lookup and both credit the wallet.
export async function deposit(ctx: AppContext, id: string, amount: number, key: string | undefined): Promise<Result> {
  const { db, deps } = ctx;
  const wallet = findWallet(db, id);
  if (!wallet) return notFound(id);
  deps.recorder.balance('read', id, wallet.balance);

  const seen = key ? (db.prepare('SELECT response FROM idempotency_keys WHERE key = ?').get(key) as { response: string } | undefined) : undefined;
  if (seen) return { status: 201, body: JSON.parse(seen.response) };
  await deps.auditLog({ type: 'deposit', walletId: id, amount });
  db.prepare('UPDATE wallets SET balance = balance + ? WHERE id = ?').run(amount, id);

  const balance = balanceOf(db, id);
  deps.recorder.balance('write', id, balance);
  const transactionId = recordTransaction(ctx, id, 'deposit', amount);
  const body = { walletId: id, balance, transactionId };
  if (key) db.prepare('INSERT OR REPLACE INTO idempotency_keys (key, status, response) VALUES (?, 201, ?)').run(key, JSON.stringify(body));
  return { status: 201, body };
}

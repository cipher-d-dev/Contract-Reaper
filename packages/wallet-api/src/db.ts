import Database from 'better-sqlite3';

export type WalletDb = Database.Database;

/**
 * No CHECK (balance >= 0) on purpose: the database must not catch the
 * planted bugs for us. The patched handlers enforce the rules themselves.
 */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS wallets (
  id      TEXT PRIMARY KEY,
  owner   TEXT NOT NULL,
  balance INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS transactions (
  id         TEXT PRIMARY KEY,
  wallet_id  TEXT NOT NULL,
  type       TEXT NOT NULL,
  amount     INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key      TEXT PRIMARY KEY,
  status   INTEGER,
  response TEXT
);
`;

/** Synthetic wallets. Balances are integer kobo: w1 is ₦5,000.00, w2 is ₦2,000.00. */
export const SEED_WALLETS = [
  { id: 'w1', owner: 'Ada (synthetic)', balance: 500_000 },
  { id: 'w2', owner: 'Tunde (synthetic)', balance: 200_000 },
] as const;

export function createDb(filename = ':memory:'): WalletDb {
  const db = new Database(filename);
  db.exec(SCHEMA);
  return db;
}

/** Resets every table to the documented seed state. Safe to call repeatedly. */
export function seed(db: WalletDb): void {
  db.transaction(() => {
    db.exec('DELETE FROM wallets; DELETE FROM transactions; DELETE FROM idempotency_keys;');
    const insert = db.prepare('INSERT INTO wallets (id, owner, balance) VALUES (?, ?, ?)');
    for (const w of SEED_WALLETS) insert.run(w.id, w.owner, w.balance);
  })();
}

export interface WalletRow {
  id: string;
  owner: string;
  balance: number;
}

export function findWallet(db: WalletDb, id: string): WalletRow | undefined {
  return db.prepare('SELECT id, owner, balance FROM wallets WHERE id = ?').get(id) as WalletRow | undefined;
}

export function balanceOf(db: WalletDb, id: string): number {
  const row = db.prepare('SELECT balance FROM wallets WHERE id = ?').get(id) as { balance: number } | undefined;
  if (!row) throw new Error(`no wallet ${id}`);
  return row.balance;
}

export function totalBalance(db: WalletDb): number {
  return (db.prepare('SELECT COALESCE(SUM(balance), 0) AS total FROM wallets').get() as { total: number }).total;
}

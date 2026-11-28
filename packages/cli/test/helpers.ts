import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = fileURLToPath(new URL('../../..', import.meta.url));

/**
 * A throwaway workspace holding a copy of the Wallet API, inside the repo so
 * its imports (express, better-sqlite3) resolve from the root node_modules.
 */
export function tempWorkspace(): { root: string; fixWithdraw: () => void; cleanup: () => void } {
  mkdirSync(join(REPO, '.tmp'), { recursive: true });
  const root = mkdtempSync(join(REPO, '.tmp', 'ws-'));
  const api = join(REPO, 'packages', 'wallet-api');
  for (const part of ['src', 'openapi.yaml', 'package.json']) cpSync(join(api, part), join(root, 'wallet-api', part), { recursive: true });
  return {
    root,
    /** Applies the patched withdraw logic to the copy's vulnerable handler, like a developer would. */
    fixWithdraw() {
      const file = join(root, 'wallet-api', 'src', 'vulnerable', 'withdraw.ts');
      const before = readFileSync(file, 'utf8');
      const after = before.replace(
        "db.prepare('UPDATE wallets SET balance = balance - ? WHERE id = ?').run(amount, id);",
        "if (db.prepare('UPDATE wallets SET balance = balance - ? WHERE id = ? AND balance >= ?').run(amount, id, amount).changes !== 1) return insufficientFunds(id);",
      );
      if (after === before) throw new Error('could not apply the fix');
      writeFileSync(file, after);
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

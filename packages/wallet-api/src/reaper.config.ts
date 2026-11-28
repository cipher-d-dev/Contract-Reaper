import type { TargetConfig } from '@contractreaper/contracts';
import { createApp } from './app.js';
import { createDb, seed, type WalletDb } from './db.js';

/** How ContractReaper attaches to the Wallet API. */
const config: TargetConfig<WalletDb> = {
  name: 'Wallet API (bundled sample)',
  openapi: 'openapi.yaml',
  sources: ['src/vulnerable/*.ts', 'src/app.ts'],
  createDb: () => createDb(),
  seed,
  createApp: ({ db, deps, variant }) => createApp({ db, deps, variant }),
  boundaries: ['fraudCheck', 'auditLog'],
};

export default config;

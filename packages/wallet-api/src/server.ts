/**
 * Runs the Wallet API on 127.0.0.1 for trying the bugs by hand.
 *
 *   npm run start -w @contractreaper/wallet-api -- --variant vulnerable --port 3000
 *
 * POST /__reset restores the seed data.
 */
import express from 'express';
import { parseArgs } from 'node:util';
import { createApp } from './app.js';
import { createDb, seed } from './db.js';
import { createRealDeps } from './deps.js';

const { values } = parseArgs({
  options: {
    variant: { type: 'string', default: 'vulnerable' },
    port: { type: 'string', default: '3000' },
    'delay-ms': { type: 'string', default: '50' },
    'fail-audit-log': { type: 'boolean', default: false },
  },
});

const variant = values.variant;
if (variant !== 'vulnerable' && variant !== 'patched') {
  console.error('--variant must be "vulnerable" or "patched"');
  process.exit(1);
}

const db = createDb();
seed(db);
const deps = createRealDeps({ delayMs: Number(values['delay-ms']), failAuditLog: values['fail-audit-log'] });

const server = express();
server.post('/__reset', (_req, res) => {
  seed(db);
  res.json({ ok: true });
});
server.use(createApp({ db, deps, variant }));

const port = Number(values.port);
server.listen(port, '127.0.0.1', () => {
  console.log(`Wallet API (${variant}) on http://127.0.0.1:${port}`);
  console.log('Seeded: w1 has ₦5,000.00, w2 has ₦2,000.00. POST /__reset to restore.');
});

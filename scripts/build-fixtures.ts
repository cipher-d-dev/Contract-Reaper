import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFixtures } from './fixtures.js';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
mkdirSync(outDir, { recursive: true });

for (const [name, data] of Object.entries(await buildFixtures())) {
  writeFileSync(join(outDir, name), JSON.stringify(data, null, 2) + '\n');
  console.log(`wrote fixtures/${name}`);
}

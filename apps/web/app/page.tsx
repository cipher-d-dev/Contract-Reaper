import { RunResponse } from '@contractreaper/contracts';
import project from '../../../fixtures/project.json';
import vulnerable from '../../../fixtures/run-vulnerable.json';
import { App } from '@/components/App';

// The prologue replays a real failure the engine found in the bundled
// Wallet API (fixtures/run-vulnerable.json, seed 1729).
const run = RunResponse.parse(vulnerable).run;
const found = run.results.find((r) => r.invariantId === 'inv_nonneg_withdraw')?.failure;
if (!found) throw new Error('fixtures/run-vulnerable.json has no withdraw failure; run `npm run fixtures`.');
const failure = found;

export default function Home() {
  return <App story={{ failure, wallets: project.fixture.wallets }} />;
}

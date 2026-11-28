# @contractreaper/core

The engine. It runs approved invariants against a target, shrinks every failure to a short repro, replays failures by seed, and writes the Reaper Report and Kiro bugfix specs.

```ts
import { runInvariants, replayFailure, renderRepairSpec } from '@contractreaper/core';
import walletApi from '@contractreaper/wallet-api/reaper.config';

const { run, report } = await runInvariants(walletApi, 'vulnerable', approvedInvariants, { seed: 1729, mode: 'both' });
const failure = run.results.find((r) => r.failure)?.failure;
const fixed = await replayFailure(walletApi, 'patched', invariant, failure); // same seed and path: 'held' once fixed
const spec = renderRepairSpec(failure, invariant, evidence); // { path: '.kiro/specs/fix-…/bugfix.md', markdown }
```

On the bundled Wallet API, a full run of all five invariants takes about 2 to 3 seconds per variant.

## How a run works

Each approved invariant becomes one `fast-check` property. Each family has a plan (`src/families.ts`) that says what to generate, what requests to send and how to judge the result:

| Family | Generates | Fails when |
|---|---|---|
| `non_negative_balance` | `concurrency` withdrawals (or transfers) from one wallet | Any balance ends below 0 |
| `idempotency` | `repeats` identical requests with one key | The effect or any response differs from sending the request once (a sequential control run) |
| `transfer_conservation` | 1 to 3 transfers, and optionally one async step that throws | The total across wallets changes |

There are two layers:

1. **Scheduler (decides pass or fail).** Every `fraudCheck` and `auditLog` call parks until `fast-check`'s scheduler releases it, so the scheduler alone picks the interleaving. Requests are sent in-process (`src/inject.ts`) with no socket at all. Nothing waits on I/O, so a seed and path replay byte for byte. Every failure the search finds is replayed before it's reported, which proves it reproduces.
2. **Burst (realism only).** The same scenario over real HTTP on `127.0.0.1`, all requests at once, with boundaries that wait a few milliseconds. It reports "47 of 50 bursts broke it" next to the scheduler result and never decides pass or fail. The transfer family has no burst, because its bug needs a step to fail halfway and only the scheduler can inject that.

Amounts shrink toward the full balance rather than toward 1, so a minimal repro reads "two ₦5,000.00 withdrawals from a ₦5,000.00 wallet".

## Limits

- Request shapes follow the bundled Wallet API: `{ amount }` for endpoints with a wallet id in the path, and the invariant's from/to/amount fields for transfers. Other APIs are future work.
- A target must implement `TargetConfig` (see `packages/wallet-api/src/reaper.config.ts`): inject its async steps, clock and ids through `deps`, and avoid real timers or I/O inside handlers. Otherwise replays won't be exact.
- A target that never answers is reported as `error`, not `violated`.
- Analysing the OpenAPI file and source to propose invariants (`evidence/*`, `propose`) isn't built yet.

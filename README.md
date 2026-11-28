# ContractReaper

**Find the business-rule failures your happy-path tests missed, reproduce them, and hand Kiro a bugfix spec.**

ContractReaper reads a TypeScript/Express money API (its OpenAPI file and handler source), proposes the rules that should always hold, such as *a balance never goes below zero* or *a retried deposit credits once*, and asks a human to approve them. It then attacks the approved rules with [fast-check](https://fast-check.dev/), forcing the race interleavings that break them. Each failure is shrunk to the smallest replayable repro, saved with its seed and written up as a Reaper Report. Kiro reads the report through an MCP server and works from a generated bugfix spec. Replaying the same seed goes green once the fix lands.

Built for Kiroween 2026 (Frankenstein category).

## Status

Early. This is what exists today:

| Part | State |
|---|---|
| `packages/contracts`: shared types and Zod schemas, including the invariant DSL | Done, tested |
| `fixtures/`: API responses so the dashboard can be built before the API routes exist | Done; runs and reports are real engine output |
| `packages/wallet-api`: sample Wallet API with 3 planted bugs, vulnerable and patched | Done, each bug reproduced by tests |
| `packages/core`: run, shrink, replay, report, repair | Done, tested against the Wallet API |
| `packages/core`: analyse and propose (evidence extraction) | Not started |
| `packages/mcp`: MCP server for Kiro | Not started |
| `packages/cli`: the `reaper` command | Not started |
| `apps/web`: Next.js dashboard | Not started |

## Quick start

Node 20 or newer. Works on Windows, macOS and Linux.

```bash
npm install
npm test
```

Other scripts:

| Command | Does |
|---|---|
| `npm run build` | Compiles `packages/contracts` to `dist/` |
| `npm run typecheck` | Type-checks the packages and scripts |
| `npm run fixtures` | Regenerates `fixtures/*.json` from `scripts/fixtures.ts` |
| `npm run wallet -- --variant vulnerable` | Builds and runs the sample Wallet API on `http://127.0.0.1:3000` |

## Repo layout

```text
packages/
  contracts/   shared types + Zod schemas (the line between engine and UI)
  core/        the engine: analyse, propose, run, report, repair
  wallet-api/  bundled sample Wallet API with 3 planted bugs
  mcp/         MCP server over stdio for Kiro
  cli/         the `reaper` command
apps/
  web/         Next.js dashboard
fixtures/      sample API responses for building the UI
scripts/       fixture generator
.kiro/         steering, specs, hooks, agent and MCP config (committed, never gitignored)
```

## How the invariants work

Approved rules are stored as data, not code. `packages/contracts` defines a closed union of three rule families, each a strict Zod object:

| Family | Breaks when |
|---|---|
| `non_negative_balance` | Concurrent requests take a balance below zero |
| `idempotency` | Repeating a request with the same `Idempotency-Key` repeats the side effect or returns a different response |
| `transfer_conservation` | The total across wallets changes, or a debit lands without its credit |

Anything that doesn't parse is rejected, including LLM output, and only invariants with `status: "approved"` can be run.

Money is integer kobo everywhere (`500000` = ₦5,000.00). Use `formatKobo` from `@contractreaper/contracts` to display it.

## Safety

ContractReaper only tests the bundled sample or a local target you explicitly approve. It never edits your source files or deploys anything. A run where every invariant held means *no violation was found in that run*, not that the API is correct.

## Licence

[MIT](LICENSE)

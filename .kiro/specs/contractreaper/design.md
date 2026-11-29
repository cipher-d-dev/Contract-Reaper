# Design: ContractReaper

## Overview

```text
 OpenAPI + source ──analyse──▶ candidates ──person approves──▶ approved invariants
                                                                   │
                                                          run (scheduler + burst)
                                                                   │
                          ┌──────────── failure (seed, path, shrunk repro) ─────────┐
                          ▼                                                         ▼
                    Reaper Report                                       bugfix spec (.kiro/specs)
                                                                                    │
                                                    Kiro fixes the handler ◀────────┘
                                                                   │
                                                     replay same seed + path ──▶ green
```

Three front ends share one engine and one state directory:

| Front end | Package | Used by |
|---|---|---|
| CLI (`reaper`) | `packages/cli` | Developers, the Kiro hook, CI |
| MCP server (stdio) | `packages/mcp` | Kiro and the `reaper` agent |
| Dashboard + `/api/*` | `apps/web` | The hosted demo (sandbox) and local projects |

All of them go through `Workspace` in `packages/core`, which owns `.contractreaper/` (analysis, invariants, runs, failures, reports).

## Contracts first

`packages/contracts` holds every cross-package type as a Zod schema. The invariant DSL is a closed discriminated union of three strict objects (`non_negative_balance`, `idempotency`, `transfer_conservation`). Anything that doesn't parse, including LLM output, never becomes an invariant. The dashboard was built against `fixtures/` (real engine output) before the routes existed.

Money is integer kobo throughout, so no floating-point money can exist.

## Target adapter

A target implements `TargetConfig` (`packages/wallet-api/src/reaper.config.ts`). It provides:

- `createApp({ db, deps, variant })`
- a fresh in-memory database and a `seed` function
- `deps`: the async steps (`fraudCheck`, `auditLog`), the clock, the id generator and a balance recorder

Injecting these is what makes runs deterministic. The engine controls every async boundary, so it alone decides the interleaving.

## Engine

- **Families** (`core/src/families.ts`): each family defines what to generate, which requests to send and how to judge the result.
- **Scheduler layer (decides pass or fail):** every injected async step parks until fast-check's scheduler releases it. Requests go in-process (`core/src/inject.ts`) with no sockets, so a seed and path replay exactly. Every failure is replayed before it's reported.
- **Burst layer (realism only):** the same scenario over real HTTP on `127.0.0.1`, reported as "N of M bursts broke it".
- **Shrinking:** amounts shrink toward the full balance, not toward 1, so the minimal repro reads naturally ("two ₦5,000.00 withdrawals from a ₦5,000.00 wallet").
- **Isolation:** each run and replay executes in a fresh child process (`core/src/worker.ts`) that loads the target's current source. A fix is picked up without rebuilding, and a hung target is killed after 2 minutes.

## Repair

`renderRepairSpec` maps a failure to a Kiro bugfix spec: current, expected and unchanged behaviour, the reproduction with step order, the evidence, a labelled hypothesis, acceptance criteria and a "Do not" list. The only paths it writes are under `.kiro/specs/`, and the resolved path is checked before writing.

## Kiro integration

| Piece | File | Role |
|---|---|---|
| MCP config | `.kiro/settings/mcp.json` | Starts `packages/mcp/dist/bin.js` and auto-approves the three read-only tools |
| Steering | `.kiro/steering/*.md` | Product rules, tech conventions, the repair loop |
| Hook | `.kiro/hooks/reap-on-save.json` | On saving a Wallet API handler, runs the invariants and writes specs for new failures |
| Agent | `.kiro/agents/reaper.json` | Repair-loop agent: MCP tools, read, and write limited to the target's source with approval |

Safety is enforced in the tools, not just in prompts. No MCP tool approves invariants or edits source, and `run_tests` refuses unapproved invariants.

## Error handling

Every user-facing error is `{ error: { code, message, next } }`, where `next` is the action to take. A target that never answers is `error`, not `violated`.

## Testing

- Wallet API tests reproduce each planted bug by hand with a gate harness, and show that the patched variant holds.
- Engine tests check that the vulnerable variant breaks exactly the expected invariants, the patched variant holds them, and replays are exact.
- CLI and MCP tests drive the real commands and the real MCP protocol.
- Dashboard API tests cover sandbox and local modes.

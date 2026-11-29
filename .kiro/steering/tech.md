---
inclusion: always
---

# ContractReaper: tech and structure

- TypeScript (strict), ES modules, Node 20 or newer. Works on Windows, macOS and Linux.
- Workspaces, run with **bun** (`bun install`, `bun run …`). Don't use npm, pnpm or yarn.
- Validation is Zod. Every type that crosses a package boundary lives in `packages/contracts` and is inferred from a schema.
- Tests use vitest. `bun run test` builds first, then runs every package's tests.
- Money is integer **kobo** everywhere (`500000` = ₦5,000.00). Never use floats for money. Display it with `formatKobo`.

## Layout

| Path | Holds |
|---|---|
| `packages/contracts` | Shared Zod schemas and types, including the invariant DSL. The line between the engine and the UI |
| `packages/core` | The engine: analyse, run (scheduler + burst), shrink, replay, report, repair |
| `packages/wallet-api` | The sample target. `src/vulnerable/` holds the planted bugs, `src/patched/` the fixes, `src/reaper.config.ts` the target adapter |
| `packages/cli` | The `reaper` command |
| `packages/mcp` | The MCP server Kiro talks to (stdio) |
| `apps/web` | Next.js dashboard and `/api/*` routes |
| `fixtures/` | Real engine output the dashboard can be built against |
| `.kiro/` | Steering, specs, hooks, the `reaper` agent and MCP config. Committed on purpose |

## Commands

```bash
bun run build                 # compile every package (needed before the CLI or MCP server works)
bun run test                  # build + vitest
bun run typecheck             # packages, scripts, tests and the web app
bun run reaper -- analyse     # propose invariants from the OpenAPI file
bun run reaper -- run --seed 1729
bun run reaper -- replay <failureId>
bun run reaper -- ci          # exit 1 on any violation
```

Every run and replay loads the target's current source in a fresh child process, so a fix to a handler is picked up without rebuilding.

## Conventions

- Targets inject their async steps, clock and id generator through `deps` so the scheduler controls them. Don't add real timers, `Date.now()` or I/O inside a handler. If you do, replays stop being exact.
- Every request shares one SQLite connection. Never hold a transaction open across an `await`. Do the async work first, then a synchronous transaction.
- Errors to users have the shape `{ error: { code, message, next } }`. `next` tells them what to do.

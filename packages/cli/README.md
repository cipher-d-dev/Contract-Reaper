# @contractreaper/cli

The `reaper` command. From the repo root, run it with `npm run reaper -- <command>` after `npm run build`.

```bash
npm run reaper -- analyse
npm run reaper -- approve --all-recommended
npm run reaper -- run --seed 1729
npm run reaper -- repair fail_nonneg_withdraw_1729
npm run reaper -- replay fail_nonneg_withdraw_1729
```

| Command | Does |
|---|---|
| `init [--target <path>] [--variant vulnerable\|patched]` | Points the workspace at a `reaper.config.ts`. Without it, the bundled Wallet API is used. |
| `analyse` | Reads the target's OpenAPI file and proposes invariants. Re-running keeps approvals for invariants that haven't changed. |
| `list [--status <s>]` | Shows invariants. |
| `approve <id...>` / `--all-recommended` | Approves invariants. `--all-recommended` approves high-confidence candidates only. `--concurrency <n>` or `--repeats <n>` edits one as you approve it. |
| `reject <id...>` | Rejects invariants. |
| `run [--seed n] [--runs n] [--mode scheduler\|burst\|both] [--variant v] [--only id,...]` | Runs approved invariants and writes the Reaper Report. |
| `replay <failureId> [--variant v]` | Replays a saved failure against the current code. Exit 0 means green. |
| `repair <failureId>` | Writes `.kiro/specs/fix-<invariant>/bugfix.md`. |
| `report [<runId>]` | Prints a Reaper Report (default: the latest). |
| `ci` | Like `run`, but exits 1 on any violation or error. For the Kiro hook and CI. |

Every command takes `--workspace <dir>` (default: the current directory) and `--json`.

State lives in `.contractreaper/` in the workspace (gitignored). Each run and replay loads the target's current source in a fresh child process, so a fix is picked up without rebuilding. A run that takes over 2 minutes is stopped.

# @contractreaper/mcp

A local MCP server over stdio. It gives Kiro a small, controlled set of ContractReaper tools: run approved invariants, read a failure, write a bugfix spec, and replay a failure to confirm a fix.

## Connect Kiro

Build first:

```bash
npm run build
```

Then add the server to Kiro's workspace MCP config, `.kiro/settings/mcp.json`:

```json
{
  "mcpServers": {
    "contractreaper": {
      "command": "node",
      "args": ["packages/mcp/dist/bin.js", "--workspace", "."],
      "disabled": false,
      "autoApprove": ["get_project_summary", "list_invariants", "get_failure_report"]
    }
  }
}
```

Check this against [Kiro's MCP docs](https://kiro.dev/docs/mcp/) in case the format has changed. If Kiro doesn't start the server from the workspace root, replace `"."` with the absolute path to the repo.

## Tools

| Tool | Input | Does | Writes |
|---|---|---|---|
| `get_project_summary` | none | Target, endpoints, invariant counts, last run and its failure ids | Nothing |
| `list_invariants` | `status?` | Invariants with the evidence each cites | Nothing |
| `run_tests` | `invariantIds?`, `mode?`, `seed?`, `runs?`, `variant?`, `replayFailureId?` | Runs approved invariants, or replays one failure against the current code | The run and report in `.contractreaper/` |
| `get_failure_report` | `failureId` | The shrunk repro, async step order, balance timeline, expected vs actual, evidence | Nothing |
| `create_repair_spec` | `failureId` | A Kiro bugfix spec | `.kiro/specs/fix-<invariant>/bugfix.md` only |

## Safety boundaries

- No tool edits source files, changes the target's data or deploys anything.
- **No tool approves invariants.** Approval stays with a person, through `reaper approve` or the dashboard. `run_tests` refuses anything unapproved and says how to approve it.
- Tests run in-process, or on `127.0.0.1` for the burst. Nothing goes to the network.
- `create_repair_spec` checks that the resolved path is inside `.kiro/specs/` before writing.
- Errors come back as `{ "error": { "code", "message", "next" } }`. `next` tells the developer what to do.

## The repair loop

1. `run_tests` → the summary lists `fail_nonneg_withdraw_1729`.
2. `get_failure_report` with that id → two ₦5,000 withdrawals, `fraudCheck(B) → fraudCheck(A)`, balance −₦5,000.
3. `create_repair_spec` → `.kiro/specs/fix-inv_nonneg_withdraw/bugfix.md`.
4. Kiro works from the bugfix spec and proposes a change; the developer reviews it.
5. `run_tests` with `replayFailureId` → "Green: replaying fail_nonneg_withdraw_1729 no longer breaks inv_nonneg_withdraw."

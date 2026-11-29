---
inclusion: always
---

# ContractReaper: product

ContractReaper finds the business-rule failures a money API's happy-path tests miss. It reads a TypeScript/Express API's OpenAPI file and handler source and proposes **invariants**, the rules that must always hold. After a person approves them, it attacks them with fast-check, forcing the async interleavings that break them. Each failure is shrunk to the smallest repro, saved with its seed and path, and written up as a Reaper Report. Kiro reads the report through the `contractreaper` MCP server and fixes the bug from a generated bugfix spec. Replaying the same seed goes green once the fix lands.

The bundled target is `packages/wallet-api`, a wallet service with three planted bugs: a withdraw race, a deposit idempotency race, and a non-atomic transfer.

## Rules that are never broken

- **Only a person approves invariants**, through `reaper approve` or the dashboard. Never approve, reject or edit an invariant yourself, and never touch `.contractreaper/`, which holds that state.
- **Never weaken a test to make it pass.** Don't lower an invariant's `concurrency` or `repeats`, and don't remove or skip the async step (`fraudCheck`, `auditLog`) that exposes a race. A fix makes the check and the write atomic. It doesn't hide the interleaving.
- **"Held" means no violation was found in that run**, not that the API is correct. Say it that way.
- The "Suggested investigation" in a bugfix spec is a hypothesis. Read the handler before you trust it.
- ContractReaper never deploys anything or sends traffic beyond `127.0.0.1`. Keep it that way.

## Words

| Term | Meaning |
|---|---|
| Invariant | An approved rule from one of three families: `non_negative_balance`, `idempotency`, `transfer_conservation` |
| Failure | A saved, shrunk, replayable violation, e.g. `fail_nonneg_withdraw_1729` (invariant + seed) |
| Replay | Rerunning a failure's seed and path against the current code. Green means fixed |
| Reaper Report | The Markdown write-up of a run in `.contractreaper/reports/` |
| Bugfix spec | `.kiro/specs/fix-<invariant>/bugfix.md`, written by `create_repair_spec` or `reaper repair` |
| Variant | `vulnerable` (planted bugs) or `patched` (fixed) build of the bundled Wallet API |

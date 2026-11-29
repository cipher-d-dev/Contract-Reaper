---
inclusion: fileMatch
fileMatchPattern: [".kiro/specs/fix-*/**", "packages/wallet-api/src/**/*.ts"]
---

# Working a ContractReaper failure

Follow this loop for any bugfix spec under `.kiro/specs/fix-*/` or any change to a Wallet API handler.

1. **Read the failure.** Call `get_failure_report` with the failure id from the spec. Note the requests, the order the async steps resolved in, and the balance timeline. That order *is* the bug.
2. **Read the handler.** The spec's "Suggested investigation" is a hypothesis. Confirm it in the code before changing anything.
3. **Make the smallest fix that makes the check and the write atomic.** Typical shapes:
   - Balance races: a conditional write, e.g. `UPDATE … WHERE id = ? AND balance >= ?`, and check `changes === 1`.
   - Idempotency races: claim the key *before* the first `await`. A repeat waits for the first request and returns its response.
   - Non-atomic transfers: do the async work first, then debit and credit in one synchronous SQLite transaction.
4. **Keep the unchanged behaviour.** The spec lists it. Response shapes and status codes don't change.
5. **Replay.** Call `run_tests` with `replayFailureId`. Green means that exact interleaving no longer breaks the rule.
6. **Run the rest.** Call `run_tests` with a fresh seed and confirm every other approved invariant still holds.
7. Tick the spec's acceptance criteria and hand the change to the developer for review.

## Never

- Weaken, reject or re-scope the invariant, or lower its `concurrency` or `repeats`.
- Remove, skip or reorder away the `fraudCheck` / `auditLog` await to hide the race.
- Edit `src/patched/` to fix a `vulnerable` failure, or copy the patched file over the vulnerable one without explaining the change. The point is a fix a reviewer can follow.
- Edit anything under `.contractreaper/`.

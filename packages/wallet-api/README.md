# @contractreaper/wallet-api

A small Express + SQLite wallet service with three planted transactional bugs. It's the bundled target ContractReaper attacks in the demo. All data is synthetic: money is integer kobo, and the two seeded wallets are `w1` (₦5,000.00) and `w2` (₦2,000.00).

It ships in two variants that share everything except three handlers:

| Endpoint | Planted bug (`src/vulnerable/`) | Fix (`src/patched/`) | Invariant it breaks |
|---|---|---|---|
| `POST /wallets/{id}/withdraw` | Checks the balance, awaits `fraudCheck`, then subtracts with no guard | `UPDATE … WHERE id = ? AND balance >= ?` and checks `changes === 1` | Balance never goes below zero |
| `POST /wallets/{id}/deposit` | Looks up the `Idempotency-Key`, awaits `auditLog`, and only then saves the key | Claims the key before the await; a repeat waits for the first request and gets its response | A retried deposit credits once |
| `POST /transfers` | Debit, await `auditLog`, credit, with no transaction | Writes the audit log first, then debit and credit in one SQLite transaction | Transfers never create or destroy money |

`POST /wallets`, `GET /wallets/{id}` and withdraw idempotency are correct in both variants. They give the engine invariants that should hold.

## Try a bug by hand

From the repo root:

```bash
npm run wallet -- --variant vulnerable
```

In another terminal, send two ₦5,000 withdrawals at the same time:

```bash
curl -s -X POST localhost:3000/wallets/w1/withdraw -H 'content-type: application/json' -d '{"amount":500000}' & curl -s -X POST localhost:3000/wallets/w1/withdraw -H 'content-type: application/json' -d '{"amount":500000}'; wait
```

Both return 200 and `w1` ends at `-500000`. Run it again with `--variant patched` and the second gets a 409. `POST /__reset` restores the seed data. `--fail-audit-log` makes every `auditLog` call throw, which shows the transfer bug.

## How ContractReaper attaches

`src/reaper.config.ts` is the target adapter (`TargetConfig` in `@contractreaper/contracts`). It gives the engine a fresh in-memory database, a `seed` function, and `createApp({ db, deps, variant })`. The async steps (`fraudCheck`, `auditLog`), the clock, the id generator and a balance recorder are all injected through `deps`. That lets the scheduler pick the order those steps resolve in, make them throw, and replay a run byte for byte.

## Notes for the engine

- **Why the patched transfer doesn't wrap the old code in `BEGIN … COMMIT`.** Every request shares one SQLite connection. A transaction held open across an `await` would swallow other requests' writes. So the await moved out of the middle, and the transaction itself is synchronous.
- **Don't inject requests with light-my-request.** On an Express app it rewrites Express's shared request prototype, which breaks every real HTTP server in the same process, including the burst layer. The tests send requests over loopback HTTP on a random port instead.
- `test/harness.ts` has a small gate that parks every `fraudCheck` and `auditLog` call until the test releases or fails it. It's a hand-driven stand-in for `fast-check`'s scheduler.

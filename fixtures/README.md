# Fixtures

Sample responses for every dashboard route, so the UI can be built before the engine exists. Each file is a body type from `@contractreaper/contracts`.

| File | Route | Shows |
|---|---|---|
| `project.json` | `GET /api/project` | The Wallet API's 5 endpoints and its two seeded wallets |
| `analyse.json` | `POST /api/analyse` | 7 evidence items and 5 candidate invariants |
| `run-vulnerable.json` | `POST /api/runs` | 3 violated (with timelines and repros), 2 held |
| `run-patched.json` | `POST /api/runs` | All 5 held |
| `replay-patched.json` | `POST /api/runs/replay` | The withdraw failure replayed against the patched API, now held |
| `repair-spec.json` | `POST /api/repair-specs` | The Kiro bugfix spec for the withdraw failure |
| `error.json` | any route | The `{ error: { code, message } }` shape |

Things the UI should handle that these files exercise:

- The transfer failure in `run-vulnerable.json` has **no `burst`** field. That bug only shows up when `auditLog` throws, which only the scheduler can inject.
- Balances can be **negative** (`-500000`). `formatKobo` renders them as `−₦5,000.00`.
- Every `timeline` is ordered by `t` and starts from the fixture balance.

## Editing

Don't edit the JSON by hand. Change `scripts/fixtures.ts`, then run:

```bash
npm run fixtures
```

`npm test` checks every file against its schema, checks that the files agree with each other, and fails if the JSON is out of date.

The evidence in `analyse.json` is located in the real Wallet API files when the fixtures are built, and `npm test` fails if a file, line or snippet stops matching. Runs, failures and reports are hand-written sample output until the engine produces the real thing. Each failure shown matches what the planted-bug tests in `packages/wallet-api` actually reproduce.

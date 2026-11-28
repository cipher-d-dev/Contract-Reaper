# @contractreaper/contracts

Shared Zod schemas and the TypeScript types inferred from them. The engine, MCP server, CLI and dashboard all use these.

```ts
import { Invariant, RunResponse, formatKobo, type Failure } from '@contractreaper/contracts';

const run = RunResponse.parse(await res.json()); // throws on a bad body
formatKobo(-500000); // "−₦5,000.00"
```

| Module | Holds |
|---|---|
| `money` | `Kobo`, `formatKobo` |
| `common` | `Endpoint`, `Target`, `RunMode`, `ReaperMode` |
| `evidence` | `Evidence` |
| `invariant` | The DSL: `Invariant` and its three families, `ApprovedInvariant` |
| `run` | `Step`, `TimelineEntry`, `Failure`, `InvariantResult`, `Run` |
| `report` | `ReaperReport`, `Tombstone`, `RepairSpec` |
| `api` | Request and response bodies for every `/api/*` route, and `ApiError` |

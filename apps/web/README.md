# apps/web

The Next.js dashboard and its `/api/*` routes.

## The page

One page that tells the story as you scroll, then lets you do it yourself. Zero naira is the ground line: a balance stands on it, an overdraft digs into the soil, and broken terms are buried there.

1. **Prologue:** a real failure from the engine (`fixtures/run-vulnerable.json`, seed 1729), replayed one step per scroll position. Two withdrawal slips pass the same balance check, the wallet sinks to −₦5,000.00, and a tombstone rises.
2. **The contract:** the OpenAPI file is read when the section scrolls into view, and each piece of evidence is shown at its real line.
3. **The terms:** candidates on one sheet. Approving one stamps it; only stamped terms run.
4. **The trial:** run against the buggy or fixed Wallet API. Broken terms become tombstones with their epitaphs; held ones stay standing.
5. **The autopsy:** the requests, the order the slow steps finished in, the balance replayed step by step, a replay on the fixed API, and the bugfix spec to download.

Type is Literata throughout, with IBM Plex Mono only for real code. Both include the ₦ glyph. Motion follows scrolling or a click and is switched off for people who prefer reduced motion; the prologue then shows its steps as a list.

## Run it

```bash
npm run web
```

That builds the packages and starts `next dev` on http://localhost:3000. To build the dashboard for production:

```bash
npm run web:build
```

To build the UI with no server at all, against `fixtures/`, set `NEXT_PUBLIC_USE_FIXTURES=1`.

## Modes

| `REAPER_MODE` | For | State |
|---|---|---|
| `sandbox` (default) | The hosted demo | None on the server. The browser keeps approvals and sends them with each run. Runs the bundled Wallet API in-process. |
| `local` | A project on disk (`REAPER_WORKSPACE`, default: the repo root) | `.contractreaper/` in the workspace, shared with the CLI and the MCP server |

## API

Every body is a type from `@contractreaper/contracts`. Every error is `{ error: { code, message, next? } }` with a 4xx or 5xx status.

| Route | Body | Response | Notes |
|---|---|---|---|
| `GET /api/health` | | `{ ok: true }` | Call on load to wake a sleeping host |
| `GET /api/project` | | `ProjectResponse` | Target name, endpoints, seeded wallets |
| `POST /api/analyse` | `{}` | `AnalyseResponse` | Evidence and candidates. Local mode also saves them. |
| `PATCH /api/invariants/:id` | `{ status, concurrency? }` | `Invariant` | Local only. The sandbox answers 405 `sandbox_is_stateless`. |
| `POST /api/runs` | `{ invariants, target, mode, seed? }` | `{ run, report }` | Synchronous, about 2 seconds. One at a time in the sandbox (429 `busy`). |
| `POST /api/runs/replay` | `{ failure, target, invariant? }` | `InvariantResult` | Same seed and path. `sandbox:patched` turns the planted bugs green. |
| `POST /api/repair-specs` | `{ failure, invariant? }` | `{ path, markdown }` | The sandbox returns it for preview and download. Local mode writes the file. |

In the sandbox, pass `invariant` to replay and repair when the person edited it (for example its concurrency). Otherwise the analysed one is used.

## Using the API from the UI

Use `lib/api.ts`, not `fetch`. It validates every response against the contracts, throws `ApiRequestError` (`status`, `code`, `message`, `next`) on errors, and switches to fixtures with `NEXT_PUBLIC_USE_FIXTURES=1`:

```ts
import { api, ApiRequestError } from '@/lib/api';

const { evidence, candidates } = await api.analyse();
const { run, report } = await api.run(approved, 'sandbox:vulnerable', 'both');
const fixed = await api.replay(run.results[0].failure!, 'sandbox:patched');
```

## Layout

- `app/api/*/route.ts`: thin route files that re-export handlers.
- `lib/server/handlers.ts`: the handlers, tested in `test/api.test.ts` as plain `Request → Response` functions.
- `lib/server/engine.ts`: loads `@contractreaper/core` and the sample API at runtime. They're workspace symlinks with a native module, so they must not be bundled.
- `lib/api.ts`: the client for the UI.

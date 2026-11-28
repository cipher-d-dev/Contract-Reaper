import { errorResult, type AppContext, type Result } from './context.js';

/**
 * Correct idempotency: claim the key before doing anything async, so a repeat
 * either waits for the first request or gets its saved response. The claim
 * and the check run with no await between them, so they can't interleave.
 */
export async function idempotent(
  ctx: AppContext,
  scopedKey: string | undefined,
  run: () => Promise<Result>,
): Promise<Result> {
  if (scopedKey === undefined) return run();

  const running = ctx.inflight.get(scopedKey);
  if (running) return running;

  const saved = ctx.db.prepare('SELECT status, response FROM idempotency_keys WHERE key = ?').get(scopedKey) as
    | { status: number | null; response: string | null }
    | undefined;
  if (saved) {
    if (saved.status === null || saved.response === null) {
      return errorResult(409, 'request_in_progress', 'A request with this Idempotency-Key is still being processed.');
    }
    return { status: saved.status, body: JSON.parse(saved.response) };
  }

  ctx.db.prepare('INSERT INTO idempotency_keys (key, status, response) VALUES (?, NULL, NULL)').run(scopedKey);
  const release = () => ctx.db.prepare('DELETE FROM idempotency_keys WHERE key = ?').run(scopedKey);

  const promise = run()
    .then((result) => {
      if (result.status >= 500) {
        release(); // let the client retry
      } else {
        ctx.db
          .prepare('UPDATE idempotency_keys SET status = ?, response = ? WHERE key = ?')
          .run(result.status, JSON.stringify(result.body), scopedKey);
      }
      return result;
    })
    .catch((err: unknown) => {
      release();
      throw err;
    })
    .finally(() => ctx.inflight.delete(scopedKey));

  ctx.inflight.set(scopedKey, promise);
  return promise;
}

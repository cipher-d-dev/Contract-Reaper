import { z } from 'zod';

/** An operation in OpenAPI path form, e.g. "POST /wallets/{id}/withdraw". */
export const Endpoint = z
  .string()
  .regex(/^(GET|POST|PUT|PATCH|DELETE) \/\S*$/, 'expected "<METHOD> /path", e.g. "POST /wallets/{id}/withdraw"');
export type Endpoint = z.infer<typeof Endpoint>;

export const IsoDateTime = z.string().datetime({ offset: true });

/** Which API the runner attacks. Sandbox targets are the bundled Wallet API. */
export const Target = z.enum(['sandbox:vulnerable', 'sandbox:patched', 'local']);
export type Target = z.infer<typeof Target>;

/** scheduler: deterministic, decides pass/fail. burst: real HTTP, realism number only. */
export const RunMode = z.enum(['scheduler', 'burst', 'both']);
export type RunMode = z.infer<typeof RunMode>;

/** REAPER_MODE: the hosted sandbox or a local project folder. */
export const ReaperMode = z.enum(['sandbox', 'local']);
export type ReaperMode = z.infer<typeof ReaperMode>;

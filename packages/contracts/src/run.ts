import { z } from 'zod';
import { IsoDateTime, RunMode, Target } from './common.js';
import { Kobo } from './money.js';

export const Step = z
  .object({
    /** Which simulated client sent it: A, B, C, ... */
    actor: z.string().regex(/^[A-P]$/),
    request: z
      .object({
        method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
        path: z.string().startsWith('/'),
        headers: z.record(z.string()).optional(),
        body: z.unknown().optional(),
      })
      .strict(),
    response: z
      .object({
        status: z.number().int().min(100).max(599),
        body: z.unknown(),
      })
      .strict(),
  })
  .strict();
export type Step = z.infer<typeof Step>;

/** One balance read or write, recorded during the run. The Run screen animates these. */
export const TimelineEntry = z
  .object({
    t: z.number().int().nonnegative(),
    walletId: z.string().min(1),
    balance: Kobo,
    label: z.string().min(1),
  })
  .strict();
export type TimelineEntry = z.infer<typeof TimelineEntry>;

export const Failure = z
  .object({
    id: z.string().min(1),
    invariantId: z.string().min(1),
    /** fast-check replay pair: the same seed and path reproduce the same case. */
    seed: z.number().int(),
    path: z.string(),
    /** The shrunk repro, usually two steps. */
    steps: z.array(Step).min(1),
    /** The order the async boundaries resolved in. */
    schedule: z.array(z.string()),
    timeline: z.array(TimelineEntry),
    expected: z.string().min(1),
    actual: z.string().min(1),
    /** One line for the tombstone, e.g. "2 requests, one balance check, ₦5,000.00 from nowhere." */
    epitaph: z.string().min(1),
  })
  .strict();
export type Failure = z.infer<typeof Failure>;

export const InvariantResult = z
  .object({
    invariantId: z.string().min(1),
    status: z.enum(['held', 'violated', 'error']),
    runsTried: z.number().int().nonnegative(),
    failure: Failure.optional(),
    /** Realism check only, never decides pass/fail. e.g. 47 of 50 bursts broke it. */
    burst: z
      .object({ bursts: z.number().int().nonnegative(), hits: z.number().int().nonnegative() })
      .strict()
      .refine((b) => b.hits <= b.bursts, 'hits cannot exceed bursts')
      .optional(),
    /** Set when status is "error". */
    error: z.string().optional(),
  })
  .strict()
  .superRefine((r, ctx) => {
    if (r.status === 'violated' && !r.failure) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'a violated result needs a failure', path: ['failure'] });
    }
    if (r.status !== 'violated' && r.failure) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'only a violated result has a failure', path: ['failure'] });
    }
    if (r.failure && r.failure.invariantId !== r.invariantId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'failure.invariantId must match', path: ['failure', 'invariantId'] });
    }
  });
export type InvariantResult = z.infer<typeof InvariantResult>;

export const Run = z
  .object({
    id: z.string().min(1),
    startedAt: IsoDateTime,
    target: Target,
    mode: RunMode,
    seed: z.number().int(),
    numRuns: z.number().int().positive(),
    results: z.array(InvariantResult),
  })
  .strict();
export type Run = z.infer<typeof Run>;

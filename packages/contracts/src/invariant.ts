import { z } from 'zod';
import { Endpoint } from './common.js';

export const InvariantFamily = z.enum(['non_negative_balance', 'idempotency', 'transfer_conservation']);
export type InvariantFamily = z.infer<typeof InvariantFamily>;

export const InvariantStatus = z.enum(['candidate', 'approved', 'rejected']);
export type InvariantStatus = z.infer<typeof InvariantStatus>;

const InvariantBase = z.object({
  /** Stable across re-analysis: derived from family + endpoint. */
  id: z.string().min(1),
  /** Short name, e.g. "Balance never goes below zero". */
  title: z.string().min(1),
  /** One sentence for the Approve screen and the video. */
  plainEnglish: z.string().min(1),
  evidenceIds: z.array(z.string().min(1)).min(1),
  confidence: z.enum(['high', 'medium']),
  origin: z.enum(['template', 'llm']),
  status: InvariantStatus,
});

export const NonNegativeBalanceInvariant = InvariantBase.extend({
  family: z.literal('non_negative_balance'),
  endpoint: Endpoint,
  field: z.string().min(1),
  /** How many requests race each other. */
  concurrency: z.number().int().min(2).max(16),
}).strict();

export const IdempotencyInvariant = InvariantBase.extend({
  family: z.literal('idempotency'),
  endpoint: Endpoint,
  header: z.string().min(1),
  /** How many times the same key is sent. */
  repeats: z.number().int().min(2).max(16),
}).strict();

export const TransferConservationInvariant = InvariantBase.extend({
  family: z.literal('transfer_conservation'),
  endpoint: Endpoint,
  fromField: z.string().min(1),
  toField: z.string().min(1),
  amountField: z.string().min(1),
}).strict();

/**
 * The invariant DSL. A closed union of strict objects: no free-form code,
 * and anything that fails to parse (LLM output included) is rejected.
 */
export const Invariant = z.discriminatedUnion('family', [
  NonNegativeBalanceInvariant,
  IdempotencyInvariant,
  TransferConservationInvariant,
]);
export type Invariant = z.infer<typeof Invariant>;
export type NonNegativeBalanceInvariant = z.infer<typeof NonNegativeBalanceInvariant>;
export type IdempotencyInvariant = z.infer<typeof IdempotencyInvariant>;
export type TransferConservationInvariant = z.infer<typeof TransferConservationInvariant>;

/** Only approved invariants may be run. */
export const ApprovedInvariant = Invariant.refine((inv) => inv.status === 'approved', {
  message: 'only approved invariants can be run',
  path: ['status'],
});

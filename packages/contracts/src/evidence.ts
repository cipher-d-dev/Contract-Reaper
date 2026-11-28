import { z } from 'zod';
import { Endpoint } from './common.js';

export const EvidenceKind = z.enum([
  'non_negative_field',
  'idempotency_header',
  'transfer_shape',
  'check_then_act',
  'multi_write_no_tx',
]);
export type EvidenceKind = z.infer<typeof EvidenceKind>;

/** Something the analyser actually read in a file. Never invented. */
export const Evidence = z
  .object({
    id: z.string().min(1),
    kind: EvidenceKind,
    source: z.enum(['openapi', 'code']),
    file: z.string().min(1),
    line: z.number().int().positive(),
    snippet: z.string().min(1),
    endpoint: Endpoint.optional(),
  })
  .strict();
export type Evidence = z.infer<typeof Evidence>;

import { z } from 'zod';

export const Tombstone = z
  .object({
    invariantId: z.string().min(1),
    /** One line for the grave, e.g. "Two withdrawals, one check, ₦5,000 from nowhere." */
    epitaph: z.string().min(1),
    failureId: z.string().min(1),
  })
  .strict();
export type Tombstone = z.infer<typeof Tombstone>;

export const ReaperReport = z
  .object({
    runId: z.string().min(1),
    summary: z
      .object({ held: z.number().int().nonnegative(), violated: z.number().int().nonnegative() })
      .strict(),
    tombstones: z.array(Tombstone),
    markdown: z.string().min(1),
  })
  .strict();
export type ReaperReport = z.infer<typeof ReaperReport>;

/** A Kiro bugfix spec written by `repair`, normally under .kiro/specs/fix-<invariant>/bugfix.md. */
export const RepairSpec = z
  .object({
    path: z.string().regex(/^\.kiro\/specs\/fix-[a-z0-9_-]+\/bugfix\.md$/, 'repair specs live under .kiro/specs/fix-*/bugfix.md'),
    markdown: z.string().min(1),
  })
  .strict();
export type RepairSpec = z.infer<typeof RepairSpec>;

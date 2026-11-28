/**
 * Request and response bodies for the dashboard's /api/* routes.
 * See "Dashboard API contract" in the architecture doc.
 */
import { z } from 'zod';
import { Endpoint, ReaperMode, RunMode, Target } from './common.js';
import { Evidence } from './evidence.js';
import { Invariant, InvariantStatus } from './invariant.js';
import { Kobo } from './money.js';
import { RepairSpec, ReaperReport } from './report.js';
import { Failure, InvariantResult, Run } from './run.js';

/** Every error: { error: { code, message } } with a 4xx or 5xx status. */
export const ApiError = z
  .object({
    error: z
      .object({
        code: z.string().min(1),
        message: z.string().min(1),
        /** What the developer can do about it, when there is something. */
        next: z.string().min(1).optional(),
      })
      .strict(),
  })
  .strict();
export type ApiError = z.infer<typeof ApiError>;

// GET /api/health
export const HealthResponse = z.object({ ok: z.literal(true) }).strict();
export type HealthResponse = z.infer<typeof HealthResponse>;

// GET /api/project
export const ProjectEndpoint = z
  .object({ endpoint: Endpoint, summary: z.string().min(1) })
  .strict();
export type ProjectEndpoint = z.infer<typeof ProjectEndpoint>;

export const FixtureWallet = z
  .object({ id: z.string().min(1), owner: z.string().min(1), balance: Kobo })
  .strict();
export type FixtureWallet = z.infer<typeof FixtureWallet>;

export const ProjectResponse = z
  .object({
    mode: ReaperMode,
    name: z.string().min(1),
    endpoints: z.array(ProjectEndpoint),
    /** The starting data every run is seeded with. */
    fixture: z.object({ wallets: z.array(FixtureWallet) }).strict(),
  })
  .strict();
export type ProjectResponse = z.infer<typeof ProjectResponse>;

// POST /api/analyse
export const AnalyseRequest = z.object({}).strict();
export type AnalyseRequest = z.infer<typeof AnalyseRequest>;
export const AnalyseResponse = z
  .object({ evidence: z.array(Evidence), candidates: z.array(Invariant) })
  .strict();
export type AnalyseResponse = z.infer<typeof AnalyseResponse>;

// PATCH /api/invariants/:id (local mode only)
export const PatchInvariantRequest = z
  .object({
    status: InvariantStatus,
    concurrency: z.number().int().min(2).max(16).optional(),
  })
  .strict();
export type PatchInvariantRequest = z.infer<typeof PatchInvariantRequest>;

// POST /api/runs
export const RunRequest = z
  .object({
    invariants: z.array(Invariant).min(1),
    target: Target,
    mode: RunMode,
    seed: z.number().int().optional(),
  })
  .strict()
  .refine((r) => r.invariants.every((i) => i.status === 'approved'), {
    message: 'only approved invariants can be run',
    path: ['invariants'],
  });
export type RunRequest = z.infer<typeof RunRequest>;
export const RunResponse = z.object({ run: Run, report: ReaperReport }).strict();
export type RunResponse = z.infer<typeof RunResponse>;

// POST /api/runs/replay
export const ReplayRequest = z
  .object({
    failure: Failure,
    target: Target,
    /** Sandbox only: the invariant as the browser approved it (e.g. with an edited concurrency). Defaults to the analysed one. */
    invariant: Invariant.optional(),
  })
  .strict();
export type ReplayRequest = z.infer<typeof ReplayRequest>;
export const ReplayResponse = InvariantResult;
export type ReplayResponse = z.infer<typeof ReplayResponse>;

// POST /api/repair-specs
export const RepairSpecRequest = z
  .object({
    failure: Failure,
    /** Sandbox only, as for ReplayRequest. */
    invariant: Invariant.optional(),
  })
  .strict();
export type RepairSpecRequest = z.infer<typeof RepairSpecRequest>;
export const RepairSpecResponse = RepairSpec;
export type RepairSpecResponse = z.infer<typeof RepairSpecResponse>;

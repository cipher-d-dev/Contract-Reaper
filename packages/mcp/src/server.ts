/**
 * The ContractReaper MCP server: a small, controlled tool surface for Kiro.
 *
 * Safety boundaries:
 * - No tool edits source files, changes the target's data or deploys anything.
 * - No tool approves invariants. Approval stays with a person (`reaper approve`).
 * - run_tests only runs invariants a person already approved, in-process or on 127.0.0.1.
 * - create_repair_spec only writes .kiro/specs/fix-<id>/bugfix.md inside the workspace.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { Workspace, WorkspaceError } from '@contractreaper/core';

const json = (data: unknown) => JSON.stringify(data, null, 2);

function ok(summary: string, data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: `${summary}\n\n${json(data)}` }] };
}

function fail(err: unknown): CallToolResult {
  const error =
    err instanceof WorkspaceError
      ? { code: err.code, message: err.message, ...(err.next ? { next: err.next } : {}) }
      : { code: 'internal', message: err instanceof Error ? err.message : String(err) };
  return { isError: true, content: [{ type: 'text', text: json({ error }) }] };
}

async function guard(fn: () => Promise<CallToolResult> | CallToolResult): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    return fail(err);
  }
}

export function createServer(workspaceRoot: string): McpServer {
  const ws = new Workspace(workspaceRoot);
  const server = new McpServer({ name: 'contractreaper', version: '0.0.0' });

  server.registerTool(
    'get_project_summary',
    {
      title: 'Project summary',
      description: 'The target under test, its endpoints, how many invariants are candidate/approved/rejected, and the last run with its failure ids.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () => guard(() => ok('ContractReaper workspace summary.', ws.summary())),
  );

  server.registerTool(
    'list_invariants',
    {
      title: 'List invariants',
      description: 'Invariants with their status and the evidence they cite. Only approved invariants can be run; a person approves them with `reaper approve`.',
      inputSchema: { status: z.enum(['candidate', 'approved', 'rejected']).optional().describe('Only invariants with this status') },
      annotations: { readOnlyHint: true },
    },
    ({ status }) =>
      guard(() => {
        const evidence = ws.analysis()?.evidence ?? [];
        const list = ws
          .invariants()
          .filter((i) => !status || i.status === status)
          .map((i) => ({ ...i, evidence: evidence.filter((e) => i.evidenceIds.includes(e.id)) }));
        return ok(`${list.length} invariant(s)${status ? ` with status ${status}` : ''}.`, list);
      }),
  );

  server.registerTool(
    'run_tests',
    {
      title: 'Run tests',
      description:
        'Runs approved invariants against the target and writes the Reaper Report, or, with replayFailureId, replays one saved failure with its seed and path against the current code (green means fixed). Never runs unapproved invariants.',
      inputSchema: {
        invariantIds: z.array(z.string()).optional().describe('Approved invariants to run; default all approved'),
        replayFailureId: z.string().optional().describe('Replay this saved failure instead of searching'),
        mode: z.enum(['scheduler', 'burst', 'both']).optional().describe('scheduler decides pass/fail; burst adds a real-HTTP realism number'),
        seed: z.number().int().optional(),
        runs: z.number().int().min(1).max(1000).optional().describe('Generated cases per invariant (default 100)'),
        variant: z.enum(['vulnerable', 'patched']).optional().describe('Which variant of the bundled sample to test'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) =>
      guard(async () => {
        if (args.replayFailureId) {
          const result = await ws.replay(args.replayFailureId, args.variant);
          const verdict =
            result.status === 'held'
              ? `Green: replaying ${args.replayFailureId} no longer breaks ${result.invariantId}.`
              : result.status === 'violated'
                ? `Still failing: ${args.replayFailureId} still breaks ${result.invariantId}.`
                : `The replay errored: ${result.error ?? 'unknown error'}`;
          return ok(verdict, result);
        }
        const { run, report, reportPath } = await ws.run({
          ...(args.invariantIds ? { invariantIds: args.invariantIds } : {}),
          ...(args.mode ? { mode: args.mode } : {}),
          ...(args.seed !== undefined ? { seed: args.seed } : {}),
          ...(args.runs !== undefined ? { numRuns: args.runs } : {}),
          ...(args.variant ? { variant: args.variant } : {}),
        });
        return ok(
          `Run ${run.id}: ${report.summary.violated} violated, ${report.summary.held} held. Report: ${reportPath}. A held invariant means no violation was found in this run, not that the API is correct.`,
          {
            runId: run.id,
            target: run.target,
            seed: run.seed,
            reportPath,
            results: run.results.map((r) => ({
              invariantId: r.invariantId,
              status: r.status,
              runsTried: r.runsTried,
              ...(r.burst ? { burst: r.burst } : {}),
              ...(r.failure ? { failureId: r.failure.id, epitaph: r.failure.epitaph } : {}),
              ...(r.error ? { error: r.error } : {}),
            })),
          },
        );
      }),
  );

  server.registerTool(
    'get_failure_report',
    {
      title: 'Get failure report',
      description: 'One saved failure: the invariant it broke, the shrunk reproduction, the order the async steps resolved in, the balance timeline, expected vs actual, and the cited evidence.',
      inputSchema: { failureId: z.string().describe('e.g. fail_nonneg_withdraw_1729') },
      annotations: { readOnlyHint: true },
    },
    ({ failureId }) =>
      guard(() => {
        const { failure, invariant, run } = ws.findFailure(failureId);
        const evidence = (ws.analysis()?.evidence ?? []).filter((e) => invariant.evidenceIds.includes(e.id));
        return ok(`${failure.id} broke ${invariant.id} (${invariant.title}) in run ${run.run.id}. ${failure.epitaph}`, {
          runId: run.run.id,
          target: run.run.target,
          invariant,
          failure,
          evidence,
        });
      }),
  );

  server.registerTool(
    'create_repair_spec',
    {
      title: 'Create repair spec',
      description:
        'Writes a Kiro bugfix spec for a saved failure to .kiro/specs/fix-<invariant>/bugfix.md (the only place this tool writes) and returns its Markdown. The suggested fix in it is a hypothesis for the developer to review.',
      inputSchema: { failureId: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ failureId }) =>
      guard(() => {
        const spec = ws.repair(failureId);
        return { content: [{ type: 'text', text: `${spec.written ? 'Wrote' : 'Updated'} ${spec.path}.\n\n${spec.markdown}` }] };
      }),
  );

  return server;
}

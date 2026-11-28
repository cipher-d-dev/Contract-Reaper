import { parseArgs } from 'node:util';
import { RunMode, type Invariant, type InvariantResult } from '@contractreaper/contracts';
import { Workspace, WorkspaceError } from '@contractreaper/core';

const HELP = `reaper: find the business rules a money API never wrote down, and break them.

Usage: reaper <command> [options]

Commands
  init [--target <path>] [--variant vulnerable|patched]
                         Point the workspace at a reaper.config.ts (default: the bundled Wallet API)
  analyse                Read the OpenAPI file and propose invariants
  list [--status <s>]    Show invariants (candidate, approved, rejected)
  approve <id...>        Approve invariants. --all-recommended approves every high-confidence candidate.
                         --concurrency <n> or --repeats <n> edits the invariant as you approve it.
  reject <id...>         Reject invariants
  run [--seed <n>] [--runs <n>] [--mode scheduler|burst|both] [--variant <v>] [--only <id,...>]
                         Run the approved invariants and write the Reaper Report
  replay <failureId> [--variant <v>]
                         Replay a saved failure with the same seed and path
  repair <failureId>     Write a Kiro bugfix spec to .kiro/specs/fix-<invariant>/bugfix.md
  report [<runId>]       Print the Reaper Report for a run (default: the latest)
  ci [--seed <n>] [--runs <n>]
                         Run the approved invariants; exit 1 on any violation or error

Options
  --workspace <dir>      The project root (default: the current directory)
  --json                 Print machine-readable JSON
  -h, --help             Show this help
`;

interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
}

const STATUS_MARK: Record<InvariantResult['status'], string> = { held: '✓', violated: '✝', error: '⚠' };

function intOption(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n)) throw new WorkspaceError('bad_option', `--${name} must be a whole number.`);
  return n;
}

function variantOption(value: string | undefined) {
  if (value === undefined) return undefined;
  if (value !== 'vulnerable' && value !== 'patched') throw new WorkspaceError('bad_option', '--variant must be "vulnerable" or "patched".');
  return value;
}

function describe(inv: Invariant): string {
  const knob = inv.family === 'non_negative_balance' ? `concurrency ${inv.concurrency}` : inv.family === 'idempotency' ? `repeats ${inv.repeats}` : '';
  return `${inv.id.padEnd(28)} ${inv.status.padEnd(9)} ${inv.confidence.padEnd(6)} ${inv.endpoint}${knob ? `  (${knob})` : ''}\n${' '.repeat(29)}${inv.title}`;
}

function printResults(io: Io, results: InvariantResult[], invariants: Invariant[]) {
  for (const r of results) {
    const inv = invariants.find((i) => i.id === r.invariantId);
    const burst = r.burst ? `, burst ${r.burst.hits}/${r.burst.bursts}` : '';
    io.out(`${STATUS_MARK[r.status]} ${r.status.padEnd(8)} ${r.invariantId} (${r.runsTried} runs${burst})${inv ? `  ${inv.title}` : ''}`);
    if (r.failure) {
      io.out(`    ${r.failure.epitaph}`);
      io.out(`    failure ${r.failure.id}  seed ${r.failure.seed}  path ${r.failure.path}`);
    }
    if (r.error) io.out(`    ${r.error}`);
  }
}

export async function main(argv: string[], io: Io = { out: (s) => console.log(s), err: (s) => console.error(s) }): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        workspace: { type: 'string' },
        target: { type: 'string' },
        variant: { type: 'string' },
        status: { type: 'string' },
        seed: { type: 'string' },
        runs: { type: 'string' },
        mode: { type: 'string' },
        only: { type: 'string' },
        concurrency: { type: 'string' },
        repeats: { type: 'string' },
        'all-recommended': { type: 'boolean' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (err) {
    io.err(`${(err as Error).message}\n\nRun \`reaper --help\` for usage.`);
    return 2;
  }
  const { values: v, positionals } = parsed;
  const [command, ...args] = positionals;
  if (v.help || !command) {
    io.out(HELP);
    return command || v.help ? 0 : 2;
  }

  const ws = new Workspace(v.workspace ?? process.cwd());
  const json = (data: unknown) => io.out(JSON.stringify(data, null, 2));

  try {
    switch (command) {
      case 'init': {
        const config = ws.init(v.target, variantOption(v.variant));
        if (v.json) json(config);
        else io.out(`Workspace ready: target ${config.target} (${config.variant}). Next: reaper analyse`);
        return 0;
      }

      case 'analyse':
      case 'analyze': {
        const { analysis, invariants, added, reset } = await ws.analyse();
        if (v.json) {
          json({ analysis, invariants, added, reset });
          return 0;
        }
        io.out(`Read ${analysis.openapi}: ${analysis.endpoints.length} endpoints, ${analysis.evidence.length} pieces of evidence.`);
        for (const w of analysis.warnings) io.out(`  warning: ${w}`);
        io.out('');
        for (const inv of invariants) io.out(describe(inv));
        io.out('');
        if (reset.length) io.out(`Changed since last analysis, back to candidate: ${reset.join(', ')}`);
        io.out(`${added.length} new. Review them, then: reaper approve <id> (or --all-recommended)`);
        return 0;
      }

      case 'list': {
        const status = v.status;
        if (status && !['candidate', 'approved', 'rejected'].includes(status)) throw new WorkspaceError('bad_option', '--status must be candidate, approved or rejected.');
        const list = ws.invariants().filter((i) => !status || i.status === status);
        if (v.json) json(list);
        else if (list.length === 0) io.out(status ? `No ${status} invariants.` : 'No invariants yet. Run: reaper analyse');
        else for (const inv of list) io.out(describe(inv));
        return 0;
      }

      case 'approve':
      case 'reject': {
        const edit = { concurrency: intOption(v.concurrency, 'concurrency'), repeats: intOption(v.repeats, 'repeats') };
        let changed: Invariant[];
        if (command === 'approve' && v['all-recommended']) {
          if (args.length) throw new WorkspaceError('bad_option', 'Give ids or --all-recommended, not both.');
          changed = ws.approveRecommended();
        } else {
          if (args.length === 0) throw new WorkspaceError('bad_option', `Which invariants? e.g. reaper ${command} inv_nonneg_withdraw`);
          changed = ws.setStatus(args, command === 'approve' ? 'approved' : 'rejected', {
            ...(edit.concurrency !== undefined ? { concurrency: edit.concurrency } : {}),
            ...(edit.repeats !== undefined ? { repeats: edit.repeats } : {}),
          });
        }
        if (v.json) json(changed);
        else if (changed.length === 0) io.out('Nothing to approve: no high-confidence candidates left.');
        else for (const inv of changed) io.out(`${command === 'approve' ? 'Approved' : 'Rejected'} ${inv.id}: ${inv.title}`);
        return 0;
      }

      case 'run':
      case 'ci': {
        const mode = v.mode === undefined ? undefined : RunMode.safeParse(v.mode);
        if (mode && !mode.success) throw new WorkspaceError('bad_option', '--mode must be scheduler, burst or both.');
        const seed = intOption(v.seed, 'seed');
        const numRuns = intOption(v.runs, 'runs');
        const variant = variantOption(v.variant);
        const result = await ws.run({
          ...(seed !== undefined ? { seed } : {}),
          ...(numRuns !== undefined ? { numRuns } : {}),
          ...(mode?.success ? { mode: mode.data } : {}),
          ...(variant ? { variant } : {}),
          ...(v.only ? { invariantIds: v.only.split(',').map((s) => s.trim()).filter(Boolean) } : {}),
        });
        const bad = result.run.results.filter((r) => r.status !== 'held');
        if (v.json) json(result);
        else {
          io.out(`Run ${result.run.id} against ${result.run.target}, seed ${result.run.seed}`);
          printResults(io, result.run.results, ws.invariants());
          io.out('');
          io.out(`${result.report.summary.violated} violated, ${result.report.summary.held} held. Report: ${result.reportPath}`);
          if (result.report.summary.violated > 0) io.out('Next: reaper repair <failureId>');
          else io.out('No violation found in this run. That is not proof the API is correct.');
        }
        return command === 'ci' && bad.length > 0 ? 1 : 0;
      }

      case 'replay': {
        const [failureId] = args;
        if (!failureId) throw new WorkspaceError('bad_option', 'Which failure? e.g. reaper replay fail_nonneg_withdraw_1729');
        const result = await ws.replay(failureId, variantOption(v.variant));
        if (v.json) json(result);
        else {
          printResults(io, [result], ws.invariants());
          io.out(result.status === 'held' ? 'Green: the same seed and path no longer break the invariant.' : '');
        }
        return result.status === 'held' ? 0 : 1;
      }

      case 'repair': {
        const [failureId] = args;
        if (!failureId) throw new WorkspaceError('bad_option', 'Which failure? e.g. reaper repair fail_nonneg_withdraw_1729');
        const spec = ws.repair(failureId);
        if (v.json) json(spec);
        else io.out(`${spec.written ? 'Wrote' : 'Updated'} ${spec.path}. Open it in Kiro as a bugfix spec.`);
        return 0;
      }

      case 'report': {
        const runs = ws.runs();
        const run = args[0] ? runs.find((r) => r.run.id === args[0]) : runs.at(-1);
        if (!run) throw new WorkspaceError('no_run', args[0] ? `No run called ${args[0]}.` : 'No runs yet.', 'Run: reaper run');
        if (v.json) json(run);
        else io.out(run.report.markdown);
        return 0;
      }

      default:
        io.err(`Unknown command "${command}".\n\n${HELP}`);
        return 2;
    }
  } catch (err) {
    if (err instanceof WorkspaceError) {
      if (v.json) io.err(JSON.stringify({ error: { code: err.code, message: err.message, ...(err.next ? { next: err.next } : {}) } }));
      else io.err(`error: ${err.message}${err.next ? `\n${err.next}` : ''}`);
      return 1;
    }
    throw err;
  }
}

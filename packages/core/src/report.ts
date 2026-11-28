import type { Failure, Invariant, ReaperReport, Run, Step } from '@contractreaper/contracts';

export function renderStep(step: Step, i: number): string {
  const headers = step.request.headers
    ? ' ' + Object.entries(step.request.headers).map(([k, v]) => `${k}: ${v}`).join(', ')
    : '';
  const body = step.request.body === undefined ? '' : ` \`${JSON.stringify(step.request.body)}\``;
  return `${i + 1}. **${step.actor}** \`${step.request.method} ${step.request.path}\`${headers}${body} → ${step.response.status} \`${JSON.stringify(step.response.body)}\``;
}

export function renderRepro(f: Failure): string[] {
  return [
    ...f.steps.map(renderStep),
    '',
    f.schedule.length > 0 ? `Async steps resolved in this order: ${f.schedule.join(' → ')}` : 'No async steps were involved.',
  ];
}

/** The Reaper Report: one section per invariant, a tombstone for each violation. */
export function renderReport(run: Run, invariants: Invariant[]): ReaperReport {
  const byId = new Map(invariants.map((i) => [i.id, i]));
  const violated = run.results.filter((r) => r.status === 'violated');
  const held = run.results.filter((r) => r.status === 'held').length;
  const errored = run.results.filter((r) => r.status === 'error').length;

  const lines: string[] = [
    `# Reaper Report: ${run.id}`,
    '',
    `- Target: \`${run.target}\``,
    `- Mode: ${run.mode}`,
    `- Seed: ${run.seed}`,
    `- Runs per invariant: ${run.numRuns}`,
    `- Started: ${run.startedAt}`,
    '',
    `**${violated.length} violated, ${held} held${errored ? `, ${errored} errored` : ''}.**`,
    '',
    'A held invariant means no violation was found in this run. It does not prove the API is correct.',
    '',
  ];

  for (const r of run.results) {
    const inv = byId.get(r.invariantId);
    const title = inv?.title ?? r.invariantId;
    const burst = r.burst ? [`- Real HTTP burst: ${r.burst.hits} of ${r.burst.bursts} bursts broke it`] : [];
    if (r.status === 'error') {
      lines.push(`## ⚠ ${title}`, '', `The run errored: ${r.error ?? 'unknown error'}`, '');
      continue;
    }
    if (r.status === 'held' || !r.failure) {
      lines.push(`## ✓ ${title}`, '', `Held after ${r.runsTried} runs.`, ...(burst.length ? ['', ...burst] : []), '');
      continue;
    }
    const f = r.failure;
    lines.push(
      `## ✝ ${title}`,
      '',
      `> ${f.epitaph}`,
      '',
      `- Invariant: \`${r.invariantId}\` (${inv?.family ?? 'unknown'}) on \`${inv?.endpoint ?? 'unknown'}\``,
      `- Found after ${r.runsTried} of ${run.numRuns} runs`,
      ...burst,
      `- Replay: seed ${f.seed}, path \`${f.path}\` (failure \`${f.id}\`)`,
      '',
      '**Minimal reproduction**',
      '',
      ...renderRepro(f),
      '',
      `- Expected: ${f.expected}`,
      `- Actual: ${f.actual}`,
      '',
    );
  }

  return {
    runId: run.id,
    summary: { held, violated: violated.length },
    tombstones: violated.map((r) => ({ invariantId: r.invariantId, epitaph: r.failure!.epitaph, failureId: r.failure!.id })),
    markdown: lines.join('\n'),
  };
}

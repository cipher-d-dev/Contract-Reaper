/**
 * Hand-written sample data for the dashboard, built from one source so the
 * files stay consistent with each other and with the contracts schemas.
 *
 * Run `npm run fixtures` to regenerate fixtures/*.json after editing this file.
 * The test suite fails if the committed JSON and this file disagree.
 *
 * Evidence is located in the real Wallet API files at build time, so every
 * file, line and snippet is one the code actually contains. The rest
 * (runs, failures, reports) is hand-written sample output until the engine
 * produces the real thing; the planted-bug tests in packages/wallet-api
 * reproduce each failure shown here.
 */
import {
  AnalyseResponse,
  ApiError,
  formatKobo,
  type Evidence,
  type Failure,
  type Invariant,
  type InvariantResult,
  ProjectResponse,
  RepairSpecResponse,
  ReplayResponse,
  type ReaperReport,
  type Run,
  RunResponse,
} from '../packages/contracts/src/index.js';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEED = 1729;
const STARTED_AT = '2026-11-28T12:00:00.000Z';
const NUM_RUNS = 100;

// ---------------------------------------------------------------- project

const project: ProjectResponse = {
  mode: 'sandbox',
  name: 'Wallet API (bundled sample)',
  endpoints: [
    { endpoint: 'POST /wallets', summary: 'Create a wallet' },
    { endpoint: 'GET /wallets/{id}', summary: 'Get a wallet and its balance' },
    { endpoint: 'POST /wallets/{id}/deposit', summary: 'Add money to a wallet. Accepts an Idempotency-Key header.' },
    { endpoint: 'POST /wallets/{id}/withdraw', summary: 'Take money out of a wallet. Accepts an Idempotency-Key header.' },
    { endpoint: 'POST /transfers', summary: 'Move money from one wallet to another' },
  ],
  fixture: {
    wallets: [
      { id: 'w1', owner: 'Ada (synthetic)', balance: 500_000 },
      { id: 'w2', owner: 'Tunde (synthetic)', balance: 200_000 },
    ],
  },
};

// ---------------------------------------------------------------- evidence

const OPENAPI = 'packages/wallet-api/openapi.yaml';
const SRC = 'packages/wallet-api/src/vulnerable';
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Finds `lines` (compared trimmed) in a repo file, starting after the first
 * line containing `after`, and returns the 1-based line number and the
 * snippet as it appears in the file, dedented. Throws if it isn't there, so
 * the fixtures can't cite code that doesn't exist.
 */
function locate(file: string, lines: string[], after?: string): { line: number; snippet: string } {
  const text = readFileSync(join(REPO_ROOT, file), 'utf8').split('\n');
  let from = 0;
  if (after !== undefined) {
    from = text.findIndex((l) => l.includes(after));
    if (from < 0) throw new Error(`${file}: anchor not found: ${after}`);
  }
  for (let i = from; i + lines.length <= text.length; i++) {
    if (lines.every((l, j) => text[i + j]!.trim() === l.trim())) {
      const found = text.slice(i, i + lines.length);
      const indent = Math.min(...found.map((l) => l.length - l.trimStart().length));
      return { line: i + 1, snippet: found.map((l) => l.slice(indent)).join('\n') };
    }
  }
  throw new Error(`${file}: snippet not found: ${lines[0]}`);
}

const evidence: Evidence[] = [
  {
    id: 'ev_openapi_balance_min0',
    kind: 'non_negative_field',
    source: 'openapi',
    file: OPENAPI,
    ...locate(OPENAPI, ['balance:', 'type: integer', 'description: Balance in kobo', 'minimum: 0'], 'Wallet:'),
  },
  {
    id: 'ev_openapi_deposit_idem',
    kind: 'idempotency_header',
    source: 'openapi',
    file: OPENAPI,
    ...locate(OPENAPI, ['- name: Idempotency-Key', 'in: header', 'required: false'], '/wallets/{id}/deposit:'),
    endpoint: 'POST /wallets/{id}/deposit',
  },
  {
    id: 'ev_openapi_withdraw_idem',
    kind: 'idempotency_header',
    source: 'openapi',
    file: OPENAPI,
    ...locate(OPENAPI, ['- name: Idempotency-Key', 'in: header', 'required: false'], '/wallets/{id}/withdraw:'),
    endpoint: 'POST /wallets/{id}/withdraw',
  },
  {
    id: 'ev_openapi_transfer_shape',
    kind: 'transfer_shape',
    source: 'openapi',
    file: OPENAPI,
    ...locate(
      OPENAPI,
      [
        'required: [fromWalletId, toWalletId, amount]',
        'properties:',
        'fromWalletId: { type: string }',
        'toWalletId: { type: string }',
        'amount: { type: integer, minimum: 1 }',
      ],
      '/transfers:',
    ),
    endpoint: 'POST /transfers',
  },
  {
    id: 'ev_code_withdraw_check_then_act',
    kind: 'check_then_act',
    source: 'code',
    file: `${SRC}/withdraw.ts`,
    ...locate(`${SRC}/withdraw.ts`, [
      'if (wallet.balance < amount) return insufficientFunds(id);',
      'await deps.fraudCheck({ walletId: id, amount });',
      "db.prepare('UPDATE wallets SET balance = balance - ? WHERE id = ?').run(amount, id);",
    ]),
    endpoint: 'POST /wallets/{id}/withdraw',
  },
  {
    id: 'ev_code_deposit_key_late',
    kind: 'check_then_act',
    source: 'code',
    file: `${SRC}/deposit.ts`,
    ...locate(`${SRC}/deposit.ts`, [
      'if (seen) return { status: 201, body: JSON.parse(seen.response) };',
      "await deps.auditLog({ type: 'deposit', walletId: id, amount });",
      "db.prepare('UPDATE wallets SET balance = balance + ? WHERE id = ?').run(amount, id);",
    ]),
    endpoint: 'POST /wallets/{id}/deposit',
  },
  {
    id: 'ev_code_transfer_multi_write',
    kind: 'multi_write_no_tx',
    source: 'code',
    file: `${SRC}/transfer.ts`,
    ...locate(`${SRC}/transfer.ts`, [
      'if (debit.run(amount, fromWalletId, amount).changes !== 1) return insufficientFunds(fromWalletId);',
      "deps.recorder.balance('write', fromWalletId, balanceOf(db, fromWalletId));",
      "await deps.auditLog({ type: 'transfer', fromWalletId, toWalletId, amount });",
      'credit.run(amount, toWalletId);',
    ]),
    endpoint: 'POST /transfers',
  },
];

// ---------------------------------------------------------------- invariants

const candidates: Invariant[] = [
  {
    id: 'inv_nonneg_withdraw',
    family: 'non_negative_balance',
    endpoint: 'POST /wallets/{id}/withdraw',
    field: 'balance',
    concurrency: 2,
    title: 'Balance never goes below zero',
    plainEnglish: 'Two withdrawals at the same time must not spend money the wallet does not have.',
    evidenceIds: ['ev_openapi_balance_min0', 'ev_code_withdraw_check_then_act'],
    confidence: 'high',
    origin: 'template',
    status: 'candidate',
  },
  {
    id: 'inv_idem_deposit',
    family: 'idempotency',
    endpoint: 'POST /wallets/{id}/deposit',
    header: 'Idempotency-Key',
    repeats: 2,
    title: 'A retried deposit credits once',
    plainEnglish: 'Sending the same deposit twice with one Idempotency-Key must credit the wallet once and return the first response.',
    evidenceIds: ['ev_openapi_deposit_idem', 'ev_code_deposit_key_late'],
    confidence: 'high',
    origin: 'template',
    status: 'candidate',
  },
  {
    id: 'inv_conservation_transfer',
    family: 'transfer_conservation',
    endpoint: 'POST /transfers',
    fromField: 'fromWalletId',
    toField: 'toWalletId',
    amountField: 'amount',
    title: 'Transfers never create or destroy money',
    plainEnglish: 'The total across all wallets stays the same after any transfer, even one that fails halfway.',
    evidenceIds: ['ev_openapi_transfer_shape', 'ev_code_transfer_multi_write'],
    confidence: 'high',
    origin: 'template',
    status: 'candidate',
  },
  {
    id: 'inv_nonneg_transfer',
    family: 'non_negative_balance',
    endpoint: 'POST /transfers',
    field: 'balance',
    concurrency: 2,
    title: 'Transfers never overdraw the sender',
    plainEnglish: 'Two transfers out of one wallet at the same time must not take its balance below zero.',
    evidenceIds: ['ev_openapi_balance_min0', 'ev_openapi_transfer_shape'],
    confidence: 'medium',
    origin: 'template',
    status: 'candidate',
  },
  {
    id: 'inv_idem_withdraw',
    family: 'idempotency',
    endpoint: 'POST /wallets/{id}/withdraw',
    header: 'Idempotency-Key',
    repeats: 2,
    title: 'A retried withdrawal debits once',
    plainEnglish: 'Sending the same withdrawal twice with one Idempotency-Key must debit the wallet once and return the first response.',
    evidenceIds: ['ev_openapi_withdraw_idem'],
    confidence: 'medium',
    origin: 'template',
    status: 'candidate',
  },
];

const approved: Invariant[] = candidates.map((c) => ({ ...c, status: 'approved' }));

// ---------------------------------------------------------------- failures

const failNonNegWithdraw: Failure = {
  id: 'fail_nonneg_withdraw',
  invariantId: 'inv_nonneg_withdraw',
  seed: SEED,
  path: '37:0:0:1',
  steps: [
    {
      actor: 'A',
      request: { method: 'POST', path: '/wallets/w1/withdraw', body: { amount: 500_000 } },
      response: { status: 200, body: { walletId: 'w1', balance: 0, transactionId: 'tx_0001' } },
    },
    {
      actor: 'B',
      request: { method: 'POST', path: '/wallets/w1/withdraw', body: { amount: 500_000 } },
      response: { status: 200, body: { walletId: 'w1', balance: -500_000, transactionId: 'tx_0002' } },
    },
  ],
  schedule: ['fraudCheck(A)', 'fraudCheck(B)'],
  timeline: [
    { t: 0, walletId: 'w1', balance: 500_000, label: 'A reads balance, check passes' },
    { t: 1, walletId: 'w1', balance: 500_000, label: 'B reads balance, check passes' },
    { t: 2, walletId: 'w1', balance: 0, label: 'A fraudCheck resolves, A debits ₦5,000.00' },
    { t: 3, walletId: 'w1', balance: -500_000, label: 'B fraudCheck resolves, B debits ₦5,000.00' },
  ],
  expected: 'w1 balance stays at or above ₦0.00; the second withdrawal is refused with 409.',
  actual: 'Both withdrawals returned 200 and w1 balance is −₦5,000.00.',
};

const failIdemDeposit: Failure = {
  id: 'fail_idem_deposit',
  invariantId: 'inv_idem_deposit',
  seed: SEED,
  path: '12:1:0',
  steps: [
    {
      actor: 'A',
      request: {
        method: 'POST',
        path: '/wallets/w2/deposit',
        headers: { 'Idempotency-Key': 'dep-7f3a' },
        body: { amount: 100_000 },
      },
      response: { status: 201, body: { walletId: 'w2', balance: 300_000, transactionId: 'tx_0001' } },
    },
    {
      actor: 'B',
      request: {
        method: 'POST',
        path: '/wallets/w2/deposit',
        headers: { 'Idempotency-Key': 'dep-7f3a' },
        body: { amount: 100_000 },
      },
      response: { status: 201, body: { walletId: 'w2', balance: 400_000, transactionId: 'tx_0002' } },
    },
  ],
  schedule: ['auditLog(A)', 'auditLog(B)'],
  timeline: [
    { t: 0, walletId: 'w2', balance: 200_000, label: 'A looks up key dep-7f3a, not seen yet' },
    { t: 1, walletId: 'w2', balance: 200_000, label: 'B looks up key dep-7f3a, not seen yet' },
    { t: 2, walletId: 'w2', balance: 300_000, label: 'A credits ₦1,000.00, then saves the key' },
    { t: 3, walletId: 'w2', balance: 400_000, label: 'B credits ₦1,000.00 again' },
  ],
  expected: 'w2 is credited ₦1,000.00 once and the repeat returns the first response (tx_0001).',
  actual: 'w2 was credited twice (₦2,000.00) and the repeat returned a new transaction, tx_0002.',
};

const failConservationTransfer: Failure = {
  id: 'fail_conservation_transfer',
  invariantId: 'inv_conservation_transfer',
  seed: SEED,
  path: '5:0',
  steps: [
    {
      actor: 'A',
      request: { method: 'POST', path: '/transfers', body: { fromWalletId: 'w1', toWalletId: 'w2', amount: 100_000 } },
      response: { status: 500, body: { error: { code: 'internal', message: 'audit log unavailable' } } },
    },
    {
      actor: 'B',
      request: { method: 'GET', path: '/wallets/w2' },
      response: { status: 200, body: { id: 'w2', owner: 'Tunde (synthetic)', balance: 200_000 } },
    },
  ],
  schedule: ['auditLog(A) throws'],
  timeline: [
    { t: 0, walletId: 'w1', balance: 500_000, label: 'Before: total across wallets is ₦7,000.00' },
    { t: 1, walletId: 'w1', balance: 400_000, label: 'A debits w1 ₦1,000.00' },
    { t: 2, walletId: 'w2', balance: 200_000, label: 'auditLog throws, w2 is never credited' },
  ],
  expected: 'Total across wallets stays ₦7,000.00; a failed transfer changes no balance.',
  actual: 'Total is ₦6,000.00: w1 lost ₦1,000.00 and w2 never received it.',
};

const epitaphs: Record<string, string> = {
  inv_nonneg_withdraw: 'Two withdrawals, one check, ₦5,000.00 from nowhere.',
  inv_idem_deposit: 'Asked once, paid twice.',
  inv_conservation_transfer: '₦1,000.00 left one wallet and never arrived at the other.',
};

// ---------------------------------------------------------------- runs

function held(invariantId: string, withBurst: boolean): InvariantResult {
  return {
    invariantId,
    status: 'held',
    runsTried: NUM_RUNS,
    ...(withBurst ? { burst: { bursts: 50, hits: 0 } } : {}),
  };
}

const vulnerableRun: Run = {
  id: 'run_fx_vulnerable',
  startedAt: STARTED_AT,
  target: 'sandbox:vulnerable',
  mode: 'both',
  seed: SEED,
  numRuns: NUM_RUNS,
  results: [
    { invariantId: 'inv_nonneg_withdraw', status: 'violated', runsTried: 38, failure: failNonNegWithdraw, burst: { bursts: 50, hits: 47 } },
    { invariantId: 'inv_idem_deposit', status: 'violated', runsTried: 13, failure: failIdemDeposit, burst: { bursts: 50, hits: 31 } },
    // No burst number: the failure needs auditLog to throw, which only the scheduler injects.
    { invariantId: 'inv_conservation_transfer', status: 'violated', runsTried: 6, failure: failConservationTransfer },
    held('inv_nonneg_transfer', true),
    held('inv_idem_withdraw', true),
  ],
};

const patchedRun: Run = {
  id: 'run_fx_patched',
  startedAt: '2026-11-28T12:05:00.000Z',
  target: 'sandbox:patched',
  mode: 'both',
  seed: SEED,
  numRuns: NUM_RUNS,
  results: approved.map((inv) => held(inv.id, true)),
};

// ---------------------------------------------------------------- report

function renderStep(step: Failure['steps'][number], i: number): string {
  const headers = step.request.headers
    ? ' ' + Object.entries(step.request.headers).map(([k, v]) => `${k}: ${v}`).join(', ')
    : '';
  const body = step.request.body === undefined ? '' : ` \`${JSON.stringify(step.request.body)}\``;
  return `${i + 1}. **${step.actor}** \`${step.request.method} ${step.request.path}\`${headers}${body} → ${step.response.status} \`${JSON.stringify(step.response.body)}\``;
}

function renderReport(run: Run, invariants: Invariant[]): ReaperReport {
  const byId = new Map(invariants.map((i) => [i.id, i]));
  const violated = run.results.filter((r) => r.status === 'violated');
  const heldCount = run.results.filter((r) => r.status === 'held').length;

  const lines: string[] = [
    `# Reaper Report: ${run.id}`,
    '',
    `- Target: \`${run.target}\``,
    `- Mode: ${run.mode}`,
    `- Seed: ${run.seed}`,
    `- Runs per invariant: ${run.numRuns}`,
    `- Started: ${run.startedAt}`,
    '',
    `**${violated.length} violated, ${heldCount} held.**`,
    '',
    'A held invariant means no violation was found in this run. It does not prove the API is correct.',
    '',
  ];

  for (const r of run.results) {
    const inv = byId.get(r.invariantId);
    const title = inv?.title ?? r.invariantId;
    if (r.status !== 'violated' || !r.failure) {
      lines.push(`## ✓ ${title}`, '', `Held after ${r.runsTried} runs.`, '');
      continue;
    }
    const f = r.failure;
    lines.push(
      `## ✝ ${title}`,
      '',
      `> ${epitaphs[r.invariantId] ?? 'Violated.'}`,
      '',
      `- Invariant: \`${r.invariantId}\` (${inv?.family ?? 'unknown'}) on \`${inv?.endpoint ?? 'unknown'}\``,
      `- Found after ${r.runsTried} of ${run.numRuns} runs`,
      ...(r.burst ? [`- Real HTTP burst: ${r.burst.hits} of ${r.burst.bursts} bursts broke it`] : []),
      `- Replay: seed ${f.seed}, path \`${f.path}\` (failure \`${f.id}\`)`,
      '',
      '**Minimal reproduction**',
      '',
      ...f.steps.map(renderStep),
      '',
      `Async steps resolved in this order: ${f.schedule.join(' → ')}`,
      '',
      `- Expected: ${f.expected}`,
      `- Actual: ${f.actual}`,
      '',
    );
  }

  return {
    runId: run.id,
    summary: { held: heldCount, violated: violated.length },
    tombstones: violated.map((r) => ({
      invariantId: r.invariantId,
      epitaph: epitaphs[r.invariantId] ?? 'Violated.',
      failureId: r.failure!.id,
    })),
    markdown: lines.join('\n'),
  };
}

// ---------------------------------------------------------------- repair spec

function renderRepairSpec(f: Failure, inv: Invariant, ev: Evidence[]): RepairSpecResponse {
  const evidenceLines = inv.evidenceIds
    .map((id) => ev.find((e) => e.id === id))
    .filter((e): e is Evidence => e !== undefined)
    .map((e) => `- \`${e.file}:${e.line}\` (${e.kind})\n\n  \`\`\`\n${e.snippet.split('\n').map((l) => '  ' + l).join('\n')}\n  \`\`\``);

  const markdown = [
    `# Bugfix: ${inv.title}`,
    '',
    `Generated by ContractReaper from failure \`${f.id}\` (seed ${f.seed}, path \`${f.path}\`). Anything under "Suggested investigation" is a hypothesis, not a confirmed root cause.`,
    '',
    '## Bug analysis',
    '',
    '### Current behavior',
    '',
    f.actual,
    '',
    '### Expected behavior',
    '',
    `${inv.plainEnglish} ${f.expected}`,
    '',
    '### Unchanged behavior',
    '',
    '- A single withdrawal that the wallet can afford still succeeds with 200 and the new balance.',
    '- A withdrawal larger than the balance is still refused with 409.',
    '- The response shape of `POST /wallets/{id}/withdraw` does not change.',
    '',
    '## Reproduction',
    '',
    ...f.steps.map(renderStep),
    '',
    `Async steps resolved in this order: ${f.schedule.join(' → ')}`,
    '',
    `Replay with the MCP tool \`run_tests\` and \`replayFailureId: "${f.id}"\`. It reruns seed ${f.seed} on path \`${f.path}\`.`,
    '',
    '## Evidence',
    '',
    ...evidenceLines,
    '',
    '## Suggested investigation (hypothesis)',
    '',
    'The handler reads the balance, awaits `fraudCheck`, then writes `balance = balance - amount` with no guard. A second request can pass the same stale check while the first is waiting. One option is a conditional update (`WHERE id = ? AND balance >= ?`) that checks `changes === 1`; other designs that make the check and the write atomic are fine.',
    '',
    '## Acceptance criteria',
    '',
    `- [ ] Replaying \`${f.id}\` holds: w1 never goes below ₦0.00.`,
    '- [ ] Of two concurrent ₦5,000.00 withdrawals from a ₦5,000.00 wallet, exactly one returns 200 and the other returns 409.',
    `- [ ] \`${inv.id}\` holds for ${NUM_RUNS} runs with a fresh seed.`,
    '- [ ] Every other approved invariant still holds.',
    '',
    '## Required regression tests',
    '',
    `- Keep \`${inv.id}\` approved and run it in CI with \`reaper ci\`.`,
    '- Add a test for two concurrent withdrawals that together exceed the balance.',
    '',
    '## Do not',
    '',
    '- Weaken, reject or delete the invariant, or lower its concurrency, to make the test pass.',
    '- Remove the `fraudCheck` call to hide the race.',
    '',
  ].join('\n');

  return { path: `.kiro/specs/fix-${inv.id}/bugfix.md`, markdown };
}

// ---------------------------------------------------------------- output

export function buildFixtures(): Record<string, unknown> {
  const replayed: ReplayResponse = held(failNonNegWithdraw.invariantId, false);
  const error: ApiError = {
    error: { code: 'invariant_not_approved', message: 'Approve inv_idem_withdraw before running it.' },
  };

  const files: Record<string, unknown> = {
    'project.json': ProjectResponse.parse(project),
    'analyse.json': AnalyseResponse.parse({ evidence, candidates }),
    'run-vulnerable.json': RunResponse.parse({ run: vulnerableRun, report: renderReport(vulnerableRun, approved) }),
    'run-patched.json': RunResponse.parse({ run: patchedRun, report: renderReport(patchedRun, approved) }),
    'replay-patched.json': ReplayResponse.parse(replayed),
    'repair-spec.json': RepairSpecResponse.parse(
      renderRepairSpec(failNonNegWithdraw, approved.find((i) => i.id === failNonNegWithdraw.invariantId)!, evidence),
    ),
    'error.json': ApiError.parse(error),
  };
  checkIntegrity(files);
  return files;
}

/** Cross-file checks the schemas can't express on their own. */
export function checkIntegrity(files: Record<string, unknown>): void {
  const analyse = AnalyseResponse.parse(files['analyse.json']);
  const project = ProjectResponse.parse(files['project.json']);
  const evidenceIds = new Set(analyse.evidence.map((e) => e.id));
  const invariantIds = new Set(analyse.candidates.map((c) => c.id));
  const endpoints = new Set(project.endpoints.map((e) => e.endpoint));
  const walletIds = new Set(project.fixture.wallets.map((w) => w.id));
  const fail = (msg: string): never => {
    throw new Error(`fixture integrity: ${msg}`);
  };

  if (analyse.candidates.length < 5) fail('analyse.json needs at least 5 candidates');
  if (evidenceIds.size !== analyse.evidence.length) fail('duplicate evidence id');
  if (invariantIds.size !== analyse.candidates.length) fail('duplicate invariant id');
  for (const e of analyse.evidence) {
    if (e.endpoint && !endpoints.has(e.endpoint)) fail(`evidence ${e.id} names unknown endpoint ${e.endpoint}`);
    const lines = readFileSync(join(REPO_ROOT, e.file), 'utf8').split('\n');
    const at = lines.slice(e.line - 1, e.line - 1 + e.snippet.split('\n').length).map((l) => l.trim());
    if (at.join('\n') !== e.snippet.split('\n').map((l) => l.trim()).join('\n')) {
      fail(`evidence ${e.id} does not match ${e.file}:${e.line}`);
    }
  }
  for (const c of analyse.candidates) {
    if (c.status !== 'candidate') fail(`${c.id} should be a candidate in analyse.json`);
    if (!endpoints.has(c.endpoint)) fail(`${c.id} names unknown endpoint ${c.endpoint}`);
    for (const id of c.evidenceIds) if (!evidenceIds.has(id)) fail(`${c.id} cites missing evidence ${id}`);
  }

  for (const name of ['run-vulnerable.json', 'run-patched.json']) {
    const { run, report } = RunResponse.parse(files[name]);
    if (report.runId !== run.id) fail(`${name}: report.runId does not match run.id`);
    const violated = run.results.filter((r) => r.status === 'violated');
    if (report.summary.violated !== violated.length) fail(`${name}: summary.violated is wrong`);
    if (report.summary.held !== run.results.filter((r) => r.status === 'held').length) fail(`${name}: summary.held is wrong`);
    if (report.tombstones.length !== violated.length) fail(`${name}: one tombstone per violated invariant`);
    for (const r of run.results) {
      if (!invariantIds.has(r.invariantId)) fail(`${name}: unknown invariant ${r.invariantId}`);
      if (r.runsTried > run.numRuns) fail(`${name}: ${r.invariantId} tried more runs than numRuns`);
      for (const entry of r.failure?.timeline ?? []) {
        if (!walletIds.has(entry.walletId)) fail(`${name}: timeline names unknown wallet ${entry.walletId}`);
      }
      if (r.failure) {
        const ts = r.failure.timeline.map((e) => e.t);
        if (ts.some((t, i) => i > 0 && t <= ts[i - 1]!)) fail(`${name}: ${r.failure.id} timeline is not in order`);
      }
    }
  }

  const vulnerable = RunResponse.parse(files['run-vulnerable.json']).run;
  if (vulnerable.results.filter((r) => r.status === 'violated').length < 3) fail('vulnerable run must show 3 violations');
  if (RunResponse.parse(files['run-patched.json']).run.results.some((r) => r.status !== 'held')) {
    fail('patched run must hold everywhere');
  }

  // Money sanity: the withdraw repro starts from the fixture balance.
  const w1 = project.fixture.wallets.find((w) => w.id === 'w1');
  const first = vulnerable.results[0]?.failure?.timeline[0];
  if (!w1 || !first || first.balance !== w1.balance) fail('withdraw timeline must start at w1 fixture balance');
  if (formatKobo(w1!.balance) !== '₦5,000.00') fail('w1 should start at ₦5,000.00');
}

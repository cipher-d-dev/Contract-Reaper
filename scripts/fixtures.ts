/**
 * Fixtures for the dashboard, built from one source so the files stay
 * consistent with each other and with the contracts schemas.
 *
 * Run `npm run fixtures` to regenerate fixtures/*.json after editing this
 * file or the engine. The test suite fails if the committed JSON is stale.
 *
 * - project.json and analyse.json are hand-written (the analyser isn't built
 *   yet), but every evidence file, line and snippet is located in the real
 *   Wallet API files, so it can't cite code that doesn't exist.
 * - The runs, replay, report and repair spec are real engine output: the
 *   five candidates approved and run against the bundled Wallet API.
 */
import {
  AnalyseResponse,
  ApiError,
  formatKobo,
  type Evidence,
  type Invariant,
  ProjectResponse,
  RepairSpecResponse,
  ReplayResponse,
  RunResponse,
} from '../packages/contracts/src/index.js';
import { renderRepairSpec, replayFailure, runInvariants } from '../packages/core/src/index.js';
import walletApi from '../packages/wallet-api/src/reaper.config.js';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEED = 1729;
const STARTED_AT = '2026-11-28T12:00:00.000Z';
const PATCHED_AT = '2026-11-28T12:05:00.000Z';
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

// ---------------------------------------------------------------- output

export async function buildFixtures(): Promise<Record<string, unknown>> {
  const options = { seed: SEED, numRuns: NUM_RUNS, mode: 'both' as const, now: () => new Date(STARTED_AT) };
  const vulnerable = await runInvariants(walletApi, 'vulnerable', approved, { ...options, runId: 'run_fx_vulnerable' });
  const patched = await runInvariants(walletApi, 'patched', approved, {
    ...options,
    runId: 'run_fx_patched',
    now: () => new Date(PATCHED_AT),
  });

  const withdrawFailure = vulnerable.run.results.find((r) => r.invariantId === 'inv_nonneg_withdraw')?.failure;
  if (!withdrawFailure) throw new Error('the engine no longer finds the withdraw race; fixtures cannot be built');
  const withdrawInvariant = approved.find((i) => i.id === 'inv_nonneg_withdraw')!;

  const error: ApiError = {
    error: { code: 'invariant_not_approved', message: 'Approve inv_idem_withdraw before running it.' },
  };

  const files: Record<string, unknown> = {
    'project.json': ProjectResponse.parse(project),
    'analyse.json': AnalyseResponse.parse({ evidence, candidates }),
    'run-vulnerable.json': RunResponse.parse(vulnerable),
    'run-patched.json': RunResponse.parse(patched),
    'replay-patched.json': ReplayResponse.parse(await replayFailure(walletApi, 'patched', withdrawInvariant, withdrawFailure)),
    'repair-spec.json': RepairSpecResponse.parse(renderRepairSpec(withdrawFailure, withdrawInvariant, evidence, NUM_RUNS)),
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

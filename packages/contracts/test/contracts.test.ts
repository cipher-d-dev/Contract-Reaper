import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  ApprovedInvariant,
  AnalyseResponse,
  Evidence,
  formatKobo,
  Invariant,
  InvariantResult,
  ProjectResponse,
  RepairSpecResponse,
  ReplayResponse,
  RunRequest,
  RunResponse,
} from '../src/index.js';
import { buildFixtures, checkIntegrity } from '../../../scripts/fixtures.js';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'fixtures');
const readFixture = (name: string): unknown => JSON.parse(readFileSync(join(fixturesDir, name), 'utf8'));

const validInvariant = {
  id: 'inv_nonneg_withdraw',
  family: 'non_negative_balance',
  endpoint: 'POST /wallets/{id}/withdraw',
  field: 'balance',
  concurrency: 2,
  title: 'Balance never goes below zero',
  plainEnglish: 'Two withdrawals at the same time must not spend money the wallet does not have.',
  evidenceIds: ['ev_openapi_balance_min0'],
  confidence: 'high',
  origin: 'template',
  status: 'approved',
} as const;

describe('formatKobo', () => {
  it('formats kobo as naira', () => {
    expect(formatKobo(500_000)).toBe('₦5,000.00');
    expect(formatKobo(-500_000)).toBe('−₦5,000.00');
    expect(formatKobo(5)).toBe('₦0.05');
    expect(formatKobo(0)).toBe('₦0.00');
    expect(formatKobo(123_456_789)).toBe('₦1,234,567.89');
  });

  it('rejects non-integer kobo', () => {
    expect(() => formatKobo(1.5)).toThrow(TypeError);
  });
});

describe('Invariant DSL', () => {
  it('accepts a valid invariant', () => {
    expect(Invariant.parse(validInvariant)).toEqual(validInvariant);
  });

  it('rejects an unknown family', () => {
    expect(Invariant.safeParse({ ...validInvariant, family: 'run_this_code' }).success).toBe(false);
  });

  it('rejects extra keys, so no code can ride along', () => {
    expect(Invariant.safeParse({ ...validInvariant, predicate: 'balance >= 0' }).success).toBe(false);
  });

  it('rejects fields that belong to another family', () => {
    expect(Invariant.safeParse({ ...validInvariant, header: 'Idempotency-Key' }).success).toBe(false);
  });

  it('rejects a malformed endpoint and out-of-range concurrency', () => {
    expect(Invariant.safeParse({ ...validInvariant, endpoint: 'withdraw' }).success).toBe(false);
    expect(Invariant.safeParse({ ...validInvariant, concurrency: 1 }).success).toBe(false);
    expect(Invariant.safeParse({ ...validInvariant, concurrency: 1000 }).success).toBe(false);
  });

  it('requires at least one piece of evidence', () => {
    expect(Invariant.safeParse({ ...validInvariant, evidenceIds: [] }).success).toBe(false);
  });

  it('only lets approved invariants through ApprovedInvariant', () => {
    expect(ApprovedInvariant.safeParse(validInvariant).success).toBe(true);
    expect(ApprovedInvariant.safeParse({ ...validInvariant, status: 'candidate' }).success).toBe(false);
  });
});

describe('API bodies', () => {
  it('refuses to run an unapproved invariant', () => {
    const body = { invariants: [{ ...validInvariant, status: 'candidate' }], target: 'sandbox:vulnerable', mode: 'scheduler' };
    expect(RunRequest.safeParse(body).success).toBe(false);
    expect(RunRequest.safeParse({ ...body, invariants: [validInvariant] }).success).toBe(true);
  });

  it('requires a failure on a violated result, and only there', () => {
    expect(InvariantResult.safeParse({ invariantId: 'x', status: 'violated', runsTried: 3 }).success).toBe(false);
    expect(InvariantResult.safeParse({ invariantId: 'x', status: 'held', runsTried: 100 }).success).toBe(true);
  });

  it('rejects a burst with more hits than bursts', () => {
    const r = { invariantId: 'x', status: 'held', runsTried: 100, burst: { bursts: 5, hits: 6 } };
    expect(InvariantResult.safeParse(r).success).toBe(false);
  });

  it('rejects float money in balances', () => {
    const p = ProjectResponse.safeParse({
      mode: 'sandbox',
      name: 'x',
      endpoints: [],
      fixture: { wallets: [{ id: 'w1', owner: 'a', balance: 50.5 }] },
    });
    expect(p.success).toBe(false);
  });

  it('keeps repair specs inside .kiro/specs/fix-*/', () => {
    expect(RepairSpecResponse.safeParse({ path: '.kiro/specs/fix-inv_a/bugfix.md', markdown: '#' }).success).toBe(true);
    expect(RepairSpecResponse.safeParse({ path: '../../src/withdraw.ts', markdown: '#' }).success).toBe(false);
    expect(RepairSpecResponse.safeParse({ path: '.kiro/specs/fix-../bugfix.md', markdown: '#' }).success).toBe(false);
  });

  it('rejects evidence without a real location', () => {
    const e = { id: 'e', kind: 'check_then_act', source: 'code', file: 'a.ts', line: 0, snippet: 'x' };
    expect(Evidence.safeParse(e).success).toBe(false);
  });
});

describe('fixtures/', () => {
  const schemas: Record<string, { parse: (v: unknown) => unknown }> = {
    'project.json': ProjectResponse,
    'analyse.json': AnalyseResponse,
    'run-vulnerable.json': RunResponse,
    'run-patched.json': RunResponse,
    'replay-patched.json': ReplayResponse,
    'repair-spec.json': RepairSpecResponse,
    'error.json': ApiError,
  };

  it('has a schema for every JSON file', () => {
    const files = readdirSync(fixturesDir).filter((f) => f.endsWith('.json')).sort();
    expect(files).toEqual(Object.keys(schemas).sort());
  });

  for (const [name, schema] of Object.entries(schemas)) {
    it(`${name} matches its schema`, () => {
      expect(() => schema.parse(readFixture(name))).not.toThrow();
    });
  }

  it('is consistent across files', () => {
    const files = Object.fromEntries(Object.keys(schemas).map((n) => [n, readFixture(n)]));
    expect(() => checkIntegrity(files)).not.toThrow();
  });

  it('matches scripts/fixtures.ts and the engine (run `npm run fixtures` if this fails)', async () => {
    for (const [name, data] of Object.entries(await buildFixtures())) {
      expect(readFixture(name), name).toEqual(data);
    }
  });
});

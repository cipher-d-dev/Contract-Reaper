import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyseOpenApi, AnalysisError } from '../src/index.js';

const file = 'packages/wallet-api/openapi.yaml';
const source = readFileSync(new URL('../../wallet-api/openapi.yaml', import.meta.url), 'utf8');
const lines = source.split('\n');

describe('analyseOpenApi on the Wallet API', () => {
  const result = analyseOpenApi(file, source);

  it('finds every endpoint', () => {
    expect(result.endpoints.map((e) => e.endpoint).sort()).toEqual([
      'GET /wallets/{id}',
      'POST /transfers',
      'POST /wallets',
      'POST /wallets/{id}/deposit',
      'POST /wallets/{id}/withdraw',
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('proposes the five template candidates, all as candidates', () => {
    expect(result.candidates.map((c) => c.id).sort()).toEqual([
      'inv_conservation_transfer',
      'inv_idem_deposit',
      'inv_idem_withdraw',
      'inv_nonneg_transfer',
      'inv_nonneg_withdraw',
    ]);
    expect(result.candidates.every((c) => c.status === 'candidate' && c.origin === 'template')).toBe(true);
  });

  it('cites evidence that really is at the line it names', () => {
    for (const e of result.evidence) {
      const first = e.snippet.split('\n')[0]!.trim();
      expect(lines[e.line - 1]!.trim(), e.id).toBe(first);
    }
    const ids = new Set(result.evidence.map((e) => e.id));
    for (const c of result.candidates) for (const id of c.evidenceIds) expect(ids.has(id), `${c.id} cites ${id}`).toBe(true);
  });

  it('reads transfer field names from the schema', () => {
    const c = result.candidates.find((x) => x.family === 'transfer_conservation');
    expect(c).toMatchObject({ fromField: 'fromWalletId', toField: 'toWalletId', amountField: 'amount' });
  });
});

describe('analyseOpenApi errors', () => {
  it('rejects documents that are not OpenAPI 3', () => {
    expect(() => analyseOpenApi('a.yaml', 'swagger: "2.0"\npaths: {}\n')).toThrow(AnalysisError);
    expect(() => analyseOpenApi('a.yaml', 'openapi: 3.0.0\n')).toThrow(/no paths/);
    expect(() => analyseOpenApi('a.yaml', 'openapi: [\n')).toThrow(/not valid YAML/);
    expect(() => analyseOpenApi('a.yaml', '- 1\n')).toThrow(/mapping/);
  });

  it('accepts JSON and warns when nothing matches', () => {
    const r = analyseOpenApi('a.json', JSON.stringify({ openapi: '3.1.0', paths: { '/health': { get: { summary: 'ok' } } } }));
    expect(r.endpoints).toEqual([{ endpoint: 'GET /health', summary: 'ok' }]);
    expect(r.candidates).toEqual([]);
    expect(r.warnings[0]).toMatch(/no balance, idempotency or transfer patterns/);
  });

  it('warns about a $ref it cannot follow', () => {
    const doc = `openapi: 3.0.0
paths:
  /pay/{id}:
    post:
      operationId: pay
      requestBody:
        content:
          application/json:
            schema: { $ref: './other.yaml#/Amount' }
`;
    expect(analyseOpenApi('a.yaml', doc).warnings.some((w) => w.includes('cannot follow $ref'))).toBe(true);
  });
});

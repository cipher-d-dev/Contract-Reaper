import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Workspace } from '@contractreaper/core';
import { createServer } from '../src/server.js';
import { tempWorkspace } from '../../cli/test/helpers.js';

const temp = tempWorkspace();
const client = new Client({ name: 'test', version: '0' });

type Result = { isError?: boolean; content: Array<{ type: string; text: string }> };
const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as Result;
const text = (r: Result) => r.content.map((c) => c.text).join('\n');

beforeAll(async () => {
  const ws = new Workspace(temp.root);
  ws.init('wallet-api/src/reaper.config.ts');
  await ws.analyse();
  ws.approveRecommended();
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer(temp.root).connect(a), client.connect(b)]);
});
afterAll(async () => {
  await client.close();
  temp.cleanup();
});

describe('MCP server', () => {
  it('exposes the five tools and no way to approve or edit code', async () => {
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(['create_repair_spec', 'get_failure_report', 'get_project_summary', 'list_invariants', 'run_tests']);
  });

  it('summarises the project', async () => {
    const r = await call('get_project_summary');
    expect(r.isError).toBeFalsy();
    expect(text(r)).toContain('"approved": 4');
  });

  it('lists invariants with their evidence', async () => {
    const r = await call('list_invariants', { status: 'candidate' });
    expect(text(r)).toContain('inv_nonneg_transfer');
    expect(text(r)).toContain('"evidence"');
  });

  it('refuses to run an unapproved invariant, with a next step', async () => {
    const r = await call('run_tests', { invariantIds: ['inv_nonneg_transfer'] });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('"code": "not_approved"');
    expect(text(r)).toContain('reaper approve');
  });

  it('runs the repair loop: run, read the failure, write the spec, replay', async () => {
    const run = await call('run_tests', { seed: 1729 });
    expect(text(run)).toContain('3 violated, 1 held');
    expect(text(run)).toContain('fail_nonneg_withdraw_1729');

    const report = await call('get_failure_report', { failureId: 'fail_nonneg_withdraw_1729' });
    expect(text(report)).toContain('₦5,000.00 from nowhere');
    expect(text(report)).toContain('"schedule"');

    const spec = await call('create_repair_spec', { failureId: 'fail_nonneg_withdraw_1729' });
    expect(text(spec)).toContain('# Bugfix: Balance never goes below zero');
    expect(existsSync(join(temp.root, '.kiro', 'specs', 'fix-inv_nonneg_withdraw', 'bugfix.md'))).toBe(true);

    expect(text(await call('run_tests', { replayFailureId: 'fail_nonneg_withdraw_1729' }))).toContain('Still failing');
    temp.fixWithdraw();
    expect(text(await call('run_tests', { replayFailureId: 'fail_nonneg_withdraw_1729' }))).toContain('Green');
  });

  it('returns a structured error for an unknown failure', async () => {
    const r = await call('get_failure_report', { failureId: 'nope' });
    expect(r.isError).toBe(true);
    expect(JSON.parse(text(r))).toEqual({
      error: { code: 'unknown_failure', message: 'No saved failure called nope.', next: 'Run the tests first, then use a failure id from the report.' },
    });
  });
});

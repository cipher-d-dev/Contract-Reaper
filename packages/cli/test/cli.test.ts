import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/cli.js';
import { tempWorkspace } from './helpers.js';

const ws = tempWorkspace();
afterAll(() => ws.cleanup());

async function reaper(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main([...args, '--workspace', ws.root], { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('reaper CLI', () => {
  beforeAll(async () => {
    expect((await reaper('init', '--target', 'wallet-api/src/reaper.config.ts')).code).toBe(0);
  });

  it('prints help', async () => {
    const r = await main(['--help'], { out: () => {}, err: () => {} });
    expect(r).toBe(0);
  });

  it('refuses a target outside the workspace', async () => {
    const r = await reaper('init', '--target', '../../package.json');
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/outside/);
  });

  it('will not run before anything is approved', async () => {
    await reaper('analyse');
    const r = await reaper('run');
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/No invariants are approved/);
  });

  it('analyses, approves and runs, finding the planted bugs', async () => {
    const a = await reaper('analyse');
    expect(a.out).toContain('inv_nonneg_withdraw');
    expect((await reaper('approve', 'nope')).err).toMatch(/No invariant called nope/);
    const approve = await reaper('approve', '--all-recommended');
    expect(approve.out).toContain('Approved inv_nonneg_withdraw');
    expect(approve.out).not.toContain('inv_nonneg_transfer'); // medium confidence: a person must opt in

    const run = await reaper('run', '--seed', '1729');
    expect(run.code).toBe(0);
    expect(run.out).toContain('✝ violated inv_nonneg_withdraw');
    expect(run.out).toContain('failure fail_nonneg_withdraw_1729');
    expect(run.out).toMatch(/3 violated, 1 held/);
    const reportPath = run.out.match(/Report: (\S+)/)![1]!;
    expect(readFileSync(join(ws.root, reportPath), 'utf8')).toContain('# Reaper Report');

    expect((await reaper('ci', '--seed', '1729')).code).toBe(1);
    expect((await reaper('list', '--status', 'approved', '--json')).out).toContain('"status": "approved"');
    expect((await reaper('report')).out).toContain('Reaper Report');
  });

  it('writes a bugfix spec only under .kiro/specs', async () => {
    const r = await reaper('repair', 'fail_nonneg_withdraw_1729');
    expect(r.out).toContain('.kiro/specs/fix-inv_nonneg_withdraw/bugfix.md');
    expect(existsSync(join(ws.root, '.kiro', 'specs', 'fix-inv_nonneg_withdraw', 'bugfix.md'))).toBe(true);
    expect((await reaper('repair', 'fail_unknown')).err).toMatch(/No saved failure/);
  });

  it('replays red, then green once the code is fixed', async () => {
    expect((await reaper('replay', 'fail_nonneg_withdraw_1729')).code).toBe(1);
    ws.fixWithdraw();
    const green = await reaper('replay', 'fail_nonneg_withdraw_1729');
    expect(green.code).toBe(0);
    expect(green.out).toContain('Green');
    const ci = await reaper('ci', '--seed', '1729', '--only', 'inv_nonneg_withdraw');
    expect(ci.code).toBe(0);
  });

  it('keeps approvals when analysing again', async () => {
    await reaper('analyse');
    expect((await reaper('list', '--status', 'approved', '--json')).out).toContain('inv_nonneg_withdraw');
  });

  it('refuses to run an invariant that is not approved', async () => {
    const r = await reaper('run', '--only', 'inv_nonneg_transfer');
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/not approved/);
  });
});

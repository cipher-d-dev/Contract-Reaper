import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { loadCore } from './engine';
import type { ReaperMode } from '@contractreaper/contracts';

/** REAPER_MODE=sandbox (default) for the hosted demo, REAPER_MODE=local for a project on disk. */
export function reaperMode(): ReaperMode {
  const mode = process.env.REAPER_MODE ?? 'sandbox';
  if (mode !== 'sandbox' && mode !== 'local') throw new Error(`REAPER_MODE must be "sandbox" or "local", not "${mode}".`);
  return mode;
}

/** REAPER_WORKSPACE, or the nearest folder above the app that contains the bundled sample. */
/** Same as BUNDLED_TARGET in @contractreaper/core. */
const BUNDLED_TARGET = 'packages/wallet-api/src/reaper.config.ts';

export function workspaceRoot(): string {
  if (process.env.REAPER_WORKSPACE) return resolve(process.env.REAPER_WORKSPACE);
  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, BUNDLED_TARGET)) || existsSync(join(dir, '.contractreaper', 'config.json'))) return dir;
    const up = dirname(dir);
    if (up === dir) return process.cwd();
    dir = up;
  }
}

export const workspace = async () => new (await loadCore()).Workspace(workspaceRoot());

import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** The nearest directory at or above `dir` that has a package.json. */
export function findPackageRoot(dir: string): string {
  let cur = resolve(dir);
  for (;;) {
    if (existsSync(join(cur, 'package.json'))) return cur;
    const up = dirname(cur);
    if (up === cur) return resolve(dir);
    cur = up;
  }
}

/** True when `child` resolves to a path inside `parent`. */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep) && !/^[a-zA-Z]:/.test(rel);
}

/** Repo paths are shown with forward slashes on every OS. */
export const toPosix = (p: string) => p.split(sep).join('/');

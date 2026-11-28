/** Deterministic ids: ids('tx') -> "tx_0001", "tx_0002", ... per prefix. */
export function createIds(): (prefix: string) => string {
  const counters = new Map<string, number>();
  return (prefix) => {
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    return `${prefix}_${String(n).padStart(4, '0')}`;
  };
}

/** The clock every scheduled run sees, so replays are byte-identical. */
export const FIXED_CLOCK = '2026-01-01T00:00:00.000Z';

export const ACTORS = 'ABCDEFGHIJKLMNOP';
export const actorAt = (i: number): string => {
  const a = ACTORS[i];
  if (!a) throw new Error(`at most ${ACTORS.length} actors`);
  return a;
};

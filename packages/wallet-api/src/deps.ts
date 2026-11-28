import type { BalanceRecorder, TargetDeps } from '@contractreaper/contracts';

/** Deterministic ids: ids('tx') -> "tx_0001", "tx_0002", ... per prefix. */
export function createIds(): (prefix: string) => string {
  const counters = new Map<string, number>();
  return (prefix) => {
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    return `${prefix}_${String(n).padStart(4, '0')}`;
  };
}

export const noopRecorder: BalanceRecorder = { balance() {} };

export interface RealDepsOptions {
  /** How long fraudCheck and auditLog take. A few ms is enough to open the race window. */
  delayMs?: number;
  /** Makes every auditLog call throw, like an audit service outage. */
  failAuditLog?: boolean;
  recorder?: BalanceRecorder;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Real async dependencies, as the server and the HTTP burst use them. */
export function createRealDeps({ delayMs = 5, failAuditLog = false, recorder = noopRecorder }: RealDepsOptions = {}): TargetDeps {
  return {
    async fraudCheck() {
      await wait(delayMs);
    },
    async auditLog() {
      await wait(delayMs);
      if (failAuditLog) throw new Error('audit log unavailable');
    },
    clock: () => new Date().toISOString(),
    ids: createIds(),
    recorder,
  };
}

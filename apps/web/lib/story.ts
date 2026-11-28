import { formatKobo, type Failure, type FixtureWallet, type TimelineEntry } from '@contractreaper/contracts';

/** Balances per wallet after the first `upTo` timeline entries. */
export function balancesAt(wallets: FixtureWallet[], timeline: TimelineEntry[], upTo: number): Record<string, number> {
  const out = Object.fromEntries(wallets.map((w) => [w.id, w.balance]));
  for (const e of timeline.slice(0, upTo)) out[e.walletId] = e.balance;
  return out;
}

export type SlipState = 'waiting' | 'checked' | 'done';

/** Where each actor's request is after `upTo` entries: not started, past the check, or written. */
export function slipsAt(failure: Failure, upTo: number): Record<string, SlipState> {
  const out: Record<string, SlipState> = Object.fromEntries(failure.steps.map((s) => [s.actor, 'waiting' as SlipState]));
  for (const e of failure.timeline.slice(0, upTo)) {
    const actor = e.label.split(' ')[0]!;
    if (!(actor in out)) continue;
    out[actor] = e.label.includes(' writes ') ? 'done' : out[actor] === 'done' ? 'done' : 'checked';
  }
  return out;
}

export function amountOf(step: Failure['steps'][number]): number | undefined {
  const body = step.request.body as { amount?: unknown } | undefined;
  return typeof body?.amount === 'number' ? body.amount : undefined;
}

/** The verb a request path implies: /wallets/w1/withdraw -> "withdraw". */
export function verbOf(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? 'request';
}

/**
 * One sentence per timeline entry, written from the engine's own data,
 * for the prologue. Beat 0 is the starting state.
 */
export function beats(failure: Failure, wallets: FixtureWallet[]): string[] {
  const out: string[] = [];
  const first = failure.timeline[0];
  const start = wallets.find((w) => w.id === first?.walletId);
  out.push(start ? `This wallet holds ${formatKobo(start.balance)}.` : 'A wallet, before anyone touches it.');

  const read = new Set<string>();
  const wrote = new Set<string>();
  const waitingOn = failure.schedule[0]?.split('(')[0] ?? 'a slow step';

  failure.timeline.forEach((e) => {
    const actor = e.label.split(' ')[0]!;
    const step = failure.steps.find((s) => s.actor === actor);
    const amount = step ? amountOf(step) : undefined;
    const verb = step ? verbOf(step.request.path) : 'request';
    const amountText = amount !== undefined ? ` ${formatKobo(amount)}` : '';
    if (e.label.includes(' reads ')) {
      const others = [...read].filter((a) => !wrote.has(a));
      read.add(actor);
      out.push(
        others.length === 0
          ? `Request ${actor} asks to ${verb}${amountText}. The API checks the balance: ${formatKobo(e.balance)}. Enough. Then it waits on ${waitingOn}.`
          : `Request ${actor} asks to ${verb}${amountText} too, while ${others.join(' and ')} is still waiting on ${waitingOn}. Same check, same answer: ${formatKobo(e.balance)}.`,
      );
    } else {
      wrote.add(actor);
      out.push(
        e.balance < 0
          ? `${actor} goes through as well. The wallet is at ${formatKobo(e.balance)}.`
          : `${actor} goes through. ${formatKobo(e.balance)} left.`,
      );
    }
  });
  return out;
}

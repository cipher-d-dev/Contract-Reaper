/**
 * Everything the screens say about a failure, computed from the engine's own
 * data (`failure.steps`, `.timeline`, `.schedule`) and the fixture wallets.
 * No screen hardcodes a number; it comes through here.
 */
import { formatKobo, type Failure, type FixtureWallet, type Invariant, type InvariantFamily, type InvariantResult, type Target, type TimelineEntry } from '@contractreaper/contracts';

/**
 * Cases per rule before a run reports how many it used. It matches the
 * engine default and the sandbox limit (100); after a run, use `run.numRuns`.
 */
export const DEFAULT_CASES = 100;

type Step = Failure['steps'][number];

export function amountOf(step: Step): number | undefined {
  const body = step.request.body as { amount?: unknown } | undefined;
  return typeof body?.amount === 'number' ? body.amount : undefined;
}

/** The verb a request path implies: /wallets/w1/withdraw -> "withdraw". */
export function verbOf(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? 'request';
}

/** Naira without the kobo when it's a whole amount. For chart labels and headlines only. */
export function shortKobo(kobo: number): string {
  const s = formatKobo(kobo);
  return s.endsWith('.00') ? s.slice(0, -3) : s;
}

/** "+₦5,000.00" for a gain, "−₦5,000.00" for a loss. */
export function signedKobo(kobo: number): string {
  return kobo > 0 ? `+${formatKobo(kobo)}` : formatKobo(kobo);
}

const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
export const numberWord = (n: number) => WORDS[n] ?? String(n);

export function targetLabel(t: Target): string {
  return t === 'sandbox:patched' ? 'fixed' : t === 'local' ? 'local' : 'buggy';
}

/** The family of the rule a failure broke. Uses the invariant when known, else its id. */
export function familyOf(failure: Pick<Failure, 'invariantId'>, term?: Invariant): InvariantFamily {
  if (term) return term.family;
  if (failure.invariantId.includes('idem')) return 'idempotency';
  if (failure.invariantId.includes('conservation')) return 'transfer_conservation';
  return 'non_negative_balance';
}

/** Short names for the run log. */
export function shortName(term: Invariant | undefined, invariantId: string): string {
  const family = term?.family ?? familyOf({ invariantId });
  if (family === 'non_negative_balance') return term?.endpoint.includes('transfer') ? 'overdraw' : 'below zero';
  if (family === 'transfer_conservation') return 'conservation';
  const verb = term ? verbOf(term.endpoint.split(' ')[1] ?? '') : 'request';
  return `${verb} retry`;
}

/** The wallet the failure is about: the first one its timeline touches. */
export function focusWallet(failure: Failure, wallets: FixtureWallet[]): FixtureWallet | undefined {
  const id = failure.timeline[0]?.walletId;
  return wallets.find((w) => w.id === id) ?? wallets[0];
}

export function ownerName(w: FixtureWallet): string {
  return w.owner.replace(/\s*\(.*\)$/, '');
}

/** Balance of every wallet after the whole timeline. */
function finalBalances(failure: Failure, wallets: FixtureWallet[]): Record<string, number> {
  const out = Object.fromEntries(wallets.map((w) => [w.id, w.balance]));
  for (const e of failure.timeline) out[e.walletId] = e.balance;
  return out;
}

export interface Impact {
  /** Signed kobo: negative is money lost or overdrawn, positive is money created. */
  value: number;
  /** For tables: "−₦5,000.00", "−₦5,000.00 lost", "+₦5,000.00 extra". */
  label: string;
}

/**
 * How much money the failure got wrong.
 * - non-negative balance: the lowest balance, when it went below zero
 * - idempotency: the final balance minus what one request would have left
 * - conservation: the end total minus the start total across wallets
 */
export function moneyImpact(failure: Failure, wallets: FixtureWallet[], term?: Invariant): Impact {
  const family = familyOf(failure, term);
  if (family === 'non_negative_balance') {
    const low = Math.min(0, ...failure.timeline.map((e) => e.balance));
    return { value: low, label: formatKobo(low) };
  }
  if (family === 'idempotency') {
    const w = focusWallet(failure, wallets);
    const step = failure.steps[0];
    const amount = step ? (amountOf(step) ?? 0) : 0;
    const sign = step && verbOf(step.request.path) === 'withdraw' ? -1 : 1;
    const opening = w?.balance ?? 0;
    const final = w ? (finalBalances(failure, wallets)[w.id] ?? opening) : opening;
    const value = final - (opening + sign * amount);
    return { value, label: value === 0 ? formatKobo(0) : `${signedKobo(value)} ${value > 0 ? 'extra' : 'missing'}` };
  }
  const start = wallets.reduce((a, w) => a + w.balance, 0);
  const end = Object.values(finalBalances(failure, wallets)).reduce((a, b) => a + b, 0);
  const value = end - start;
  return { value, label: value === 0 ? formatKobo(0) : `${signedKobo(value)} ${value < 0 ? 'lost' : 'created'}` };
}

const FAMILY_RANK: Record<InvariantFamily, number> = { non_negative_balance: 0, transfer_conservation: 1, idempotency: 2 };

/** Worst first: broken balance, then conservation, then idempotency, then errors, then held. */
export function bySeverity(terms: Invariant[]) {
  const rank = (r: InvariantResult) => {
    if (r.status === 'violated') {
      const term = terms.find((t) => t.id === r.invariantId);
      return FAMILY_RANK[familyOf({ invariantId: r.invariantId }, term)];
    }
    return r.status === 'error' ? 3 : 4;
  };
  return (a: InvariantResult, b: InvariantResult) => rank(a) - rank(b);
}

interface Sched {
  name: string;
  actor: string;
  throws: boolean;
}

/** "fraudCheck(B)" -> { name: "fraudCheck", actor: "B", throws: false }. */
export function parseSchedule(entry: string): Sched | undefined {
  const m = /^(\w+)\(([A-P])\)( throws)?/.exec(entry);
  return m ? { name: m[1]!, actor: m[2]!, throws: Boolean(m[3]) } : undefined;
}

const PAY_VERB: Record<string, string> = { withdraw: 'Pays', deposit: 'Credits', transfers: 'Debits' };

export interface RaceCell {
  text: string;
  /** Mono detail after the text: "200 · tx_0001". */
  detail?: string;
  tone: 'open' | 'act' | 'wait' | 'none';
}

export interface RaceColumn {
  /** 0 is the opening state; 1..n are timeline entries. */
  index: number;
  cells: Record<string, RaceCell>;
  /** Balance of the focus wallet after this step. */
  balance: number;
  /** The step left the focus wallet below zero, or it's the final step of a broken case. */
  bad: boolean;
}

/**
 * The race, one column per timeline entry, one cell per request. Built only
 * from the failure: who read or wrote, the async step each waited on, and the
 * response each got.
 */
export function raceColumns(failure: Failure, wallets: FixtureWallet[]): RaceColumn[] {
  const focus = focusWallet(failure, wallets);
  const actors = failure.steps.map((s) => s.actor);
  const schedule = failure.schedule.map(parseSchedule).filter((s): s is Sched => Boolean(s));
  const stepOf = (actor: string) => failure.steps.find((s) => s.actor === actor);
  const waitOn = (actor: string) => schedule.find((s) => s.actor === actor);

  let balance = focus?.balance ?? failure.timeline[0]?.balance ?? 0;
  const state: Record<string, 'new' | 'read' | 'waiting' | 'done'> = Object.fromEntries(actors.map((a) => [a, 'new']));
  const columns: RaceColumn[] = [
    { index: 0, balance, bad: balance < 0, cells: Object.fromEntries(actors.map((a) => [a, { text: 'Open', tone: 'open' } as RaceCell])) },
  ];

  failure.timeline.forEach((e, i) => {
    const who = e.label.split(' ')[0]!;
    const reads = e.label.includes(' reads ');
    if (!focus || e.walletId === focus.id) balance = e.balance;
    const cells: Record<string, RaceCell> = {};
    for (const actor of actors) {
      const step = stepOf(actor);
      const verb = step ? verbOf(step.request.path) : 'request';
      const amount = step ? amountOf(step) : undefined;
      const sched = waitOn(actor);
      if (actor === who && reads) {
        const check = verb === 'withdraw' || verb === 'transfers' ? ' Check passes.' : '';
        cells[actor] = { text: `Reads ${formatKobo(e.balance)}.${check}`, tone: 'act' };
        state[actor] = 'read';
      } else if (actor === who) {
        const pay = `${PAY_VERB[verb] ?? 'Writes'}${amount !== undefined ? ` ${formatKobo(amount)}` : ''}.`;
        const text = !sched ? pay : sched.throws ? `${pay} ${sched.name} throws.` : `${sched.name} done. ${pay}`;
        const body = step?.response.body as { transactionId?: unknown } | undefined;
        const tx = typeof body?.transactionId === 'string' ? ` · ${body.transactionId}` : '';
        cells[actor] = { text, detail: step ? `${step.response.status}${tx}` : undefined, tone: 'act' };
        state[actor] = 'done';
      } else if (state[actor] === 'read') {
        cells[actor] = { text: sched ? `Waits on ${sched.name}…` : 'Waits…', tone: 'wait' };
        state[actor] = 'waiting';
      } else if (state[actor] === 'waiting') {
        cells[actor] = { text: 'Still waiting…', tone: 'wait' };
      } else {
        cells[actor] = { text: '', tone: 'none' };
      }
    }
    const last = i === failure.timeline.length - 1;
    columns.push({ index: i + 1, cells, balance, bad: balance < 0 || last });
  });
  return columns;
}

/** One sentence on the order the async steps finished in. */
export function orderSentence(failure: Failure): string {
  const [a, b] = failure.schedule;
  if (a && parseSchedule(a)?.throws) return `${a} after the money moved, and nothing undid it. That is the bug.`;
  if (a && b) return `${a} finished before ${b}. That order is the bug.`;
  return a ? `${a} was the only slow step.` : 'No slow step was involved.';
}

/** "Two withdrawals." / "One balance check." / "₦5,000 from nowhere." */
export function headline(failure: Failure, wallets: FixtureWallet[], term?: Invariant): [string, string, string] {
  const n = failure.steps.length;
  const verb = failure.steps[0] ? verbOf(failure.steps[0].request.path) : 'request';
  const noun = verb === 'withdraw' ? 'withdrawal' : verb === 'transfers' ? 'transfer' : verb;
  const reads = new Set(failure.timeline.filter((e) => e.label.includes(' reads ')).map((e) => e.balance));
  const impact = moneyImpact(failure, wallets, term);
  return [
    `${numberWord(n)} ${noun}${n === 1 ? '' : 's'}.`,
    `${numberWord(reads.size)} balance check${reads.size === 1 ? '' : 's'}.`,
    `${shortKobo(Math.abs(impact.value))} from nowhere.`,
  ];
}

export interface ReproLine {
  actor: string;
  call: string;
  status: number;
  /** The focus wallet's balance after this request wrote, if it wrote. */
  balance?: number;
}

/** Requests in the order they wrote, with the balance each left behind. */
export function reproLines(failure: Failure): ReproLine[] {
  const call = (s: Step) => {
    const amount = amountOf(s);
    return `${verbOf(s.request.path)}${amount !== undefined ? ` ${shortKobo(amount)}` : ''}`;
  };
  const out: ReproLine[] = [];
  for (const e of failure.timeline) {
    if (e.label.includes(' reads ')) continue;
    const step = failure.steps.find((s) => s.actor === e.label.split(' ')[0]);
    if (step) out.push({ actor: step.actor, call: call(step), status: step.response.status, balance: e.balance });
  }
  for (const s of failure.steps) if (!out.some((l) => l.actor === s.actor)) out.push({ actor: s.actor, call: call(s), status: s.response.status });
  return out;
}

/** Opening, moved and closing balance of the focus wallet. */
export function ledgerTotals(failure: Failure, wallets: FixtureWallet[]) {
  const w = focusWallet(failure, wallets);
  const opening = w?.balance ?? failure.timeline[0]?.balance ?? 0;
  const closing = w ? (finalBalances(failure, wallets)[w.id] ?? opening) : opening;
  const writers = new Set(failure.timeline.filter((e) => !e.label.includes(' reads ')).map((e) => e.label.split(' ')[0]));
  const moved = failure.steps.filter((s) => writers.has(s.actor)).reduce((a, s) => a + (amountOf(s) ?? 0), 0);
  const verb = failure.steps[0] ? verbOf(failure.steps[0].request.path) : 'request';
  const movedLabel = verb === 'withdraw' ? 'Paid out' : verb === 'deposit' ? 'Paid in' : 'Sent';
  return { wallet: w, opening, closing, moved, movedLabel };
}

const STATUS_TEXT: Record<number, string> = { 200: 'OK', 201: 'Created', 409: 'Conflict', 500: 'Server Error' };

/** "both 200 OK", "all 201 Created", "200 and 409". */
export function statusSummary(failure: Failure): string {
  const codes = failure.steps.map((s) => s.response.status);
  const same = codes.every((c) => c === codes[0]);
  if (same && codes[0] !== undefined) {
    const word = codes.length === 1 ? '' : codes.length === 2 ? 'both ' : 'all ';
    return `${word}${codes[0]}${STATUS_TEXT[codes[0]] ? ` ${STATUS_TEXT[codes[0]]}` : ''}`;
  }
  return codes.join(', ');
}

export function download(name: string, text: string, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// --- Used by the old story page until it is removed. ---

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

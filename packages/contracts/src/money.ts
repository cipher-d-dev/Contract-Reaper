import { z } from 'zod';

/** Money is always integer kobo (1 naira = 100 kobo). Never a float. */
export const Kobo = z.number().int().safe();
export type Kobo = z.infer<typeof Kobo>;

const groupFormat = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 });

/** Formats kobo as naira for display, e.g. 500000 -> "₦5,000.00", -500000 -> "−₦5,000.00". */
export function formatKobo(kobo: Kobo): string {
  if (!Number.isSafeInteger(kobo)) {
    throw new TypeError(`formatKobo expects integer kobo, got ${kobo}`);
  }
  const sign = kobo < 0 ? '\u2212' : '';
  const abs = Math.abs(kobo);
  const naira = groupFormat.format(Math.trunc(abs / 100));
  const kob = String(abs % 100).padStart(2, '0');
  return `${sign}\u20A6${naira}.${kob}`;
}

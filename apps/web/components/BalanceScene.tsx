'use client';
import { formatKobo, type FixtureWallet } from '@contractreaper/contracts';
import type { SlipState } from '@/lib/story';

export interface Slip {
  actor: string;
  /** e.g. "withdraw ₦5,000.00" */
  text: string;
  state: SlipState;
  /** HTTP status once the request has finished. */
  status?: number | undefined;
}

interface Props {
  wallets: FixtureWallet[];
  balances: Record<string, number>;
  /** Scale: the largest absolute balance the scene will ever show. */
  scaleMax: number;
  slips: Slip[];
  /** Which wallet the slips are aimed at. */
  focus?: string | undefined;
  title: string;
  /** A tombstone standing on the ground beside the wallet. */
  grave?: { title: string; epitaph: string; risen: boolean } | undefined;
}

const W = 1000;
const H = 560;
const GROUND = 330;
const UP = 210; // px for scaleMax above ground
const DOWN = 190; // px for scaleMax below ground
const COL_W = 76;
const SW = 210; // slip width
const SH = 66; // slip height
const BLEED = 4000; // ground and soil run past the edges of the viewBox

/**
 * Zero naira is the ground. A balance stands on it; an overdraft digs into
 * the soil. Withdrawal slips travel toward the wallet as the requests
 * check the balance, then drop in when they're paid.
 */
export function BalanceScene({ wallets, balances, scaleMax, slips, focus, title, grave }: Props) {
  const n = wallets.length;
  const xOf = (i: number) => W / 2 + (i - (n - 1) / 2) * 200;
  const focusIndex = Math.max(0, wallets.findIndex((w) => w.id === focus));
  const fx = xOf(focusIndex);

  return (
    <svg className="scene" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
      <defs>
        <pattern id="soil-grain" width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="4" r="1.1" className="scene__grain" />
          <circle cx="10" cy="11" r="0.8" className="scene__grain" />
        </pattern>
        <pattern id="debt" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="10" height="10" className="scene__debt-fill" />
          <line x1="0" y1="0" x2="0" y2="10" className="scene__debt-line" />
        </pattern>
      </defs>

      <rect x={-BLEED} y={GROUND} width={W + 2 * BLEED} height={BLEED} className="scene__soil" />
      <rect x={-BLEED} y={GROUND} width={W + 2 * BLEED} height={BLEED} fill="url(#soil-grain)" />
      <line x1={-BLEED} y1={GROUND} x2={W + BLEED} y2={GROUND} className="scene__ground" />
      <text x="24" y={GROUND - 10} className="scene__axis">₦0.00</text>

      {wallets.map((w, i) => {
        const b = balances[w.id] ?? w.balance;
        const above = b > 0 ? (b / scaleMax) * UP : 0;
        const below = b < 0 ? (-b / scaleMax) * DOWN : 0;
        const x = xOf(i) - COL_W / 2;
        const debt = b < 0;
        return (
          <g key={w.id}>
            <rect className="scene__col" x={x} width={COL_W} y={GROUND - above} height={above} />
            <rect className="scene__dig" x={x} width={COL_W} y={GROUND} height={below} fill="url(#debt)" />
            <text
              x={debt ? xOf(i) + COL_W / 2 + 14 : xOf(i)}
              y={debt ? GROUND + Math.max(40, below * 0.6) : GROUND - above - 16}
              textAnchor={debt ? 'start' : 'middle'}
              className={debt ? 'scene__amount scene__amount--debt' : 'scene__amount'}
            >
              {formatKobo(b)}
            </text>
            <text x={debt ? xOf(i) - COL_W / 2 - 12 : xOf(i)} y={GROUND + 24} textAnchor={debt ? 'end' : 'middle'} className="scene__wallet">
              Wallet {w.id}
            </text>
          </g>
        );
      })}

      {slips.map((s, i) => {
        const side = i % 2 === 0 ? -1 : 1;
        const row = Math.floor(i / 2);
        const done = slips.slice(0, i).filter((x) => x.state === 'done').length;
        let x: number;
        let y: number;
        if (s.state === 'done') {
          // Paid slips lie in a pile on the ground to the left of the wallet.
          x = fx - COL_W / 2 - 40 - SW;
          y = GROUND - SH - 4 - done * (SH + 8);
        } else {
          x = (s.state === 'waiting' ? fx + side * 330 : fx + side * 170) - SW / 2;
          y = 12 + row * (SH + 18);
        }
        return (
          <g key={s.actor} className={`slip slip--${s.state}`} style={{ transform: `translate(${x}px, ${y}px)` }}>
            <path d={`M0 0 H${SW - 16} L${SW} 16 V${SH} H0 Z`} className="slip__paper" />
            <path d={`M${SW - 16} 0 V16 H${SW}`} className="slip__fold" />
            <text x="14" y="26" className="slip__actor">Request {s.actor}</text>
            <text x="14" y="51" className="slip__text">{s.text}</text>
            {s.state !== 'waiting' && (
              <text x={SW - 22} y="26" textAnchor="end" className="slip__mark">
                {s.state === 'checked' ? 'checked' : s.status ? `paid, ${s.status}` : 'paid'}
              </text>
            )}
          </g>
        );
      })}

      {grave && (
        <foreignObject x={fx + COL_W / 2 + 70} y={GROUND - 262} width="236" height="262" className={grave.risen ? 'grave grave--risen' : 'grave'} aria-hidden={!grave.risen}>
          <div className="stone stone--scene">
            <span className="stone__title">{grave.title}</span>
            <span className="stone__epitaph">{grave.epitaph}</span>
          </div>
        </foreignObject>
      )}
    </svg>
  );
}

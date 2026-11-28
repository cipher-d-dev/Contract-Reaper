'use client';
import { formatKobo, type Failure, type FixtureWallet } from '@contractreaper/contracts';
import { useScrollProgress, useReducedMotion } from '@/lib/hooks';
import { amountOf, balancesAt, beats, slipsAt, verbOf } from '@/lib/story';
import { BalanceScene, type Slip } from './BalanceScene';

interface Props {
  failure: Failure;
  wallets: FixtureWallet[];
}

/**
 * The opening: a real failure the engine found in the bundled Wallet API,
 * replayed one timeline entry at a time as the reader scrolls.
 */
export function Prologue({ failure, wallets }: Props) {
  const [ref, progress] = useScrollProgress<HTMLElement>();
  const reduced = useReducedMotion();
  const lines = beats(failure, wallets);
  const total = failure.timeline.length;
  // Beats: title, start, one per timeline entry, then the grave.
  const steps = total + 3;
  const at = reduced ? steps - 1 : Math.min(steps - 1, Math.floor(progress * steps));
  const upTo = Math.max(0, Math.min(total, at - 1));
  const balances = balancesAt(wallets, failure.timeline, upTo);
  const slipStates = slipsAt(failure, upTo);
  const finished = at >= steps - 1;
  const focus = failure.timeline[0]?.walletId;
  const scaleMax = Math.max(...wallets.map((w) => Math.abs(w.balance)), ...failure.timeline.map((e) => Math.abs(e.balance)));

  const slips: Slip[] = failure.steps.map((s) => {
    const amount = amountOf(s);
    return {
      actor: s.actor,
      text: `${verbOf(s.request.path)} ${amount !== undefined ? formatKobo(amount) : ''}`.trim(),
      state: slipStates[s.actor] ?? 'waiting',
      status: slipStates[s.actor] === 'done' ? s.response.status : undefined,
    };
  });

  const caption = at === 0 ? null : at - 1 < lines.length ? lines[at - 1] : null;

  return (
    <section ref={ref} className={reduced ? 'prologue prologue--still' : 'prologue'} aria-labelledby="prologue-title">
      <div className="prologue__stage">
        <header className="masthead">
          <span className="masthead__name">ContractReaper</span>
          <a className="masthead__skip" href="#contract">Skip to the tool</a>
        </header>

        <div className="prologue__words">
          <h1 id="prologue-title" className={at === 0 ? 'prologue__title' : 'prologue__title prologue__title--small'}>
            Your API can pay out money it doesn’t have.
          </h1>
          {at === 0 && <p className="prologue__lede">Scroll to watch two requests do it to the bundled Wallet API.</p>}
          {caption && (
            <p key={at} className="prologue__beat" aria-live="polite">
              {caption}
            </p>
          )}
          {finished && (
            <div className="prologue__end">
              <p className="prologue__beat">
                Each request passed the balance check, because each one checked before the other had paid. Tests that send one request at a time never see this. ContractReaper sends them together, in every order, and keeps the order that breaks.
              </p>
              <a className="button button--lantern" href="#contract">
                Run it on the Wallet API
              </a>
            </div>
          )}
        </div>

        <div className="prologue__scene">
          <BalanceScene
            wallets={wallets.filter((w) => w.id === focus)}
            balances={balances}
            scaleMax={scaleMax}
            slips={slips}
            focus={focus}
            title="A wallet balance standing on the ground line, with two withdrawal slips"
            grave={{ title: 'Balance never goes below zero', epitaph: failure.epitaph, risen: finished }}
          />
        </div>
      </div>

      {reduced && (
        <ol className="prologue__transcript">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ol>
      )}
    </section>
  );
}

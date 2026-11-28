'use client';
import type { Evidence, Invariant } from '@contractreaper/contracts';
import type { Decision } from './App';

interface Props {
  terms: Invariant[];
  evidence: Evidence[];
  ready: boolean;
  local: boolean;
  onDecide: (id: string, d: Decision) => void;
}

function Knob({ term, onDecide }: { term: Invariant; onDecide: Props['onDecide'] }) {
  if (term.family === 'transfer_conservation') return null;
  const isRace = term.family === 'non_negative_balance';
  const value = isRace ? term.concurrency : term.repeats;
  const set = (v: number) => onDecide(term.id, { status: term.status, ...(isRace ? { concurrency: v } : { repeats: v }) });
  const label = isRace ? 'requests at once' : 'copies of the request';
  return (
    <div className="knob" role="group" aria-label={`How many ${label}`}>
      <button className="knob__step" onClick={() => set(Math.max(2, value - 1))} disabled={value <= 2} aria-label="Fewer">
        −
      </button>
      <span className="knob__value">
        {value} {label}
      </span>
      <button className="knob__step" onClick={() => set(Math.min(8, value + 1))} disabled={value >= 8} aria-label="More">
        +
      </button>
    </div>
  );
}

/** The terms of the contract. Nothing runs until a person stamps it. */
export function Terms({ terms, evidence, ready, local, onDecide }: Props) {
  const strong = terms.filter((t) => t.status === 'candidate' && t.confidence === 'high');
  const approvedCount = terms.filter((t) => t.status === 'approved').length;

  return (
    <section id="terms" className="chapter" aria-labelledby="terms-title">
      <div className="chapter__text">
        <h2 id="terms-title">Then decide which promises it must keep.</h2>
        <p>
          A promise found in a file is only a suggestion. You approve the ones that are true for your business, and only approved terms are tested. Reject one and it is never run.
        </p>
        {!local && ready && <p className="chapter__aside">Your decisions stay in this browser.</p>}
      </div>

      <div className="chapter__body">
        {!ready && <p className="pending">The terms appear once the OpenAPI file has been read.</p>}
        {ready && (
          <article className="sheet" aria-label="Terms to approve">
            <header className="sheet__head">
              <p className="sheet__title">Terms for the Wallet API</p>
              <p className="sheet__status">
                {approvedCount} of {terms.length} approved
              </p>
              {strong.length > 0 && (
                <button className="button button--ink" onClick={() => strong.forEach((t) => onDecide(t.id, { status: 'approved' }))}>
                  Approve the {strong.length} with strong evidence
                </button>
              )}
            </header>
            <ol className="clauses">
              {terms.map((t) => {
                const cited = evidence.filter((e) => t.evidenceIds.includes(e.id));
                return (
                  <li key={t.id} className={`clause clause--${t.status}`}>
                    <div className="clause__text">
                      <h3 className="clause__title">{t.title}</h3>
                      <p className="clause__rule">{t.plainEnglish}</p>
                      <p className="clause__meta">
                        <code>{t.endpoint}</code>, {t.confidence === 'high' ? 'strong evidence' : 'some evidence'} from{' '}
                        {cited.map((e, i) => (
                          <span key={e.id}>
                            {i > 0 && ', '}
                            <a href={`#${e.id}`}>line {e.line}</a>
                          </span>
                        ))}
                      </p>
                      <Knob term={t} onDecide={onDecide} />
                    </div>
                    <div className="clause__actions">
                      {t.status === 'approved' ? (
                        <>
                          <span className="stamp" aria-hidden="true">
                            Approved
                          </span>
                          <button className="link" onClick={() => onDecide(t.id, { status: 'candidate' })} aria-label={`Undo approval of ${t.title}`}>
                            Undo
                          </button>
                        </>
                      ) : t.status === 'rejected' ? (
                        <>
                          <span className="clause__rejected">Rejected, won’t run</span>
                          <button className="link" onClick={() => onDecide(t.id, { status: 'candidate' })} aria-label={`Undo rejection of ${t.title}`}>
                            Undo
                          </button>
                        </>
                      ) : (
                        <>
                          <button className="button button--stamp" onClick={() => onDecide(t.id, { status: 'approved' })} aria-label={`Approve ${t.title}`}>
                            Approve
                          </button>
                          <button className="link" onClick={() => onDecide(t.id, { status: 'rejected' })} aria-label={`Reject ${t.title}`}>
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </article>
        )}
      </div>
    </section>
  );
}

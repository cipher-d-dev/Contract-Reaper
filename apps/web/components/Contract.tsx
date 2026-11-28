'use client';
import { useEffect } from 'react';
import type { AnalyseResponse, Evidence, ProjectResponse } from '@contractreaper/contracts';
import { useSeen } from '@/lib/hooks';
import type { Loadable } from './App';

interface Props {
  project: Loadable<ProjectResponse>;
  analysis: Loadable<AnalyseResponse>;
  onAnalyse: () => void;
}

const KIND_NOTE: Record<Evidence['kind'], string> = {
  non_negative_field: 'The spec says a balance can’t go below zero.',
  idempotency_header: 'The spec accepts an Idempotency-Key, so a retry must not repeat the effect.',
  transfer_shape: 'Money moves from one wallet to another here, so the total must not change.',
  check_then_act: 'The code checks, waits, then writes. Another request can slip in between.',
  multi_write_no_tx: 'Two writes with no transaction around them.',
};

function Excerpt({ e, cites }: { e: Evidence; cites: string[] }) {
  const lines = e.snippet.split('\n');
  return (
    <figure className="excerpt" id={e.id}>
      <figcaption className="excerpt__where">
        {e.file}, line {e.line}
        {e.endpoint ? <span className="excerpt__endpoint">{e.endpoint}</span> : null}
      </figcaption>
      <pre className="excerpt__code">
        {lines.map((l, i) => (
          <span key={i} className="excerpt__line">
            <span className="excerpt__no" aria-hidden="true">
              {e.line + i}
            </span>
            {l}
            {'\n'}
          </span>
        ))}
      </pre>
      <p className="excerpt__note">
        {KIND_NOTE[e.kind]}
        {cites.length > 0 && <> Supports {cites.length === 1 ? 'term' : 'terms'} {cites.join(', ')}.</>}
      </p>
    </figure>
  );
}

/** Reading the API's promises. Analysis starts when the section scrolls into view. */
export function Contract({ project, analysis, onAnalyse }: Props) {
  const [ref, seen] = useSeen<HTMLElement>();
  useEffect(() => {
    if (seen && analysis.state === 'idle') onAnalyse();
  }, [seen, analysis.state, onAnalyse]);

  const name = `the ${project.state === 'ready' ? project.data.name.replace(/\s*\(.*\)$/, '') : 'Wallet API'}`;
  const evidence = analysis.state === 'ready' ? analysis.data.evidence : [];
  const candidates = analysis.state === 'ready' ? analysis.data.candidates : [];
  const termNumber = (id: string) => String(candidates.findIndex((c) => c.id === id) + 1);

  return (
    <section ref={ref} id="contract" className="chapter" aria-labelledby="contract-title">
      <div className="chapter__text">
        <h2 id="contract-title">First, read what the API promises.</h2>
        <p>
          ContractReaper reads {name}’s OpenAPI file and looks for promises about money: a balance with a minimum of zero, a header that makes retries safe, a body that moves money between two wallets. Every promise it finds points at the line it came from.
        </p>
        {project.state === 'ready' && (
          <p className="chapter__aside">
            {project.data.endpoints.length} endpoints. Seeded with {project.data.fixture.wallets.length} synthetic wallets, no real money.
          </p>
        )}
      </div>

      <div className="chapter__body">
        {analysis.state === 'loading' && <p className="pending">Reading the OpenAPI file…</p>}
        {analysis.state === 'error' && (
          <div className="problem" role="alert">
            <p>{analysis.error.message}</p>
            {analysis.error.next && <p>{analysis.error.next}</p>}
            <button className="button" onClick={onAnalyse}>
              Read it again
            </button>
          </div>
        )}
        {analysis.state === 'ready' && (
          <>
            <p className="chapter__count">
              Found {evidence.length} promises, which suggest {candidates.length} terms.
            </p>
            <div className="excerpts">
              {evidence.map((e) => (
                <Excerpt key={e.id} e={e} cites={candidates.filter((c) => c.evidenceIds.includes(e.id)).map((c) => termNumber(c.id))} />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

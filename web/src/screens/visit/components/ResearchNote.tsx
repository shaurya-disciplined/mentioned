import { useState } from "react";
import { RESEARCH_FRAMING, type ApiError, type TaskResponseOf } from "@mentioned/core/contract";
import type { VisitResearchResult } from "@mentioned/core/store";
import { Button } from "../../../ui/button";
import { Notice } from "../../../ui/notice";
import { RESEARCH_INTRO } from "../logic";

/** Keeps the switch on while the setting write is still reaching the store. */
export function useResearchMode(stored: boolean, persist: (enabled: boolean) => Promise<void>) {
  const [pending, setPending] = useState<boolean | null>(null);
  if (pending !== null && stored === pending) setPending(null);
  const enabled = pending ?? stored;
  const change = async (next: boolean) => {
    setPending(next);
    try {
      await persist(next);
    } catch {
      setPending(null);
    }
  };
  return { enabled, change };
}

export function ResearchModeSwitch({
  enabled,
  onChange,
}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <details className="visit-disclosure">
    <summary>Research mode{enabled ? ": on" : ""}</summary>
    <label className="visit-check visit-research">
      <input
        type="checkbox"
        data-testid="research-mode-switch"
        checked={enabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="visit-check-text">
        <span className="visit-check-hint">Look up what was said in PubMed and Europe PMC, with sources.</span>
      </span>
    </label>
    </details>
  );
}

export function ResearchResultView({ result }: { result: TaskResponseOf<"researchLookup"> }) {
  if (!result.found) {
    return <p data-testid="research-nothing">Nothing found</p>;
  }
  const repeated = ` ${RESEARCH_FRAMING}`;
  const summary = result.summary.endsWith(repeated) ? result.summary.slice(0, -repeated.length).trim() : result.summary;
  return (
    <div className="visit-col" data-testid="research-result">
      <p>{RESEARCH_INTRO}</p>
      <p>{RESEARCH_FRAMING}</p>
      {summary ? <p>{summary}</p> : null}
      <ul className="visit-list">
        {result.sources.map((source) => (
          <li key={source.pmid}>
            <a href={source.link}>{source.title}</a>
            <span> {source.year} </span>
            <a href={`https://pubmed.ncbi.nlm.nih.gov/${source.pmid}/`}>PMID {source.pmid}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ResearchAsk({
  enabled,
  claim,
  saved,
  pendingClaim,
  error,
  onAsk,
}: {
  enabled: boolean;
  claim: string;
  saved: readonly VisitResearchResult[];
  pendingClaim?: string | null;
  error?: { claim: string; error: ApiError } | null;
  onAsk?: (claim: string) => Promise<void>;
}) {
  if (!enabled || claim.trim().length === 0) return null;
  const existing = saved.find((item) => item.claim === claim);
  const pending = pendingClaim === claim;
  const problem = error && error.claim === claim ? error.error : null;
  return (
    <div className="visit-col" data-testid="research-ask">
      {existing ? <ResearchResultView result={existing.result} /> : null}
      {!existing && onAsk ? (
        <div className="visit-row">
          <Button className="button-subtle" disabled={pending} onClick={() => void onAsk(claim)}>
            {pending ? "Looking this up..." : "Look this up"}
          </Button>
        </div>
      ) : null}
      {problem && !existing ? (
        <div className="visit-row">
          <Notice>{problem.message}</Notice>
          {onAsk ? (
            <Button className="button-subtle" disabled={pending} onClick={() => void onAsk(claim)}>
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

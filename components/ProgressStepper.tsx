"use client";

import { STEP_ORDER, type StepState } from "./AnalysisProvider";
import type { StepId } from "@/lib/types";

const LABELS: Record<StepId, string> = {
  fetch: "Fetch comments",
  clean: "Clean comments",
  analyse: "Analyse with AI",
  report: "Build report",
};

interface Props {
  steps: Record<StepId, StepState>;
  onCancel?: () => void;
}

/** Vertical stepper: Fetch → Clean → Analyse → Report, with live counts. */
export function ProgressStepper({ steps, onCancel }: Props) {
  const active = STEP_ORDER.find((id) => steps[id].status === "active");

  return (
    <div className="w-full text-left">
      <ol className="relative">
        {STEP_ORDER.map((id, i) => {
          const s = steps[id];
          const last = i === STEP_ORDER.length - 1;
          return (
            <li key={id} className="relative flex gap-4 pb-7 last:pb-0" aria-current={s.status === "active" ? "step" : undefined}>
              {/* Connector line between markers. */}
              {!last && (
                <span
                  aria-hidden="true"
                  className={`absolute top-8 left-[13px] h-[calc(100%-2rem)] w-0.5 ${
                    s.status === "done" ? "bg-accent" : "bg-line"
                  }`}
                />
              )}
              <StepMarker index={i + 1} status={s.status} />
              <div className="min-w-0 flex-1 pt-0.5">
                <p className={`font-semibold ${s.status === "pending" || s.status === "skipped" ? "text-faint" : "text-ink"}`}>
                  {LABELS[id]}
                  <span className="sr-only"> ({statusText(s.status)})</span>
                </p>
                {s.message && (
                  <p className={`tabular mt-0.5 text-sm ${s.status === "error" ? "text-danger" : "text-muted"}`}>
                    {s.message}
                  </p>
                )}
                {s.status === "active" && typeof s.fraction === "number" && (
                  <div
                    role="progressbar"
                    aria-label={`${LABELS[id]} progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(s.fraction * 100)}
                    className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-line"
                  >
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-300"
                      style={{ width: `${Math.max(2, s.fraction * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {onCancel && active && (
        <button
          type="button"
          onClick={onCancel}
          className="mt-8 rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-paper"
        >
          Cancel
        </button>
      )}
    </div>
  );
}

function statusText(s: StepState["status"]) {
  return { pending: "waiting", active: "in progress", done: "done", skipped: "skipped", error: "failed" }[s];
}

function StepMarker({ index, status }: { index: number; status: StepState["status"] }) {
  const base = "relative z-10 grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold tabular";
  if (status === "done") {
    return (
      <span className={`${base} bg-accent text-white`} aria-hidden="true">
        <svg viewBox="0 0 16 16" className="size-4">
          <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className={`${base} bg-danger text-white`} aria-hidden="true">
        !
      </span>
    );
  }
  if (status === "active") {
    return (
      <span className={`${base} border-2 border-accent bg-accent-soft text-accent`} aria-hidden="true">
        {index}
      </span>
    );
  }
  return (
    <span className={`${base} border-2 border-line bg-surface text-faint`} aria-hidden="true">
      {index}
    </span>
  );
}

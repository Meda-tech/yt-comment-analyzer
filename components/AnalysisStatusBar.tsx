"use client";

import { useAnalysis } from "./AnalysisProvider";

/**
 * Slim bar under the sticky top bar while the AI analysis runs in the
 * background, so progress stays visible as you scroll through comments.
 * Disappears once the report is ready.
 */
export function AnalysisStatusBar() {
  const { analysis, analysisError, steps, retryAnalysis, cancelAnalysis } = useAnalysis();
  if (analysis === "done" || analysis === "idle") return null;

  // Map + merge are the first 85% of the work; ranking + summary the rest.
  const a = steps.analyse;
  const r = steps.report;
  const fraction =
    r.status === "active" ? 0.85 + (r.fraction ?? 0) * 0.15 : a.status === "active" ? (a.fraction ?? 0) * 0.85 : 0;
  const message = r.status === "active" ? r.message : a.message;

  return (
    <div className="border-t border-line bg-surface/95">
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm sm:px-6">
        {analysis === "running" && (
          <>
            <p className="min-w-0 flex-1 truncate text-ink" aria-live="polite">
              <span className="font-semibold">AI analysis</span>
              <span className="text-muted"> {message}</span>
            </p>
            <div
              role="progressbar"
              aria-label="AI analysis progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(fraction * 100)}
              className="order-last h-1.5 w-full overflow-hidden rounded-full bg-line sm:order-none sm:w-40"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{ width: `${Math.max(3, fraction * 100)}%` }}
              />
            </div>
            <button type="button" onClick={cancelAnalysis} className="font-medium text-muted underline underline-offset-4 hover:text-ink">
              Cancel
            </button>
          </>
        )}

        {analysis === "error" && (
          <>
            <p role="alert" className="min-w-0 flex-1 text-danger">
              <span className="font-semibold">AI analysis failed.</span> {analysisError}
            </p>
            <a href="#run-again" className="font-semibold text-accent underline underline-offset-4">
              Choose a model and retry
            </a>
          </>
        )}

        {analysis === "cancelled" && (
          <>
            <p className="min-w-0 flex-1 text-muted">
              <span className="font-semibold text-ink">AI analysis stopped.</span> The comments are still here.
            </p>
            <button type="button" onClick={retryAnalysis} className="font-semibold text-accent underline underline-offset-4">
              Run analysis
            </button>
          </>
        )}
      </div>
    </div>
  );
}

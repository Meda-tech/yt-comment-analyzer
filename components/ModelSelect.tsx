"use client";

import { useId } from "react";
import { PROVIDER_LABELS, type Provider } from "@/lib/models";
import { useAnalysis } from "./AnalysisProvider";

/**
 * Picks the AI model for the analysis. Models whose provider has no API key
 * in .env.local are listed but disabled, so it's clear what adding a key unlocks.
 */
export function ModelSelect({ className = "" }: { className?: string }) {
  const { models, model, setModel } = useAnalysis();
  const id = useId();
  const selected = models.find((m) => m.id === model);
  const providers = (["gemini", "claude"] as Provider[]).filter((p) => models.some((m) => m.provider === p));

  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-sm ${className}`}>
      <label htmlFor={id} className="text-muted">
        AI model
      </label>
      <select
        id={id}
        value={model}
        disabled={models.length === 0}
        onChange={(e) => setModel(e.target.value)}
        aria-describedby={`${id}-note`}
        className="rounded-lg border border-line-strong bg-surface py-1.5 pr-8 pl-2.5 font-medium text-ink disabled:text-faint"
      >
        {models.length === 0 && <option value="">Loading…</option>}
        {providers.map((p) => (
          <optgroup key={p} label={PROVIDER_LABELS[p]}>
            {models
              .filter((m) => m.provider === p)
              .map((m) => (
                <option key={m.id} value={m.id} disabled={!m.available}>
                  {m.label}
                  {m.available ? "" : " (needs API key)"}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <span id={`${id}-note`} className="text-muted">
        {selected && !selected.available
          ? `Add the ${PROVIDER_LABELS[selected.provider]} API key to .env.local to use this.`
          : selected?.description}
      </span>
    </div>
  );
}

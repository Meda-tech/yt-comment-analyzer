"use client";

import { useId, useState } from "react";
import { OPTION_LIMITS, type FetchOptions } from "@/lib/types";

interface Props {
  value: FetchOptions;
  onChange: (next: FetchOptions) => void;
  /** Recent-videos only applies to channels; it is shown but dimmed for videos. */
  isChannel: boolean;
}

/** The collapsed-by-default settings under the main input. */
export function OptionsPanel({ value, onChange, isChannel }: Props) {
  const repliesId = useId();
  const vLim = OPTION_LIMITS.maxVideos;
  const cLim = OPTION_LIMITS.maxCommentsPerVideo;

  return (
    <div className="grid gap-5 rounded-xl border border-line bg-surface p-5 text-left sm:grid-cols-2">
      <NumberField
        label="Recent videos to analyse"
        hint={`Channels only. Up to ${vLim.max}.`}
        value={value.maxVideos}
        min={vLim.min}
        max={vLim.max}
        dimmed={!isChannel}
        onCommit={(n) => onChange({ ...value, maxVideos: n })}
      />
      <NumberField
        label="Comments per video"
        hint={`Most relevant first. Up to ${cLim.max.toLocaleString("en-US")}.`}
        value={value.maxCommentsPerVideo}
        min={cLim.min}
        max={cLim.max}
        step={50}
        onCommit={(n) => onChange({ ...value, maxCommentsPerVideo: n })}
      />

      <div className="flex items-start gap-3 sm:col-span-2">
        <input
          id={repliesId}
          type="checkbox"
          checked={value.includeReplies}
          onChange={(e) => onChange({ ...value, includeReplies: e.target.checked })}
          aria-describedby={`${repliesId}-hint`}
          className="mt-1 size-4 accent-accent"
        />
        <div>
          <label htmlFor={repliesId} className="text-sm font-medium text-ink">
            Include replies
          </label>
          <p id={`${repliesId}-hint`} className="text-sm text-muted">
            Replies count toward the per-video limit and use more API quota.
          </p>
        </div>
      </div>
    </div>
  );
}

interface NumberFieldProps {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  dimmed?: boolean;
  onCommit: (n: number) => void;
}

/**
 * Number input that lets you type freely and clamps to its limits on blur,
 * so typing "1000" doesn't get snapped to the minimum at the first keystroke.
 */
function NumberField({ label, hint, value, min, max, step = 1, dimmed, onCommit }: NumberFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));

  function commit() {
    const n = Math.round(Number(draft));
    const clamped = Number.isFinite(n) && draft.trim() !== "" ? Math.min(max, Math.max(min, n)) : value;
    setDraft(String(clamped));
    onCommit(clamped);
  }

  return (
    <div className={dimmed ? "opacity-60" : undefined}>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <p id={`${id}-hint`} className="mt-0.5 text-sm text-muted">
        {hint}
      </p>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={step}
        value={draft}
        aria-describedby={`${id}-hint`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          // Enter applies the value instead of submitting the form with a stale one.
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        className="tabular mt-2 w-28 rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink"
      />
    </div>
  );
}

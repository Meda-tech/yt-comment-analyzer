"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { describeInput, parseInput } from "@/lib/parse-input";
import { DEFAULT_OPTIONS, type FetchOptions } from "@/lib/types";
import { ModelSelect } from "./ModelSelect";
import { OptionsPanel } from "./OptionsPanel";

interface Props {
  initialInput?: string;
  onSubmit: (input: string, options: FetchOptions) => void;
}

/**
 * The single input on the home screen. Detects the input type as you type and
 * says what it found, so there is never a separate "mode" switch.
 */
export function InputCard({ initialInput = "", onSubmit }: Props) {
  const [input, setInput] = useState(initialInput);
  const [options, setOptions] = useState<FetchOptions>(DEFAULT_OPTIONS);
  const [showOptions, setShowOptions] = useState(false);
  const [touched, setTouched] = useState(false);
  const ids = { input: useId(), hint: useId(), options: useId() };

  const parsed = useMemo(() => parseInput(input), [input]);
  const isChannel = parsed?.kind === "channel";
  const empty = input.trim().length === 0;
  const showInvalid = touched && !parsed;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (parsed) onSubmit(input.trim(), options);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="w-full">
      <label htmlFor={ids.input} className="sr-only">
        YouTube video or channel
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id={ids.input}
          type="text"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onBlur={() => !empty && setTouched(true)}
          placeholder="Paste a video link, channel link or @handle"
          aria-describedby={ids.hint}
          aria-invalid={showInvalid || undefined}
          className="min-w-0 flex-1 rounded-xl border border-line-strong bg-surface px-4 py-3.5 text-lg text-ink placeholder:text-faint aria-invalid:border-danger"
        />
        {/* Always enabled: submitting an unrecognised value explains what's wrong instead. */}
        <button
          type="submit"
          className="rounded-xl bg-accent px-7 py-3.5 text-lg font-semibold text-white hover:bg-accent-hover"
        >
          Analyze
        </button>
      </div>

      {/* Live detection hint. aria-live so screen readers hear what was detected. */}
      <p id={ids.hint} aria-live="polite" className="mt-3 min-h-6 text-left text-sm">
        {parsed ? (
          <span className="inline-flex items-center gap-2 text-accent">
            <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0">
              <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <span>
              <span className="font-semibold">Detected:</span> {describeInput(parsed)}
            </span>
          </span>
        ) : showInvalid ? (
          <span className="text-danger">
            {empty
              ? "Paste a YouTube link, an @handle or a channel ID first."
              : "Not recognised. Try a full YouTube link, an @handle, or a channel ID that starts with UC."}
          </span>
        ) : (
          <span className="text-muted">Works with a video link, channel link, @handle or channel ID.</span>
        )}
      </p>

      <div className="mt-5 text-left">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {/* Which AI runs the analysis; switch here if one provider is out of quota. */}
        <ModelSelect />
        <button
          type="button"
          aria-expanded={showOptions}
          aria-controls={ids.options}
          onClick={() => setShowOptions((v) => !v)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted underline decoration-line-strong underline-offset-4 hover:text-ink"
        >
          Options
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className={`size-3.5 transition-transform ${showOptions ? "rotate-180" : ""}`}
          >
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
        </button>
        </div>
        <div id={ids.options} hidden={!showOptions} className="mt-3">
          <OptionsPanel value={options} onChange={setOptions} isChannel={isChannel} />
        </div>
      </div>
    </form>
  );
}

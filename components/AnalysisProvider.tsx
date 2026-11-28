"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { readNdjson } from "@/lib/client/read-ndjson";
import { runAnalysis } from "@/lib/client/run-analysis";
import { MODEL_OPTIONS, type ModelsResponse } from "@/lib/models";
import type { FetchEvent, FetchOptions, FetchResult, Report, StepId } from "@/lib/types";

/**
 * Holds the whole run in React state (no database). Lives in the root layout,
 * so it survives client-side navigation from / to /report. A full page
 * reload clears it, by design.
 *
 * Two stages with separate lifecycles:
 * - fetch   (home screen):   fetch + clean comments. When done, the report page opens.
 * - analysis (report page):  AI map-reduce (Gemini or Claude), running in the background while
 *                            the comments and video details are already on screen.
 */

export type StepStatus = "pending" | "active" | "done" | "skipped" | "error";

export interface StepState {
  status: StepStatus;
  message?: string;
  /** 0..1 when known. */
  fraction?: number;
}

export const STEP_ORDER: StepId[] = ["fetch", "clean", "analyse", "report"];

type Steps = Record<StepId, StepState>;

/** Fetch lifecycle, shown on the home screen. */
export type FetchPhase = "idle" | "running" | "error" | "done";
/** AI analysis lifecycle, shown on the report page. */
export type AnalysisStatus = "idle" | "running" | "error" | "cancelled" | "done";

interface AnalysisState {
  phase: FetchPhase;
  analysis: AnalysisStatus;
  steps: Steps;
  warnings: string[];
  /** Fetch error (home screen). */
  error: string | null;
  /** AI analysis error (report page). */
  analysisError: string | null;
  /** One-off message on the home screen, e.g. after a cancel. */
  notice: string | null;
  input: string;
  /** Video details and cleaned comments. Available as soon as fetching finishes. */
  fetched: FetchResult | null;
  /** The AI report. Arrives later. */
  report: Report | null;
  /** AI models on offer (empty until /api/models answers), each marked available or not. */
  models: ModelsResponse["options"];
  /** The model the next analysis will use. */
  model: string;
}

interface AnalysisApi extends AnalysisState {
  /** Picks the AI model for the next analysis (remembered in this browser). */
  setModel: (modelId: string) => void;
  /** Fetches and cleans, then starts the analysis in the background. Resolves true when comments are ready. */
  start: (input: string, options: FetchOptions) => Promise<boolean>;
  /** Re-runs only the AI part (with the currently picked model) using the comments already fetched. */
  retryAnalysis: () => void;
  /** Stops a running AI analysis but keeps the comments. */
  cancelAnalysis: () => void;
  /** Cancels a running fetch (home screen). */
  cancel: () => void;
  reset: () => void;
  /** Opens an existing result without fetching (used by JSON import). */
  load: (fetched: FetchResult, report: Report) => void;
}

const freshSteps = (): Steps => ({
  fetch: { status: "pending" },
  clean: { status: "pending" },
  analyse: { status: "pending" },
  report: { status: "pending" },
});

const initialState: AnalysisState = {
  phase: "idle",
  analysis: "idle",
  steps: freshSteps(),
  warnings: [],
  error: null,
  analysisError: null,
  notice: null,
  input: "",
  fetched: null,
  report: null,
  models: [],
  model: "",
};

const MODEL_STORAGE_KEY = "ci:model";

const Ctx = createContext<AnalysisApi | null>(null);

/** Marks `step` active and everything before it done. */
function advance(steps: Steps, step: StepId, message: string, fraction?: number): Steps {
  const idx = STEP_ORDER.indexOf(step);
  const next = { ...steps };
  STEP_ORDER.forEach((id, i) => {
    if (i < idx && next[id].status !== "skipped" && next[id].status !== "done") {
      next[id] = { ...next[id], status: "done", fraction: 1 };
    }
  });
  next[step] = { status: "active", message, fraction };
  return next;
}

/** Marks whichever step is active as failed. */
function failActive(steps: Steps): Steps {
  const active = STEP_ORDER.find((id) => steps[id].status === "active");
  return active ? { ...steps, [active]: { ...steps[active], status: "error" } } : steps;
}

export function AnalysisProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AnalysisState>(initialState);
  const fetchAbort = useRef<AbortController | null>(null);
  const analysisAbort = useRef<AbortController | null>(null);
  // Read inside callbacks so they always use the latest pick without re-creating.
  const modelRef = useRef("");

  // Load the model list once; restore the last pick if it is still available.
  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<ModelsResponse> => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await fetch("/api/models");
          if (r.ok) return (await r.json()) as ModelsResponse;
        } catch {
          /* network blip or the dev server recompiling: retry below */
        }
        await new Promise((res) => setTimeout(res, 1000 * (attempt + 1)));
      }
      // Still nothing: offer the built-in list. The server reports a missing key clearly if one is picked.
      console.warn("Couldn't load the model list; using the built-in list.");
      return { options: MODEL_OPTIONS.map((m) => ({ ...m, available: true })), defaultModel: MODEL_OPTIONS[0].id };
    };
    load()
      .then((data) => {
        if (cancelled) return;
        let stored: string | null = null;
        try {
          stored = localStorage.getItem(MODEL_STORAGE_KEY);
        } catch {
          /* storage blocked: fall back to the default */
        }
        const usable = (id: string | null) => !!id && data.options.some((o) => o.id === id && o.available);
        const model = usable(stored) ? stored! : data.defaultModel;
        modelRef.current = model;
        setState((s) => ({ ...s, models: data.options, model }));
      })
      .catch((err) => console.error("Couldn't load the model list", err));
    return () => {
      cancelled = true;
    };
  }, []);

  const setModel = useCallback((modelId: string) => {
    modelRef.current = modelId;
    setState((s) => ({ ...s, model: modelId }));
    try {
      localStorage.setItem(MODEL_STORAGE_KEY, modelId);
    } catch {
      /* storage blocked: the pick still applies for this tab */
    }
  }, []);

  const stopAll = useCallback(() => {
    fetchAbort.current?.abort();
    analysisAbort.current?.abort();
    fetchAbort.current = null;
    analysisAbort.current = null;
  }, []);

  /** AI stages in the background; shared by start() and retryAnalysis(). */
  const analyse = useCallback(async (fetched: FetchResult) => {
    analysisAbort.current?.abort();
    const controller = new AbortController();
    analysisAbort.current = controller;

    setState((s) => ({
      ...s,
      analysis: "running",
      analysisError: null,
      report: null,
      steps: advance(
        { ...freshSteps(), fetch: { ...s.steps.fetch, status: "done" }, clean: { ...s.steps.clean, status: "done" } },
        "analyse",
        "Starting the AI analysis…",
        0,
      ),
    }));

    try {
      const report = await runAnalysis(fetched, {
        model: modelRef.current,
        signal: controller.signal,
        onProgress: (step, message, fraction) =>
          setState((s) => ({ ...s, steps: advance(s.steps, step, message, fraction) })),
        onWarning: (message) => setState((s) => ({ ...s, warnings: [...s.warnings, message] })),
      });
      if (controller.signal.aborted) return;
      setState((s) => ({
        ...s,
        analysis: "done",
        report,
        steps: {
          ...s.steps,
          analyse: { ...s.steps.analyse, status: "done", fraction: 1 },
          report: { status: "done", fraction: 1, message: "Ready" },
        },
      }));
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error(err);
      setState((s) => ({
        ...s,
        analysis: "error",
        analysisError: err instanceof Error ? err.message : "The analysis failed. Try again.",
        steps: failActive(s.steps),
      }));
    } finally {
      if (analysisAbort.current === controller) analysisAbort.current = null;
    }
  }, []);

  const start = useCallback(
    async (input: string, options: FetchOptions) => {
      stopAll();
      const controller = new AbortController();
      fetchAbort.current = controller;
      setState((s) => ({
        ...initialState,
        models: s.models,
        model: s.model,
        phase: "running",
        input,
        steps: advance(freshSteps(), "fetch", "Starting…", 0),
      }));

      const fail = (message: string) =>
        setState((s) => ({ ...s, phase: "error", error: message, steps: failActive(s.steps) }));

      try {
        const res = await fetch("/api/fetch-comments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input, options }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          fail(body?.error ?? `The server returned an error (${res.status}).`);
          return false;
        }

        // Held in an object so TypeScript doesn't narrow it to `null` across the callback.
        const out: { result: FetchResult | null; error: string | null } = { result: null, error: null };
        await readNdjson<FetchEvent>(res, (event) => {
          switch (event.type) {
            case "progress":
              setState((s) => ({ ...s, steps: advance(s.steps, event.step, event.message, event.fraction) }));
              break;
            case "warning":
              setState((s) => ({ ...s, warnings: [...s.warnings, event.message] }));
              break;
            case "error":
              out.error = event.message;
              break;
            case "done":
              out.result = event.result;
              break;
          }
        });

        if (controller.signal.aborted) return false;
        const fetched = out.result;
        if (out.error || !fetched) {
          fail(out.error ?? "The connection closed before the comments arrived. Try again.");
          return false;
        }

        setState((s) => ({ ...s, phase: "done", fetched }));
        // Not awaited: the report page opens now and fills in when this finishes.
        void analyse(fetched);
        return true;
      } catch (err) {
        if (controller.signal.aborted) return false;
        console.error(err);
        fail("Couldn't reach the server. Check that the dev server is running and try again.");
        return false;
      } finally {
        if (fetchAbort.current === controller) fetchAbort.current = null;
      }
    },
    [analyse, stopAll],
  );

  const retryAnalysis = useCallback(() => {
    if (state.fetched) void analyse(state.fetched);
  }, [analyse, state.fetched]);

  const cancelAnalysis = useCallback(() => {
    analysisAbort.current?.abort();
    analysisAbort.current = null;
    setState((s) => ({ ...s, analysis: "cancelled", steps: failActive(s.steps) }));
  }, []);

  const cancel = useCallback(() => {
    stopAll();
    setState((s) => ({ ...initialState, models: s.models, model: s.model, input: s.input, notice: "Cancelled. Nothing was kept." }));
  }, [stopAll]);

  const reset = useCallback(() => {
    stopAll();
    setState((s) => ({ ...initialState, models: s.models, model: s.model }));
  }, [stopAll]);

  const load = useCallback(
    (fetched: FetchResult, report: Report) => {
      stopAll();
      setState((s) => ({ ...initialState, models: s.models, model: s.model, phase: "done", analysis: "done", fetched, report }));
    },
    [stopAll],
  );

  const value = useMemo(
    () => ({ ...state, setModel, start, retryAnalysis, cancelAnalysis, cancel, reset, load }),
    [state, setModel, start, retryAnalysis, cancelAnalysis, cancel, reset, load],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAnalysis(): AnalysisApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAnalysis must be used inside <AnalysisProvider>.");
  return ctx;
}

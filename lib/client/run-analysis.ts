import { modelLabel } from "@/lib/models";
import { assembleReport, buildReduceItems, buildSummaryRequest, makeBatches, rankAll } from "@/lib/rank";
import type { ReduceOutput, SummaryOutput } from "@/lib/schemas";
import type { BatchResult, FetchResult, Report, StepId } from "@/lib/types";

/**
 * Client-side driver for the AI map-reduce (Gemini or Claude, as picked). Each stage is its own short
 * request to /api/analyze, so long runs never hit a serverless timeout and
 * progress is exact ("Analysing batch 3/8").
 */

/** How many map requests run at once. Higher is faster but trips rate limits sooner. */
const MAP_CONCURRENCY = 2;

/**
 * When the server gives up on a stage because the AI is rate-limited or
 * overloaded, the browser waits this long and sends the stage again. The
 * server already retried briefly; these waits cover per-minute quotas.
 */
const CLIENT_WAITS_MS = [20_000, 40_000, 60_000];
const WAIT_STATUSES = new Set([429, 502, 503, 504]);

interface Callbacks {
  /** The AI model the user picked, e.g. "claude-opus-5-5". Sent with every stage. */
  model: string;
  signal: AbortSignal;
  onProgress: (step: StepId, message: string, fraction?: number) => void;
  onWarning: (message: string) => void;
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), reject(signal.reason)), { once: true });
  });
}

async function post<T>(body: unknown, signal: AbortSignal, onWait?: (seconds: number) => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (res.ok) return (await res.json()) as T;

    const data = (await res.json().catch(() => null)) as { error?: string; retryable?: boolean } | null;
    const wait = CLIENT_WAITS_MS[attempt];
    // retryable: false means waiting won't help (a daily quota), so fail straight away.
    if (WAIT_STATUSES.has(res.status) && data?.retryable !== false && wait !== undefined) {
      onWait?.(wait / 1000);
      await sleep(wait, signal);
      continue;
    }
    throw new Error(data?.error ?? `The analysis server returned an error (${res.status}).`);
  }
}

export async function runAnalysis(fetch: FetchResult, { model, signal, onProgress, onWarning }: Callbacks): Promise<Report> {
  if (fetch.comments.length === 0) {
    throw new Error("No comments were left after cleaning, so there's nothing to analyse.");
  }

  const videoRefs = new Map(fetch.videos.map((v) => [v.id, { id: v.id, title: v.title }]));
  const batches = makeBatches(fetch.comments);
  const total = batches.length;

  /* ---------- Map: batches in parallel, a few at a time ---------- */
  const results: (BatchResult | null)[] = new Array(total).fill(null);
  const errors: string[] = [];
  let finished = 0;
  let next = 0;

  onProgress("analyse", `Analysing batch 1/${total}`, 0);

  async function worker() {
    while (next < total) {
      const i = next++;
      const b = batches[i];
      try {
        const video = videoRefs.get(b.videoId);
        results[i] = await post<BatchResult>(
          { stage: "map", model, videos: video ? [video] : [], comments: b.comments },
          signal,
          (s) =>
            onProgress(
              "analyse",
              `AI rate limit reached. Waiting ${s}s, then continuing (batch ${i + 1}/${total})…`,
              (finished / total) * 0.85,
            ),
        );
      } catch (err) {
        if (signal.aborted) throw err;
        errors.push(err instanceof Error ? err.message : String(err));
      }
      finished++;
      onProgress(
        "analyse",
        `Analysing batch ${Math.min(finished + 1, total)}/${total}`,
        // Reserve the last 15% of the bar for the merge step.
        (finished / total) * 0.85,
      );
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAP_CONCURRENCY, total) }, worker));

  const done = results.filter((r): r is BatchResult => r !== null);
  if (done.length === 0) throw new Error(errors[0] ?? "Every analysis batch failed.");
  if (errors.length > 0) {
    onWarning(
      `${errors.length} of ${total} batches couldn't be analysed and were skipped (${errors[0]}). The report covers the rest.`,
    );
  }

  /* ---------- Reduce: merge similar items across batches ---------- */
  onProgress("analyse", "Merging similar items across batches and languages…", 0.9);
  const { items, evidence } = buildReduceItems(done);
  const reduce = await post<ReduceOutput>({ stage: "reduce", model, videos: [...videoRefs.values()], items }, signal, (s) =>
    onProgress("analyse", `AI rate limit reached. Waiting ${s}s before merging…`, 0.9),
  );

  /* ---------- Rank in code, then write the summary ---------- */
  onProgress("report", "Ranking items by comment weight…", 0.2);
  const ranked = rankAll(fetch, done, reduce, evidence);

  onProgress("report", "Writing the summary and video ideas…", 0.5);
  let summary: SummaryOutput = { executiveSummary: [], videoIdeas: [] };
  let modelName = modelLabel(model);
  try {
    const res = await post<SummaryOutput & { model: string }>(
      { stage: "summary", model, ...buildSummaryRequest(fetch, ranked) },
      signal,
      (s) => onProgress("report", `AI rate limit reached. Waiting ${s}s before writing the summary…`, 0.5),
    );
    summary = { executiveSummary: res.executiveSummary, videoIdeas: res.videoIdeas };
    modelName = res.model;
  } catch (err) {
    if (signal.aborted) throw err;
    // The ranked report is still useful without the summary.
    onWarning(`The summary and video ideas couldn't be written (${err instanceof Error ? err.message : err}).`);
  }

  onProgress("report", "Building report…", 0.95);
  return assembleReport({ fetch, batches: done, ranked, summary, model: modelName, failedBatches: errors.length });
}

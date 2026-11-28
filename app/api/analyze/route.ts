import { runMap, runReduce, runSummary } from "@/lib/analyze";
import { AiError } from "@/lib/ai-error";
import { modelLabel } from "@/lib/models";
import { analyzeRequestSchema } from "@/lib/schemas";

/**
 * POST /api/analyze
 *
 * Every stage names the AI model to use ("gemini-..." or "claude-...").
 * The client drives the analysis one stage at a time so no request runs long:
 *   { stage: "map", videos, comments }        → BatchResult   (once per ~300 comments)
 *   { stage: "reduce", videos, items }        → ReduceOutput  (once)
 *   { stage: "summary", ...ranked lists }     → SummaryOutput (once)
 *
 * Ranking happens in code on the client (lib/rank.ts), between reduce and summary.
 */

// One AI call plus retries with backoff fits in this (Claude Opus can take a minute or two). Seconds.
export const maxDuration = 300;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const parsed = analyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return Response.json(
      { error: `Invalid request: ${issue?.path.join(".") || "body"} ${issue?.message ?? ""}`.trim() },
      { status: 400 },
    );
  }

  const req = parsed.data;
  const signal = request.signal;

  try {
    switch (req.stage) {
      case "map":
        return Response.json(await runMap(req, signal));
      case "reduce":
        return Response.json(await runReduce(req, signal));
      case "summary":
        // The model name is shown in the report footer.
        return Response.json({ ...(await runSummary(req, signal)), model: modelLabel(req.model) });
    }
  } catch (err) {
    if (signal.aborted) return new Response(null, { status: 499 });
    if (err instanceof AiError) {
      return Response.json(
        { error: err.message, retryable: err.retryable },
        { status: err.status >= 400 ? err.status : 502 },
      );
    }
    console.error(`[analyze:${req.stage}]`, err);
    return Response.json({ error: "Analysis failed unexpectedly. Check the server log." }, { status: 500 });
  }
}

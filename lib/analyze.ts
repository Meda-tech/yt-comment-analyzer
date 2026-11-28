import "server-only";
import { generateJson } from "./llm";
import {
  buildMapPrompt,
  buildReducePrompt,
  buildSummaryPrompt,
  MAP_SYSTEM,
  REDUCE_SYSTEM,
  SUMMARY_SYSTEM,
} from "./prompts";
import {
  mapOutputSchema,
  reduceOutputSchema,
  summaryOutputSchema,
  type MapRequest,
  type ReduceOutput,
  type ReduceRequest,
  type SummaryOutput,
  type SummaryRequest,
} from "./schemas";
import type { BatchItem, BatchResult } from "./types";

/**
 * Server-side Gemini stages. The client drives them one request at a time
 * (see lib/client/run-analysis.ts) so no single request runs long enough to
 * hit a serverless timeout.
 */

/** Longest comment text sent to Gemini; very long comments are trimmed. */
const MAX_COMMENT_CHARS = 800;

/** Scales counts so they add up to `total` exactly (largest remainder). */
export function normaliseCounts<T extends object>(counts: T, total: number, fallback: keyof T): T {
  type K = keyof T;
  const src = counts as Record<K, number>;
  const keys = Object.keys(counts) as K[];
  const sum = keys.reduce((s, k) => s + Math.max(0, src[k]), 0);
  const out = Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
  if (total <= 0) return out as T;
  if (sum === 0) {
    out[fallback] = total;
    return out as T;
  }
  const exact = keys.map((k) => ({ k, v: (Math.max(0, src[k]) * total) / sum }));
  exact.forEach(({ k, v }) => (out[k] = Math.floor(v)));
  let left = total - keys.reduce((s, k) => s + out[k], 0);
  exact
    .sort((a, b) => (b.v % 1) - (a.v % 1))
    .forEach(({ k }) => {
      if (left > 0) {
        out[k]++;
        left--;
      }
    });
  return out as T;
}

/* ------------------------------------------------------------------ */
/* Map                                                                 */
/* ------------------------------------------------------------------ */

export async function runMap(req: MapRequest, signal?: AbortSignal): Promise<BatchResult> {
  // Short local IDs (c1, c2, ...) are far more reliable for the model to copy
  // than 26-character YouTube IDs, and cost fewer tokens.
  const localToReal = new Map<string, string>();
  const lines = req.comments.map((c, i) => {
    const local = `c${i + 1}`;
    localToReal.set(local, c.id);
    const text = c.text.replace(/\s+/g, " ").trim().slice(0, MAX_COMMENT_CHARS);
    return `[${local}] ${text}`;
  });

  const out = await generateJson({
    model: req.model,
    schema: mapOutputSchema,
    system: MAP_SYSTEM,
    prompt: buildMapPrompt({ videoTitles: req.videos.map((v) => v.title), lines }),
    signal,
  });

  /** Maps local IDs back to real ones and drops anything the model invented. */
  const real = (ids: string[]) => [
    ...new Set(ids.map((id) => localToReal.get(id.trim().replace(/^\[|\]$/g, ""))).filter((id): id is string => !!id)),
  ];
  const items = <T>(list: T[], label: (t: T) => string, ev: (t: T) => string[]): BatchItem[] =>
    list
      .map((t) => ({ label: label(t).trim(), evidenceIds: real(ev(t)) }))
      .filter((i) => i.label && i.evidenceIds.length > 0);

  const size = req.comments.length;
  return {
    videoId: req.videos.length === 1 ? req.videos[0].id : "",
    size,
    topics: items(out.topicRequests, (t) => t.topic, (t) => t.evidenceIds),
    questions: items(out.questions, (t) => t.question, (t) => t.evidenceIds),
    complaints: items(out.complaints, (t) => t.issue, (t) => t.evidenceIds),
    praise: items(out.praise, (t) => t.point, (t) => t.evidenceIds),
    signals: out.audienceSignals
      .map((s) => ({ label: s.signal.trim(), level: s.level, evidenceIds: real(s.evidenceIds) }))
      .filter((s) => s.label && s.evidenceIds.length > 0),
    sentiment: normaliseCounts(out.sentiment, size, "neutral"),
    languages: normaliseCounts(out.languages, size, "other"),
  };
}

/* ------------------------------------------------------------------ */
/* Reduce                                                              */
/* ------------------------------------------------------------------ */

type ReduceKeys = ReduceRequest["items"];

export async function runReduce(req: ReduceRequest, signal?: AbortSignal): Promise<ReduceOutput> {
  const out = await generateJson({
    model: req.model,
    schema: reduceOutputSchema,
    system: REDUCE_SYSTEM,
    prompt: buildReducePrompt(req),
    signal,
  });

  const videoIds = new Set(req.videos.map((v) => v.id));

  /**
   * Keeps only real keys from this list, gives each key to one group only,
   * and turns any key the model forgot into its own group so no evidence is lost.
   */
  function clean<G extends { label: string; members: string[] }>(
    groups: G[],
    input: ReduceKeys[keyof ReduceKeys],
    orphan: (item: ReduceKeys[keyof ReduceKeys][number]) => G,
  ): G[] {
    const valid = new Map(input.map((i) => [i.key, i]));
    const used = new Set<string>();
    const result: G[] = [];
    for (const g of groups) {
      const members = g.members.map((m) => m.trim()).filter((m) => valid.has(m) && !used.has(m));
      members.forEach((m) => used.add(m));
      if (members.length && g.label.trim()) result.push({ ...g, label: g.label.trim(), members });
    }
    for (const item of input) if (!used.has(item.key)) result.push(orphan(item));
    return result;
  }

  return {
    topics: clean(
      out.topics.map((t) => ({ ...t, coveredByVideoIds: t.coveredByVideoIds.filter((id) => videoIds.has(id)) })),
      req.items.topics,
      (i) => ({ label: i.label, members: [i.key], coveredByVideoIds: [] }),
    ),
    questions: clean(out.questions, req.items.questions, (i) => ({ label: i.label, members: [i.key] })),
    complaints: clean(out.complaints, req.items.complaints, (i) => ({ label: i.label, members: [i.key] })),
    praise: clean(out.praise, req.items.praise, (i) => ({ label: i.label, members: [i.key] })),
    audienceSignals: clean(out.audienceSignals, req.items.audienceSignals, (i) => ({
      label: i.label,
      members: [i.key],
      level: "level" in i ? i.level : "other",
    })),
  };
}

/* ------------------------------------------------------------------ */
/* Summary                                                             */
/* ------------------------------------------------------------------ */

export async function runSummary(req: SummaryRequest, signal?: AbortSignal): Promise<SummaryOutput> {
  const out = await generateJson({
    model: req.model,
    schema: summaryOutputSchema,
    system: SUMMARY_SYSTEM,
    prompt: buildSummaryPrompt(req),
    signal,
    temperature: 0.5,
  });

  const known = new Set([...req.topics, ...req.questions].map((i) => i.id));
  return {
    executiveSummary: out.executiveSummary.map((s) => s.replace(/^[-•*\s]+/, "").trim()).filter(Boolean).slice(0, 7),
    videoIdeas: out.videoIdeas
      .map((v) => ({
        title: v.title.trim(),
        reason: v.reason.trim(),
        basedOn: [...new Set(v.basedOn.map((id) => id.trim()).filter((id) => known.has(id)))],
      }))
      .filter((v) => v.title)
      .slice(0, 10),
  };
}

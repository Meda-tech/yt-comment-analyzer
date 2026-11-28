import type { ReduceOutput, ReduceRequest, SummaryOutput, SummaryRequest } from "./schemas";
import type {
  AudienceLevel,
  BatchResult,
  CleanComment,
  FetchResult,
  LanguageCounts,
  PerVideoStats,
  RankedItem,
  Report,
  SentimentCounts,
} from "./types";

/**
 * Batching, ranking and report assembly. Pure functions with no AI and no
 * I/O, so they run on the client between the Gemini stages.
 *
 * Ranking rule: an item's score is the sum of the weights of its distinct
 * evidence comments, where weight = 1 + ln(1 + likes) + 0.5 * ln(1 + replies).
 */

export const BATCH_SIZE = 300;

export const LIMITS = {
  topics: 15,
  questions: 20,
  praise: 10,
  complaints: 10,
  gaps: 15,
  signalsPerLevel: 8,
} as const;

/* ------------------------------------------------------------------ */
/* Batching                                                            */
/* ------------------------------------------------------------------ */

export interface CommentBatch {
  videoId: string;
  comments: { id: string; text: string }[];
}

/**
 * Splits comments into batches of about BATCH_SIZE. Batches never mix
 * videos, so each batch's sentiment counts belong to one video (needed for
 * the per-video breakdown). Within a video the heaviest comments go first.
 */
export function makeBatches(comments: CleanComment[], size = BATCH_SIZE): CommentBatch[] {
  const byVideo = new Map<string, CleanComment[]>();
  for (const c of comments) {
    const list = byVideo.get(c.videoId) ?? [];
    list.push(c);
    byVideo.set(c.videoId, list);
  }

  const batches: CommentBatch[] = [];
  for (const [videoId, list] of byVideo) {
    list.sort((a, b) => b.weight - a.weight);
    // Even out the chunks: 320 comments become 2×160, not 300 + 20.
    const count = Math.ceil(list.length / size);
    const per = Math.ceil(list.length / count);
    for (let i = 0; i < list.length; i += per) {
      batches.push({
        videoId,
        comments: list.slice(i, i + per).map((c) => ({ id: c.id, text: c.text })),
      });
    }
  }
  return batches;
}

/* ------------------------------------------------------------------ */
/* Reduce input                                                        */
/* ------------------------------------------------------------------ */

/** Short keys for the reduce prompt, mapped back to the evidence they stand for. */
export function buildReduceItems(batches: BatchResult[]): {
  items: ReduceRequest["items"];
  evidence: Map<string, string[]>;
} {
  const evidence = new Map<string, string[]>();
  const items: ReduceRequest["items"] = { topics: [], questions: [], complaints: [], praise: [], audienceSignals: [] };
  const counters = { t: 0, q: 0, x: 0, p: 0, s: 0 };

  const add = (prefix: keyof typeof counters, label: string, ids: string[]) => {
    const key = `${prefix}${++counters[prefix]}`;
    evidence.set(key, ids);
    return { key, label, n: ids.length };
  };

  for (const b of batches) {
    b.topics.forEach((i) => items.topics.push(add("t", i.label, i.evidenceIds)));
    b.questions.forEach((i) => items.questions.push(add("q", i.label, i.evidenceIds)));
    b.complaints.forEach((i) => items.complaints.push(add("x", i.label, i.evidenceIds)));
    b.praise.forEach((i) => items.praise.push(add("p", i.label, i.evidenceIds)));
    b.signals.forEach((i) => items.audienceSignals.push({ ...add("s", i.label, i.evidenceIds), level: i.level }));
  }
  return { items, evidence };
}

/* ------------------------------------------------------------------ */
/* Ranking                                                             */
/* ------------------------------------------------------------------ */

type Group = { label: string; members: string[]; coveredByVideoIds?: string[]; level?: AudienceLevel };

/** Turns merged groups into ranked items, scored by the weight of their evidence. */
export function rankGroups(
  groups: Group[],
  evidence: Map<string, string[]>,
  byId: Map<string, CleanComment>,
  idPrefix: string,
): RankedItem[] {
  const ranked = groups
    .map((g) => {
      const ids = [...new Set(g.members.flatMap((m) => evidence.get(m) ?? []))]
        .map((id) => byId.get(id))
        .filter((c): c is CleanComment => !!c)
        .sort((a, b) => b.weight - a.weight);
      return {
        id: "",
        label: g.label,
        mentions: ids.length,
        likes: ids.reduce((s, c) => s + c.likeCount, 0),
        score: Number(ids.reduce((s, c) => s + c.weight, 0).toFixed(3)),
        evidenceIds: ids.map((c) => c.id),
        ...(g.level ? { level: g.level } : {}),
        ...(g.coveredByVideoIds ? { coveredByVideoIds: g.coveredByVideoIds } : {}),
      } satisfies RankedItem;
    })
    .filter((i) => i.mentions > 0)
    .sort((a, b) => b.score - a.score || b.mentions - a.mentions);

  ranked.forEach((item, i) => (item.id = `${idPrefix}${i + 1}`));
  return ranked;
}

/** Integer percentages that add up to exactly 100 (largest remainder). */
export function toPercentages<K extends string>(counts: Record<K, number>): Record<K, number> {
  const keys = Object.keys(counts) as K[];
  const total = keys.reduce((s, k) => s + counts[k], 0);
  const out = Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
  if (total === 0) return out;
  const exact = keys.map((k) => ({ k, v: (counts[k] / total) * 100 }));
  exact.forEach(({ k, v }) => (out[k] = Math.floor(v)));
  let left = 100 - keys.reduce((s, k) => s + out[k], 0);
  for (const { k } of exact.sort((a, b) => (b.v % 1) - (a.v % 1))) {
    if (left-- <= 0) break;
    out[k]++;
  }
  return out;
}

function sumCounts<T extends object>(list: T[], zero: T): T {
  const out = { ...zero } as Record<string, number>;
  for (const item of list) {
    for (const [k, v] of Object.entries(item as Record<string, number>)) out[k] = (out[k] ?? 0) + v;
  }
  return out as T;
}

/* ------------------------------------------------------------------ */
/* Report assembly                                                     */
/* ------------------------------------------------------------------ */

export interface RankedLists {
  topics: RankedItem[];
  questions: RankedItem[];
  complaints: RankedItem[];
  praise: RankedItem[];
  signals: RankedItem[];
  sentiment: SentimentCounts;
  languages: LanguageCounts;
  analysed: number;
}

/** Applies code ranking to the reduce output. */
export function rankAll(
  fetch: FetchResult,
  batches: BatchResult[],
  reduce: ReduceOutput,
  evidence: Map<string, string[]>,
): RankedLists {
  const byId = new Map(fetch.comments.map((c) => [c.id, c]));
  return {
    topics: rankGroups(reduce.topics, evidence, byId, "T"),
    questions: rankGroups(reduce.questions, evidence, byId, "Q"),
    complaints: rankGroups(reduce.complaints, evidence, byId, "C"),
    praise: rankGroups(reduce.praise, evidence, byId, "P"),
    signals: rankGroups(reduce.audienceSignals, evidence, byId, "S"),
    sentiment: sumCounts(
      batches.map((b) => b.sentiment),
      { positive: 0, neutral: 0, negative: 0 },
    ),
    languages: sumCounts(
      batches.map((b) => b.languages),
      { english: 0, hindi: 0, hinglish: 0, other: 0 },
    ),
    analysed: batches.reduce((s, b) => s + b.size, 0),
  };
}

const isGap = (t: RankedItem) => (t.coveredByVideoIds?.length ?? 0) === 0;

/** Body for the summary stage: the top of each ranked list. */
export function buildSummaryRequest(fetch: FetchResult, ranked: RankedLists): Omit<SummaryRequest, "stage" | "model"> {
  const ref = (i: RankedItem) => ({ id: i.id, label: i.label, mentions: i.mentions, likes: i.likes });
  return {
    mode: fetch.mode,
    sourceTitle: fetch.source.title,
    overview: {
      analysed: ranked.analysed,
      videos: fetch.videos.length,
      sentimentPct: toPercentages(ranked.sentiment),
      languagesPct: toPercentages(ranked.languages),
    },
    topics: ranked.topics.slice(0, LIMITS.topics).map((t) => ({ ...ref(t), isGap: isGap(t) })),
    questions: ranked.questions.slice(0, LIMITS.questions).map(ref),
    complaints: ranked.complaints.slice(0, LIMITS.complaints).map(ref),
    praise: ranked.praise.slice(0, LIMITS.praise).map(ref),
    signals: ranked.signals.slice(0, 12).map((s) => ({ ...ref(s), level: s.level ?? "other" })),
  };
}

/** For each video: its sentiment and the top request/question among its own comments. */
function perVideoStats(fetch: FetchResult, batches: BatchResult[], ranked: RankedLists): PerVideoStats[] {
  const byId = new Map(fetch.comments.map((c) => [c.id, c]));
  const topFor = (items: RankedItem[], videoId: string) => {
    let best: { label: string; score: number } | undefined;
    for (const item of items) {
      const score = item.evidenceIds.reduce((s, id) => {
        const c = byId.get(id);
        return c && c.videoId === videoId ? s + c.weight : s;
      }, 0);
      if (score > 0 && (!best || score > best.score)) best = { label: item.label, score };
    }
    return best?.label;
  };

  return fetch.videos.map((v) => ({
    videoId: v.id,
    title: v.title,
    commentCount: batches.filter((b) => b.videoId === v.id).reduce((s, b) => s + b.size, 0),
    sentiment: sumCounts(
      batches.filter((b) => b.videoId === v.id).map((b) => b.sentiment),
      { positive: 0, neutral: 0, negative: 0 },
    ),
    topRequest: topFor(ranked.topics, v.id),
    topQuestion: topFor(ranked.questions, v.id),
  }));
}

export function assembleReport(args: {
  fetch: FetchResult;
  batches: BatchResult[];
  ranked: RankedLists;
  summary: SummaryOutput;
  model: string;
  failedBatches: number;
}): Report {
  const { fetch, batches, ranked, summary } = args;

  // ISO timestamps sort correctly as strings.
  const dates = fetch.comments.map((c) => c.publishedAt).sort();

  const byLevel = (level: AudienceLevel) =>
    ranked.signals.filter((s) => (s.level ?? "other") === level).slice(0, LIMITS.signalsPerLevel);

  return {
    overview: {
      totalFetched: fetch.stats.fetched,
      analysed: ranked.analysed,
      videos: fetch.videos.length,
      dateRange: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
      sentimentPct: toPercentages(ranked.sentiment),
    },
    topRequestedTopics: ranked.topics.slice(0, LIMITS.topics),
    topQuestions: ranked.questions.slice(0, LIMITS.questions),
    praise: ranked.praise.slice(0, LIMITS.praise),
    complaints: ranked.complaints.slice(0, LIMITS.complaints),
    contentGaps: ranked.topics.filter(isGap).slice(0, LIMITS.gaps),
    videoIdeas: summary.videoIdeas,
    audienceProfile: {
      languagesPct: toPercentages(ranked.languages),
      beginner: byLevel("beginner"),
      advanced: byLevel("advanced"),
      other: byLevel("other"),
    },
    perVideo: perVideoStats(fetch, batches, ranked),
    executiveSummary: summary.executiveSummary,
    meta: {
      model: args.model,
      generatedAt: new Date().toISOString(),
      batches: batches.length + args.failedBatches,
      failedBatches: args.failedBatches,
    },
  };
}

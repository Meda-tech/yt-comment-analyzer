import { z } from "zod";
import { MODEL_ID_RE } from "./models";
import { OPTION_LIMITS } from "./types";

/**
 * Zod schemas for request bodies. (Gemini response schemas are added in phase 2.)
 */

const { maxVideos: V, maxCommentsPerVideo: C } = OPTION_LIMITS;

export const fetchOptionsSchema = z.object({
  maxVideos: z.coerce
    .number()
    .int()
    .min(V.min, `Recent videos must be at least ${V.min}.`)
    .max(V.max, `Recent videos can be at most ${V.max}.`),
  maxCommentsPerVideo: z.coerce
    .number()
    .int()
    .min(C.min, `Comments per video must be at least ${C.min}.`)
    .max(C.max, `Comments per video can be at most ${C.max.toLocaleString("en-US")}.`),
  includeReplies: z.boolean(),
});

export const fetchRequestSchema = z.object({
  input: z.string().trim().min(1, "Paste a YouTube link, @handle or channel ID.").max(500),
  options: fetchOptionsSchema,
});

export type FetchRequest = z.infer<typeof fetchRequestSchema>;

/* ------------------------------------------------------------------ */
/* Gemini outputs                                                      */
/*                                                                     */
/* Each schema is used twice: converted to JSON Schema and sent to     */
/* Gemini as `responseJsonSchema`, then used to validate the reply.    */
/* ------------------------------------------------------------------ */

const ids = z.array(z.string());
const count = z.number().int().min(0);
const level = z.enum(["beginner", "advanced", "other"]);

/** Map step: what one batch of ~300 comments contains. Matches the spec shape. */
export const mapOutputSchema = z.object({
  topicRequests: z.array(z.object({ topic: z.string(), evidenceIds: ids })),
  questions: z.array(z.object({ question: z.string(), evidenceIds: ids })),
  complaints: z.array(z.object({ issue: z.string(), evidenceIds: ids })),
  praise: z.array(z.object({ point: z.string(), evidenceIds: ids })),
  sentiment: z.object({ positive: count, neutral: count, negative: count }),
  languages: z.object({ english: count, hindi: count, hinglish: count, other: count }),
  audienceSignals: z.array(z.object({ signal: z.string(), level, evidenceIds: ids })),
});
export type MapOutput = z.infer<typeof mapOutputSchema>;

/**
 * Reduce step: groups of batch items. Items are referenced by short keys
 * ("t3", "q12", ...) instead of comment IDs, so the AI can't invent evidence;
 * code expands each group's keys back into real comment IDs.
 */
const group = z.object({ label: z.string(), members: ids });
export const reduceOutputSchema = z.object({
  topics: z.array(group.extend({ coveredByVideoIds: ids })),
  questions: z.array(group),
  complaints: z.array(group),
  praise: z.array(group),
  audienceSignals: z.array(group.extend({ level })),
});
export type ReduceOutput = z.infer<typeof reduceOutputSchema>;

/** Summary step: plain-language bullets and video ideas from the ranked lists. */
export const summaryOutputSchema = z.object({
  executiveSummary: z.array(z.string()),
  videoIdeas: z.array(z.object({ title: z.string(), reason: z.string(), basedOn: ids })),
});
export type SummaryOutput = z.infer<typeof summaryOutputSchema>;

/* ------------------------------------------------------------------ */
/* /api/analyze request bodies (client drives the stages)             */
/* ------------------------------------------------------------------ */

const videoRef = z.object({ id: z.string(), title: z.string().max(300) });
/** The AI model picked for this analysis, e.g. "gemini-3.5-flash" or "claude-opus-5-5". */
const modelId = z.string().regex(MODEL_ID_RE, "Unknown model.");

export const mapRequestSchema = z.object({
  stage: z.literal("map"),
  model: modelId,
  videos: z.array(videoRef).max(60),
  comments: z.array(z.object({ id: z.string(), text: z.string().max(2000) })).min(1).max(400),
});

const reduceItem = z.object({ key: z.string(), label: z.string().max(300), n: z.number().int().min(1) });
const reduceSignal = reduceItem.extend({ level });

export const reduceRequestSchema = z.object({
  stage: z.literal("reduce"),
  model: modelId,
  videos: z.array(videoRef).max(60),
  items: z.object({
    topics: z.array(reduceItem),
    questions: z.array(reduceItem),
    complaints: z.array(reduceItem),
    praise: z.array(reduceItem),
    audienceSignals: z.array(reduceSignal),
  }),
});

const rankedRef = z.object({
  id: z.string(),
  label: z.string(),
  mentions: z.number(),
  likes: z.number(),
});

export const summaryRequestSchema = z.object({
  stage: z.literal("summary"),
  model: modelId,
  mode: z.enum(["video", "channel"]),
  sourceTitle: z.string(),
  overview: z.object({
    analysed: z.number(),
    videos: z.number(),
    sentimentPct: z.object({ positive: z.number(), neutral: z.number(), negative: z.number() }),
    languagesPct: z.object({ english: z.number(), hindi: z.number(), hinglish: z.number(), other: z.number() }),
  }),
  topics: z.array(rankedRef.extend({ isGap: z.boolean() })),
  questions: z.array(rankedRef),
  complaints: z.array(rankedRef),
  praise: z.array(rankedRef),
  signals: z.array(rankedRef.extend({ level })),
});

export const analyzeRequestSchema = z.discriminatedUnion("stage", [
  mapRequestSchema,
  reduceRequestSchema,
  summaryRequestSchema,
]);
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;
export type MapRequest = z.infer<typeof mapRequestSchema>;
export type ReduceRequest = z.infer<typeof reduceRequestSchema>;
export type SummaryRequest = z.infer<typeof summaryRequestSchema>;

/* ------------------------------------------------------------------ */
/* /api/pdf request body: the finished report, sent from the browser  */
/* ------------------------------------------------------------------ */

const sentimentCounts = z.object({ positive: z.number(), neutral: z.number(), negative: z.number() });
const languageCounts = z.object({ english: z.number(), hindi: z.number(), hinglish: z.number(), other: z.number() });

const rankedItemSchema = z.object({
  id: z.string().max(20),
  label: z.string().max(400),
  mentions: z.number(),
  likes: z.number(),
  score: z.number(),
  evidenceIds: z.array(z.string().max(100)).max(5000),
  level: level.optional(),
  coveredByVideoIds: z.array(z.string()).max(60).optional(),
});
const rankedList = z.array(rankedItemSchema).max(60);

const reportSchema = z.object({
  overview: z.object({
    totalFetched: z.number(),
    analysed: z.number(),
    videos: z.number(),
    dateRange: z.object({ from: z.string(), to: z.string() }).nullable(),
    sentimentPct: sentimentCounts,
  }),
  topRequestedTopics: rankedList,
  topQuestions: rankedList,
  praise: rankedList,
  complaints: rankedList,
  contentGaps: rankedList,
  videoIdeas: z
    .array(z.object({ title: z.string().max(300), reason: z.string().max(600), basedOn: z.array(z.string()).max(20) }))
    .max(20),
  audienceProfile: z.object({
    languagesPct: languageCounts,
    beginner: rankedList,
    advanced: rankedList,
    other: rankedList,
  }),
  perVideo: z
    .array(
      z.object({
        videoId: z.string(),
        title: z.string().max(300),
        commentCount: z.number(),
        sentiment: sentimentCounts,
        topRequest: z.string().max(400).optional(),
        topQuestion: z.string().max(400).optional(),
      }),
    )
    .max(60),
  executiveSummary: z.array(z.string().max(1000)).max(12),
  meta: z.object({ model: z.string().max(100), generatedAt: z.string(), batches: z.number(), failedBatches: z.number() }),
});

export const pdfRequestSchema = z.object({
  mode: z.enum(["video", "channel"]),
  source: z.object({
    title: z.string().max(300),
    subtitle: z.string().max(300),
    thumbnail: z.string().max(500),
    url: z.string().max(500),
  }),
  videos: z
    .array(
      z.object({
        id: z.string(),
        title: z.string().max(300),
        channelTitle: z.string().max(300),
        publishedAt: z.string(),
        viewCount: z.number(),
        likeCount: z.number(),
        commentCount: z.number(),
      }),
    )
    .max(60),
  stats: z.object({
    fetched: z.number(),
    kept: z.number(),
    removed: z.object({
      empty: z.number(),
      emojiOnly: z.number(),
      filler: z.number(),
      duplicate: z.number(),
      linkSpam: z.number(),
    }),
  }),
  options: z.object({ maxVideos: z.number(), maxCommentsPerVideo: z.number(), includeReplies: z.boolean() }),
  fetchedAt: z.string(),
  report: reportSchema,
  /** Only the comments the PDF may quote (top evidence of the listed items), not all of them. */
  comments: z
    .array(
      z.object({
        id: z.string(),
        videoId: z.string(),
        text: z.string().max(10000),
        likeCount: z.number(),
        replyCount: z.number(),
        publishedAt: z.string(),
        weight: z.number(),
      }),
    )
    .max(3000),
});
export type PdfRequest = z.infer<typeof pdfRequestSchema>;

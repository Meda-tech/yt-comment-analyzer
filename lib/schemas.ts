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

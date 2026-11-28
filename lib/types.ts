/**
 * Shared types used by both the server (route handlers, lib/*) and the client.
 * Keep this file free of runtime code so it can be imported anywhere.
 */

/* ------------------------------------------------------------------ */
/* Input                                                               */
/* ------------------------------------------------------------------ */

/** What the user typed, after auto-detection. */
export type ParsedInput =
  | { kind: "video"; videoId: string }
  | { kind: "channel"; by: "id"; channelId: string }
  | { kind: "channel"; by: "handle"; handle: string }
  | { kind: "channel"; by: "username"; username: string };

/** User-adjustable options from the collapsed Options panel. */
export interface FetchOptions {
  /** Channel mode only: how many recent uploads to analyse. */
  maxVideos: number;
  /** Upper limit of comments collected per video (top-level + replies). */
  maxCommentsPerVideo: number;
  /** Whether replies to comments are collected too. */
  includeReplies: boolean;
}

export const DEFAULT_OPTIONS: FetchOptions = {
  maxVideos: 10,
  maxCommentsPerVideo: 500,
  includeReplies: false,
};

export const OPTION_LIMITS = {
  maxVideos: { min: 1, max: 50 },
  maxCommentsPerVideo: { min: 50, max: 2000 },
} as const;

/* ------------------------------------------------------------------ */
/* YouTube data                                                        */
/* ------------------------------------------------------------------ */

export interface VideoInfo {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  thumbnail: string;
  viewCount: number;
  likeCount: number;
  /** Public comment count reported by YouTube (includes replies). */
  commentCount: number;
}

/** A comment exactly as we store it after fetching. */
export interface RawComment {
  id: string;
  videoId: string;
  text: string;
  likeCount: number;
  replyCount: number;
  publishedAt: string;
  /** True when this is a reply rather than a top-level comment. */
  isReply: boolean;
}

/** A comment that survived cleaning, with its ranking weight. */
export interface CleanComment extends RawComment {
  /** 1 + ln(1 + likes) + 0.5 * ln(1 + replies) */
  weight: number;
}

/** Why a comment was removed during cleaning. */
export type RemovalReason = "empty" | "emojiOnly" | "filler" | "duplicate" | "linkSpam";

export interface CleanStats {
  fetched: number;
  kept: number;
  removed: Record<RemovalReason, number>;
}

/** A video we tried to fetch but had to skip (comments off, private, ...). */
export interface SkippedVideo {
  videoId: string;
  title?: string;
  reason: string;
}

/** What the fetch step produces; this is the input to the analysis step. */
export interface FetchResult {
  mode: "video" | "channel";
  /** The thing the user asked about: a single video or a channel. */
  source: {
    title: string;
    subtitle: string;
    thumbnail: string;
    url: string;
  };
  videos: VideoInfo[];
  comments: CleanComment[];
  stats: CleanStats;
  skipped: SkippedVideo[];
  options: FetchOptions;
  /** ISO timestamp of when the fetch finished. */
  fetchedAt: string;
}

/* ------------------------------------------------------------------ */
/* Streaming protocol (NDJSON, one event per line)                    */
/* ------------------------------------------------------------------ */

export type StepId = "fetch" | "clean" | "analyse" | "report";

export type FetchEvent =
  | {
      type: "progress";
      step: StepId;
      message: string;
      /** 0..1 when the step can estimate its completion. */
      fraction?: number;
    }
  | { type: "warning"; message: string }
  | { type: "done"; result: FetchResult }
  | { type: "error"; message: string };

/* ------------------------------------------------------------------ */
/* Analysis (phase 2)                                                  */
/* ------------------------------------------------------------------ */

export interface SentimentCounts {
  positive: number;
  neutral: number;
  negative: number;
}

export interface LanguageCounts {
  english: number;
  hindi: number;
  hinglish: number;
  other: number;
}

export type AudienceLevel = "beginner" | "advanced" | "other";

/** The kinds of demand items Gemini extracts and we rank. */
export type ItemKind = "topic" | "question" | "complaint" | "praise" | "signal";

/** One ranked item in the report. Scores are computed in code, never by the AI. */
export interface RankedItem {
  /** Stable ID inside this report, e.g. "T1", "Q4". */
  id: string;
  label: string;
  /** Number of distinct comments that mention it. */
  mentions: number;
  /** Sum of likes on those comments. */
  likes: number;
  /** Sum of comment weights; the ranking key. */
  score: number;
  /** Every supporting comment ID, highest weight first. */
  evidenceIds: string[];
  /** Audience signals only. */
  level?: AudienceLevel;
  /** Topics only: IDs of existing videos that already cover it. */
  coveredByVideoIds?: string[];
}

export interface VideoIdea {
  title: string;
  reason: string;
  /** IDs of the RankedItems (topics/questions) this idea answers. */
  basedOn: string[];
}

export interface PerVideoStats {
  videoId: string;
  title: string;
  commentCount: number;
  sentiment: SentimentCounts;
  topRequest?: string;
  topQuestion?: string;
}

export interface Report {
  overview: {
    totalFetched: number;
    analysed: number;
    videos: number;
    dateRange: { from: string; to: string } | null;
    /** Percentages that sum to 100. */
    sentimentPct: SentimentCounts;
  };
  topRequestedTopics: RankedItem[];
  topQuestions: RankedItem[];
  praise: RankedItem[];
  complaints: RankedItem[];
  contentGaps: RankedItem[];
  videoIdeas: VideoIdea[];
  audienceProfile: {
    /** Percentages that sum to 100. */
    languagesPct: LanguageCounts;
    beginner: RankedItem[];
    advanced: RankedItem[];
    other: RankedItem[];
  };
  perVideo: PerVideoStats[];
  executiveSummary: string[];
  meta: {
    model: string;
    generatedAt: string;
    batches: number;
    failedBatches: number;
  };
}

/** Everything the report screen needs: the fetched data plus the AI report. */
export interface AnalysisResult extends FetchResult {
  report: Report;
}

/** Map-step output for one batch, with real comment IDs (returned by /api/analyze). */
export interface BatchItem {
  label: string;
  evidenceIds: string[];
}

export interface BatchResult {
  videoId: string;
  size: number;
  topics: BatchItem[];
  questions: BatchItem[];
  complaints: BatchItem[];
  praise: BatchItem[];
  signals: (BatchItem & { level: AudienceLevel })[];
  /** Normalised so each set adds up to `size`. */
  sentiment: SentimentCounts;
  languages: LanguageCounts;
}

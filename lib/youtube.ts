import "server-only";
import type { RawComment, VideoInfo } from "./types";

/**
 * Thin wrapper over the YouTube Data API v3 using plain fetch and an API key.
 * Server-only: the key never leaves the server.
 *
 * Quota notes (default 10,000 units/day): every list call below costs 1 unit,
 * so 500 comments on one video is about 5-6 units.
 */

const API = "https://www.googleapis.com/youtube/v3";

/** An error with a message that is safe and useful to show to the user. */
export class YouTubeError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly reason: string,
  ) {
    super(message);
    this.name = "YouTubeError";
  }

  /** Errors that make every further call pointless (stop the whole run). */
  get isFatal(): boolean {
    return ["quotaExceeded", "dailyLimitExceeded", "keyInvalid", "missingKey", "accessNotConfigured"].includes(
      this.reason,
    );
  }
}

function friendlyMessage(status: number, reason: string, raw: string): string {
  switch (reason) {
    case "commentsDisabled":
      return "Comments are turned off for this video.";
    case "videoNotFound":
      return "This video could not be found. It may be private or deleted.";
    case "channelNotFound":
      return "This channel could not be found.";
    case "quotaExceeded":
    case "dailyLimitExceeded":
      return "The YouTube API daily quota is used up. It resets at midnight Pacific Time. Try again then, or use a different API key.";
    case "keyInvalid":
      return "The YouTube API key is not valid. Check YT_API_KEY in .env.local.";
    case "accessNotConfigured":
      return "YouTube Data API v3 is not enabled for this API key's Google Cloud project.";
    case "forbidden":
      return "YouTube refused access to these comments. The video may be private or age-restricted.";
    case "missingKey":
      return "YT_API_KEY is not set. Add it to .env.local and restart the dev server.";
  }
  if (status === 429) return "YouTube is rate-limiting requests. Wait a minute and try again.";
  return `YouTube returned an error (${status}): ${raw}`;
}

type Params = Record<string, string | number | boolean | undefined>;

async function ytGet<T>(endpoint: string, params: Params, signal?: AbortSignal): Promise<T> {
  const key = process.env.YT_API_KEY;
  if (!key) throw new YouTubeError(friendlyMessage(0, "missingKey", ""), 0, "missingKey");

  const url = new URL(`${API}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }
  url.searchParams.set("key", key);

  const res = await fetch(url, { signal, cache: "no-store" });
  if (!res.ok) {
    let reason = "unknown";
    let raw = res.statusText;
    try {
      const body = (await res.json()) as {
        error?: { message?: string; errors?: { reason?: string }[] };
      };
      reason = body.error?.errors?.[0]?.reason ?? reason;
      raw = body.error?.message ?? raw;
      // Google reports an invalid key as reason "badRequest" with this text.
      if (/API key not valid/i.test(raw)) reason = "keyInvalid";
    } catch {
      /* body was not JSON; keep defaults */
    }
    throw new YouTubeError(friendlyMessage(res.status, reason, raw), res.status, reason);
  }
  return (await res.json()) as T;
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * `textFormat=plainText` usually returns plain text, but entities and the odd
 * <br> still slip through, so normalise defensively.
 */
function toPlainText(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
      if (code[0] === "#") {
        const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[code.toLowerCase()] ?? m;
    })
    .trim();
}

/* ------------------------------------------------------------------ */
/* Videos                                                              */
/* ------------------------------------------------------------------ */

interface VideosResponse {
  items: {
    id: string;
    snippet: {
      title: string;
      channelId: string;
      channelTitle: string;
      publishedAt: string;
      thumbnails: Record<string, { url: string } | undefined>;
    };
    statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  }[];
}

/** Looks up title, stats and thumbnail for up to any number of video IDs. */
export async function getVideos(ids: string[], signal?: AbortSignal): Promise<VideoInfo[]> {
  const out: VideoInfo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const data = await ytGet<VideosResponse>(
      "videos",
      { part: "snippet,statistics", id: chunk.join(","), maxResults: 50 },
      signal,
    );
    for (const item of data.items) {
      const t = item.snippet.thumbnails;
      out.push({
        id: item.id,
        title: item.snippet.title,
        channelId: item.snippet.channelId,
        channelTitle: item.snippet.channelTitle,
        publishedAt: item.snippet.publishedAt,
        thumbnail: (t.maxres ?? t.standard ?? t.high ?? t.medium ?? t.default)?.url ?? "",
        viewCount: Number(item.statistics?.viewCount ?? 0),
        likeCount: Number(item.statistics?.likeCount ?? 0),
        commentCount: Number(item.statistics?.commentCount ?? 0),
      });
    }
  }
  // Keep the caller's order (the API does not guarantee it).
  const order = new Map(ids.map((id, i) => [id, i]));
  return out.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

/* ------------------------------------------------------------------ */
/* Comments                                                            */
/* ------------------------------------------------------------------ */

interface CommentSnippet {
  videoId?: string;
  textDisplay: string;
  likeCount: number;
  publishedAt: string;
  parentId?: string;
}

interface ThreadsResponse {
  nextPageToken?: string;
  items: {
    id: string;
    snippet: {
      videoId: string;
      totalReplyCount: number;
      topLevelComment: { id: string; snippet: CommentSnippet };
    };
    replies?: { comments: { id: string; snippet: CommentSnippet }[] };
  }[];
}

interface CommentsResponse {
  nextPageToken?: string;
  items: { id: string; snippet: CommentSnippet }[];
}

/** Replies collected per thread are capped so one huge thread can't eat the budget. */
const MAX_REPLIES_PER_THREAD = 100;

export interface CommentFetchOptions {
  max: number;
  includeReplies: boolean;
  signal?: AbortSignal;
  /** Called after each API page with the running total. */
  onProgress?: (collected: number) => void;
}

/**
 * Collects comments for one video, most relevant threads first, until `max`
 * comments (top-level + replies) are stored or the video runs out.
 */
export async function fetchVideoComments(videoId: string, opts: CommentFetchOptions): Promise<RawComment[]> {
  const { max, includeReplies, signal, onProgress } = opts;
  const out: RawComment[] = [];
  let pageToken: string | undefined;

  do {
    const page = await ytGet<ThreadsResponse>(
      "commentThreads",
      {
        part: includeReplies ? "snippet,replies" : "snippet",
        videoId,
        maxResults: 100,
        order: "relevance",
        textFormat: "plainText",
        pageToken,
      },
      signal,
    );

    for (const thread of page.items) {
      if (out.length >= max) break;
      const top = thread.snippet.topLevelComment;
      out.push({
        id: top.id,
        videoId,
        text: toPlainText(top.snippet.textDisplay),
        likeCount: top.snippet.likeCount ?? 0,
        replyCount: thread.snippet.totalReplyCount ?? 0,
        publishedAt: top.snippet.publishedAt,
        isReply: false,
      });

      if (includeReplies && thread.snippet.totalReplyCount > 0) {
        const budget = Math.min(MAX_REPLIES_PER_THREAD, max - out.length);
        const inline = thread.replies?.comments ?? [];
        // The thread response includes at most ~5 replies; fetch the rest if needed.
        const replies =
          thread.snippet.totalReplyCount > inline.length && budget > inline.length
            ? await fetchReplies(top.id, budget, signal)
            : inline.slice(0, budget);
        for (const r of replies) {
          out.push({
            id: r.id,
            videoId,
            text: toPlainText(r.snippet.textDisplay),
            likeCount: r.snippet.likeCount ?? 0,
            replyCount: 0,
            publishedAt: r.snippet.publishedAt,
            isReply: true,
          });
        }
      }
    }

    onProgress?.(out.length);
    pageToken = page.nextPageToken;
  } while (pageToken && out.length < max);

  return out.slice(0, max);
}

async function fetchReplies(parentId: string, max: number, signal?: AbortSignal) {
  const out: CommentsResponse["items"] = [];
  let pageToken: string | undefined;
  do {
    const page = await ytGet<CommentsResponse>(
      "comments",
      { part: "snippet", parentId, maxResults: 100, textFormat: "plainText", pageToken },
      signal,
    );
    out.push(...page.items);
    pageToken = page.nextPageToken;
  } while (pageToken && out.length < max);
  return out.slice(0, max);
}

export function videoUrl(id: string) {
  return `https://www.youtube.com/watch?v=${id}`;
}
